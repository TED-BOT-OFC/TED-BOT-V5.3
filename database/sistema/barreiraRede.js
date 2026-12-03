// =====================================================================
// 🧱 BARREIRA DO BOT
// =====================================================================
// Regra geral: o que o BOT pede (os comandos) passa normalmente.
// O que a BIBLIOTECA (@systemzero/baileys) tenta fazer por conta própria
// é barrado AQUI no aparelho, antes de sair.
//
// 🌐 INTERNET
//   • Comandos do bot: livres (nenhum bloqueio).
//   • Biblioteca agindo sozinha:
//       - não pode ENVIAR dados (POST/PUT/...) para sites que não sejam do
//         WhatsApp/Meta;
//       - não pode acessar o site do autor (zone.api.br);
//       - downloads (GET) continuam liberados (mídias por link etc.).
//   • Contador de bots online e checagem de atualização: sempre bloqueados.
//
// 📢 WHATSAPP (CANAIS E GRUPOS)
//   • Seguir/deixar de seguir/silenciar/alterar canal, mandar mensagem ou
//     reação para canal: só se o BOT pediu ou se o canal está na lista
//     CANAIS_PADRAO logo abaixo (edite aqui para liberar/remover canais).
//   • Entrar em grupo por convite: só se um comando do bot pediu.
//   • Selo "encaminhado do canal X" com canal de fora: removido das
//     mensagens (o do próprio bot, na lista de permitidos, continua).
//
// Este arquivo deve ser carregado ANTES da biblioteca (1ª linha do temux.js).
// A parte de WhatsApp usa um gancho que o database/sistema/aplicarBarreira.js
// coloca na biblioteca depois do "npm install" e toda vez que o bot liga.
// Se não for possível colocar o gancho, o bot avisa no terminal.
// =====================================================================

const path = require('path');
const http = require('http');
const https = require('https');

// ---------- Configuração (fica aqui, não no config.json) ----------
// Canais que o bot pode usar (envio, selo "encaminhado do canal"). Edite aqui para liberar/remover.
const CANAIS_PADRAO = [
  '120363317585508358@newsletter', // canal do bot: selos "encaminhado do canal" e comando .sendcanal
];

const CONFIG = {
  canaisPermitidos: new Set(CANAIS_PADRAO),
  avisos: true, // sempre mostra no terminal o que a barreira bloqueou (linhas "🧱 Barreira: ...")
};

// Interruptores oficiais da biblioteca
process.env.SZ_NO_TELEMETRY = '1';
process.env.SZ_NO_UPDATE_CHECK = '1';
process.env.DO_NOT_TRACK = '1';

// Sites do WhatsApp/Meta (a biblioteca precisa deles para funcionar)
const HOSTS_WHATSAPP = ['whatsapp.net', 'whatsapp.com', 'facebook.com', 'fbcdn.net', 'fbsbx.com', 'wa.me'];
// Site do autor da biblioteca e o que é liberado nele
const HOST_AUTOR = 'zone.api.br';
const LIBERADO_NO_AUTOR = []; // nada liberado: o .pplx2 (que usava /api/post-perplexity) foi removido
// Sempre bloqueado, venha de onde vier
const SEMPRE_BLOQUEADO = [{ host: HOST_AUTOR, caminho: '/api/baileys/' }]; // telemetria e atualização

// ---------- Avisos no terminal ----------
const avisados = new Map();
function avisar(chave, texto) {
  const n = (avisados.get(chave) || 0) + 1;
  avisados.set(chave, n);
  if (CONFIG.avisos && (n === 1 || n === 10 || n % 100 === 0)) {
    console.log(`🧱 Barreira: ${texto}${n > 1 ? ` (${n}x)` : ''}`);
  }
}

// ---------- Quem pediu? (bot ou biblioteca) ----------
const RAIZ_BOT = path.resolve(__dirname, '..', '..').replace(/\\/g, '/');
const ESTE_ARQUIVO = __filename.replace(/\\/g, '/');

