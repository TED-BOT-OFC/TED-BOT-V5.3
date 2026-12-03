// Cache dos metadados de grupo (participantes, admins, nome...).
// Sem isso cada mensagem/ação consulta o WhatsApp pela rede, o que lota o
// limite de requisições (rate-overlimit) e faz o bot demorar a responder.
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 3000;

function createGroupMetadataCache() {
  const cache = new Map();     // jid -> { v, t }
  const inflight = new Map();  // jid -> Promise (junta chamadas simultâneas)

  const fresh = (jid) => {
    const e = cache.get(jid);
    return e && Date.now() - e.t < TTL_MS ? e.v : undefined;
  };

  function store(jid, v) {
    cache.set(jid, { v, t: Date.now() });
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  }

  function invalidate(jid) { if (jid) cache.delete(jid); }

  function attach(sock) {
    const raw = sock.groupMetadata.bind(sock);

    sock.groupMetadata = (jid) => {
      const hit = fresh(jid);
      if (hit) return Promise.resolve(hit);
      if (inflight.has(jid)) return inflight.get(jid);
      const p = raw(jid)
        .then((meta) => { store(jid, meta); return meta; })
        .catch((err) => {
          const stale = cache.get(jid);   // WhatsApp limitou/falhou: usa o último conhecido
          if (stale) return stale.v;
          throw err;
        })
        .finally(() => inflight.delete(jid));
      inflight.set(jid, p);
      return p;
    };

    // Ações que mudam o grupo: descarta o cache para a próxima leitura vir atualizada.
    for (const name of ['groupParticipantsUpdate', 'groupSettingUpdate', 'groupUpdateSubject',
      'groupUpdateDescription', 'groupToggleEphemeral', 'groupMemberAddMode', 'groupJoinApprovalMode']) {
      if (typeof sock[name] !== 'function') continue;
      const original = sock[name].bind(sock);
      sock[name] = async (jid, ...args) => {
        try { return await original(jid, ...args); }
        finally { invalidate(jid); }
      };
    }

    sock.ev.on('groups.update', (updates) => { for (const u of updates || []) invalidate(u?.id); });
    sock.ev.on('group-participants.update', (e) => invalidate(e?.id));
    sock.ev.on('groups.upsert', (groups) => { for (const g of groups || []) if (g?.id) store(g.id, g); });
  }

  return { attach, invalidate, peek: async (jid) => fresh(jid) };
}

module.exports = { createGroupMetadataCache };