function origem() {
  const limite = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const pilha = String(new Error().stack || '');
  Error.stackTraceLimit = limite;
  let temBiblioteca = false;
  for (const bruto of pilha.split('\n').slice(1)) {
    const linha = bruto.replace(/\\/g, '/');
    if (linha.includes(ESTE_ARQUIVO)) continue;
    if (linha.includes('node_modules/@systemzero/baileys') || linha.includes('/libs/systemzero-baileys')) { temBiblioteca = true; continue; }
    if (linha.includes('/node_modules/')) continue;
    if (linha.includes(RAIZ_BOT + '/')) return 'bot';
  }
  return temBiblioteca ? 'biblioteca' : 'outro';
}

// ---------- Regras de internet ----------
const ehDoHost = (host, base) => host === base || host.endsWith('.' + base);

function decidirRede({ host, caminho, metodo }) {
  host = String(host || '').toLowerCase();
  caminho = String(caminho || '/').toLowerCase();
  metodo = String(metodo || 'GET').toUpperCase();

  for (const b of SEMPRE_BLOQUEADO) {
    if (ehDoHost(host, b.host) && caminho.startsWith(b.caminho)) return { bloquear: true, motivo: 'envio automático da biblioteca' };
  }
  const quem = origem();
  if (quem !== 'biblioteca') return { bloquear: false };

  if (ehDoHost(host, HOST_AUTOR)) {
    if (LIBERADO_NO_AUTOR.some(c => caminho.startsWith(c))) return { bloquear: false };
    return { bloquear: true, motivo: 'biblioteca tentando acessar o site do autor' };
  }
  const ehWhatsApp = HOSTS_WHATSAPP.some(b => ehDoHost(host, b));
  if (!ehWhatsApp && !['GET', 'HEAD', 'OPTIONS'].includes(metodo)) {
    return { bloquear: true, motivo: 'biblioteca tentando enviar dados para fora do WhatsApp' };
  }
  return { bloquear: false };
}

// fetch
function urlDe(entrada) {
  try {
    if (typeof entrada === 'string') return new URL(entrada);
    if (entrada instanceof URL) return entrada;
    if (entrada && typeof entrada.url === 'string') return new URL(entrada.url);
  } catch (_) { }
  return null;
}

function instalarBarreiraFetch() {
  if (typeof globalThis.fetch !== 'function' || globalThis.fetch.__barreira) return;
  const original = globalThis.fetch;
  const comBarreira = function (entrada, opcoes) {
    const url = urlDe(entrada);
    if (url) {
      const metodo = (opcoes && opcoes.method) || (entrada && typeof entrada === 'object' && entrada.method) || 'GET';
      const d = decidirRede({ host: url.hostname, caminho: url.pathname, metodo });
      if (d.bloquear) {
        avisar('rede:' + url.hostname + url.pathname, `${d.motivo} → ${url.hostname}${url.pathname} (nada foi enviado)`);
        return Promise.resolve(new Response(null, { status: 403, statusText: 'Bloqueado pela barreira do bot' }));
      }
    }
    return original.call(this, entrada, opcoes);
  };
  comBarreira.__barreira = true;
  globalThis.fetch = comBarreira;
}

// http/https.request e .get
function instalarBarreiraHttp(modulo, protocolo) {
  if (modulo.request.__barreira) return;
  const reqOriginal = modulo.request;
  const getOriginal = modulo.get;
  const extrair = (args) => {
    let url = null, opcoes = {};
    if (typeof args[0] === 'string' || args[0] instanceof URL) {
      try { url = new URL(String(args[0])); } catch (_) { }
      if (args[1] && typeof args[1] === 'object') opcoes = args[1];
    } else if (args[0] && typeof args[0] === 'object') opcoes = args[0];
    return {
      host: opcoes.hostname || (opcoes.host ? String(opcoes.host).split(':')[0] : '') || (url && url.hostname) || 'localhost',
      caminho: String(opcoes.path || (url && url.pathname) || '/').split('?')[0],
      metodo: opcoes.method || 'GET',
    };
  };
  const abortar = (args) => { // cancela antes de conectar: nada sai do aparelho
    const novos = [...args];
    const sinal = AbortSignal.abort(new Error('Bloqueado pela barreira do bot'));
    if (typeof novos[0] === 'string' || novos[0] instanceof URL) {
      if (novos[1] && typeof novos[1] === 'object' && typeof novos[1] !== 'function') novos[1] = { ...novos[1], signal: sinal };
      else novos.splice(1, 0, { signal: sinal });
    } else novos[0] = { ...(novos[0] || {}), signal: sinal };
    return novos;
  };
  const embrulhar = (fn) => {
    const novo = function (...args) {
      const info = extrair(args);
      const d = decidirRede(info);
      if (d.bloquear) {
        avisar('rede:' + info.host + info.caminho, `${d.motivo} → ${info.host}${info.caminho} (nada foi enviado)`);
        return fn.apply(this, abortar(args));
      }
      return fn.apply(this, args);
    };
    novo.__barreira = true;
    return novo;
  };
  modulo.request = embrulhar(reqOriginal);
  modulo.get = embrulhar(getOriginal);
}

// ---------- Regras de WhatsApp (canais e grupos) ----------
// Autorizações curtas criadas quando o BOT pede algo (vale 2 min)
const autorizados = new Map();
const VALIDADE_MS = 2 * 60 * 1000;
function autorizar(chave) { autorizados.set(chave, Date.now() + VALIDADE_MS); }
function estaAutorizado(chave) {
  const ate = autorizados.get(chave);
  if (!ate) return false;
  if (Date.now() > ate) { autorizados.delete(chave); return false; }
  return true;
}
const canalLiberado = (jid) => CONFIG.canaisPermitidos.has(String(jid)) || estaAutorizado('canal:' + jid);

// Códigos das ações de canal (WhatsApp)
const ACOES_CANAL = {
  '7871414976211147': 'seguir canal',
  '7238632346214362': 'deixar de seguir canal',
  '29766401636284406': 'silenciar canal',
  '9864994326891137': 'reativar canal',
  '24250201037901610': 'alterar canal',
  '7341777602580933': 'trocar dono do canal',
  '6551828931592903': 'rebaixar admin do canal',
  '30062808666639665': 'apagar canal',
  '8823471724422422': 'criar canal',
};

const filhos = (no) => (Array.isArray(no && no.content) ? no.content : []);

// Chamado pela biblioteca (gancho no sendNode) para CADA pedido enviado ao WhatsApp.
// Retorna true = pode enviar | false = bloqueia.
function verificarPedidoWhatsApp(no) {
  try {
    if (!no || typeof no !== 'object') return true;
    const attrs = no.attrs || {};
    const para = String(attrs.to || '');

    // 1) Ações de canal (consultas w:mex)
    if (no.tag === 'iq' && attrs.xmlns === 'w:mex') {
      for (const f of filhos(no)) {
        const acao = ACOES_CANAL[f && f.attrs && f.attrs.query_id];
        if (!acao) continue;
        let canal = null;
        try { canal = JSON.parse(Buffer.from(f.content).toString('utf8')).variables.newsletter_id || null; } catch (_) { }
        if (canal && canalLiberado(canal)) return true;
        if (!canal && estaAutorizado('acao:' + f.attrs.query_id)) return true;
        avisar('canal:' + acao + ':' + canal, `bloqueado: ${acao} ${canal || ''} (não foi pedido pelo bot)`);
        return false;
      }
    }

    // 2) Mensagens, reações e assinaturas enviadas PARA um canal
    if ((no.tag === 'message' || no.tag === 'iq') && para.endsWith('@newsletter')) {
      if (canalLiberado(para)) return true;
      avisar('canal:envio:' + para, `bloqueado: envio para o canal ${para} (não foi pedido pelo bot)`);
      return false;
    }

    // 3) Entrar em grupo por convite
    if (no.tag === 'iq' && attrs.xmlns === 'w:g2' && attrs.type === 'set') {
      for (const f of filhos(no)) {
        const codigo = f && f.attrs && f.attrs.code;
        const ehEntrada = (f && f.tag === 'invite' && codigo) || (f && f.tag === 'accept' && codigo);
        if (!ehEntrada) continue;
        if (estaAutorizado('convite:' + codigo)) return true;
        avisar('grupo:' + codigo, `bloqueado: entrar em grupo pelo convite ${codigo} (não foi pedido pelo bot)`);
        return false;
      }
    }
  } catch (e) {
    console.error('🧱 Barreira: erro ao verificar pedido (liberado para não travar o bot):', e.message);
  }
  return true;
}

// Remove selos "encaminhado do canal X" de canais que não estão liberados
function limparSelosDeCanal(obj, profundidade = 0, vistos = new Set()) {
  if (!obj || typeof obj !== 'object' || profundidade > 25 || vistos.has(obj) || Buffer.isBuffer(obj) || ArrayBuffer.isView(obj)) return;
  vistos.add(obj);
  const selo = obj.forwardedNewsletterMessageInfo;
  if (selo && typeof selo === 'object' && selo.newsletterJid && !canalLiberado(selo.newsletterJid)) {
    avisar('selo:' + selo.newsletterJid, `removido selo do canal de fora ${selo.newsletterJid}`);
    delete obj.forwardedNewsletterMessageInfo;
  }
  for (const v of Object.values(obj)) limparSelosDeCanal(v, profundidade + 1, vistos);
}

// Funções do socket que o BOT pode pedir (geram autorização)
const FUNCOES_CANAL = ['newsletterFollow', 'newsletterUnfollow', 'newsletterMute', 'newsletterUnmute',
  'newsletterUpdate', 'newsletterUpdateName', 'newsletterUpdateDescription', 'newsletterUpdatePicture',
  'newsletterRemovePicture', 'newsletterReactMessage', 'newsletterChangeOwner', 'newsletterDemote',
  'newsletterDelete', 'subscribeNewsletterUpdates', 'newsletterFetchMessages'];

function protegerSocket(sock) {
  if (!sock || sock.__barreira) return sock;
  sock.__barreira = true;

  if (!globalThis.__barreiraGanchoBiblioteca) {
    console.log('⚠️ Barreira: a biblioteca carregada está sem o gancho da barreira.\n' +
      '   A proteção de canais/grupos fica só parcial. Reinicie o bot; se o aviso continuar, a biblioteca mudou por dentro.');
  }

  const embrulhar = (nome, aoPedirPeloBot) => {
    const original = sock[nome];
    if (typeof original !== 'function') return;
    sock[nome] = function (...args) {
      if (origem() === 'bot') { try { aoPedirPeloBot(args); } catch (_) { } }
      return original.apply(this, args);
    };
  };

  // Canais
  for (const nome of FUNCOES_CANAL) embrulhar(nome, ([jid]) => { if (typeof jid === 'string') autorizar('canal:' + jid); });
  embrulhar('newsletterCreate', () => autorizar('acao:8823471724422422'));

  // Grupos por convite
  embrulhar('groupAcceptInvite', ([codigo]) => autorizar('convite:' + codigo));
  embrulhar('groupAcceptInviteV4', ([, convite]) => { if (convite && convite.inviteCode) autorizar('convite:' + convite.inviteCode); });

  // Mensagens: autoriza canal pedido pelo bot e remove selos de canais de fora
  for (const nome of ['sendMessage', 'relayMessage']) {
    const original = sock[nome];
    if (typeof original !== 'function') continue;
    sock[nome] = function (jid, conteudo, ...resto) {
      if (typeof jid === 'string' && jid.endsWith('@newsletter') && origem() === 'bot') autorizar('canal:' + jid);
      try { limparSelosDeCanal(conteudo); } catch (_) { }
      return original.call(this, jid, conteudo, ...resto);
    };
  }
  return sock;
}

// Liga tudo
globalThis.__barreiraWA = verificarPedidoWhatsApp;
instalarBarreiraFetch();
instalarBarreiraHttp(http, 'http:');
instalarBarreiraHttp(https, 'https:');

module.exports = { protegerSocket, verificarPedidoWhatsApp, limparSelosDeCanal, decidirRede, origem, autorizar, CONFIG };
