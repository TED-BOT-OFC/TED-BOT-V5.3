'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./rpgStore');

const DB_DIR = path.resolve(__dirname, '../../database');
const STATE_PATH = path.join(DB_DIR, 'economy.json');
const LEGACY_RPG_PATH = path.join(DB_DIR, 'rpg.json');
const BANK_CONFIG_PATH = path.join(DB_DIR, 'bank_config.json');
// O banco e a economia persistem no mesmo economy.json; compartilham o lock
// para que PIX, depósitos, empréstimos e operações RPG não sobrescrevam dados.
const LOCK_PATH = path.join(DB_DIR, 'economy.lock');

const DEFAULT_CONFIG = {
  version: 1,
  fee: { min: 0.01, max: 0.10, base: 0.01, clientsAtMax: 1000 },
  pix: { minCents: 1, maxCents: 100000000000, cooldownMs: 2000, dailyLimitCents: 100000000000 },
  loans: { multiplier: 10, minCents: 10000, maxCents: 100000000000, maxInstallments: 12, minInstallments: 1, intervalMs: 60000, interestRate: 0.15, insufficientPolicy: 'OVERDUE' }
};
const BANKS = [
  { id: 'nubank', name: 'Nubank', description: 'Banco digital popular', status: 'ACTIVE' },
  { id: 'mercado pago', name: 'Mercado Pago', description: 'Conta digital para o comércio', status: 'ACTIVE' },
  { id: 'inter', name: 'Banco Inter', description: 'Banco digital completo', status: 'ACTIVE' },
  { id: 'brasil', name: 'Banco do Brasil', description: 'Banco tradicional', status: 'ACTIVE' },
  { id: 'bradesco', name: 'Bradesco', description: 'Banco tradicional', status: 'ACTIVE' }
];
const COMMANDS = new Set(['banco','bancos','abrir_conta','selecionar_banco','depositar_banco','sacar_banco','transferir_banco','pix','extrato_bancario','historico_bancario','solicitar_emprestimo','emprestimo','financiamento','parcelas','emprestimos']);

function clone(x) { return JSON.parse(JSON.stringify(x)); }
function ensure() { fs.mkdirSync(DB_DIR, { recursive: true }); }
// Arquivo corrompido não é mais sobrescrito com dados vazios (o rpgStore guarda uma cópia).
function read(file, fallback) { ensure(); return store.readJson(file, fallback, { pretty: file !== STATE_PATH }); }
function atomic(file, value) { ensure(); store.writeJson(file, value, { pretty: file !== STATE_PATH }); }
function lock() { ensure(); let fd = null; for (let i = 0; i < 50 && fd === null; i += 1) { try { fd = fs.openSync(LOCK_PATH, 'wx'); } catch (error) { if (error.code === 'EEXIST') { try { const stat = fs.statSync(LOCK_PATH); if (Date.now() - stat.mtimeMs > 120000) fs.rmSync(LOCK_PATH, { force: true }); } catch {} } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } } if (fd === null) throw new Error('Sistema bancário ocupado; tente novamente.'); return fd; }
function unlock(fd) { fs.closeSync(fd); try { fs.unlinkSync(LOCK_PATH); } catch {} }
function withLock(fn) { const fd = lock(); try { return fn(); } finally { unlock(fd); } }
function id(prefix) { return `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`; }
function cents(v) { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : 0; }
function amount(v) { const raw = String(v ?? '').replace(/R\$\s?/gi, '').replace(/\./g, '').replace(',', '.'); const n = Number(raw); return Number.isFinite(n) ? n : NaN; }
function money(c) { return (Number(c || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function now() { return new Date().toISOString(); }
function cfg() { const saved = fs.existsSync(BANK_CONFIG_PATH) ? (store.readCached(BANK_CONFIG_PATH, DEFAULT_CONFIG) || DEFAULT_CONFIG) : read(BANK_CONFIG_PATH, DEFAULT_CONFIG); return { ...clone(DEFAULT_CONFIG), ...saved, fee: { ...DEFAULT_CONFIG.fee, ...(saved.fee || {}) }, pix: { ...DEFAULT_CONFIG.pix, ...(saved.pix || {}) }, loans: { ...DEFAULT_CONFIG.loans, ...(saved.loans || {}) } }; }
function state() { const s = read(STATE_PATH, { players: {} }); s.players ||= {}; s.banks ||= {}; s.bankTransactions ||= []; s.bankAudit ||= []; s.loans ||= {}; s.installments ||= {}; return s; }
function save(s) { atomic(STATE_PATH, s); }
function audit(s, entry) { s.bankAudit.push({ id: id('audit'), at: now(), ...entry }); s.bankAudit = store.keepLast(s.bankAudit, 5000); }
function tx(s, data) { const existing = s.bankTransactions.find((x) => x.idempotencyKey === data.idempotencyKey); if (existing) return existing; const t = { id: id('btx'), status: 'COMPLETED', at: now(), ...data }; s.bankTransactions.push(t); s.bankTransactions = store.keepLast(s.bankTransactions, 10000); audit(s, { action: 'TRANSACTION', transactionId: t.id, type: t.type, userId: t.senderId || t.userId, amountCents: t.amountCents }); return t; }
function ensureBankData(s) { const conf = cfg(); for (const b of BANKS) { const old = s.banks[b.id] || {}; s.banks[b.id] = { ...b, ...old, clients: Number(old.clients || 0), feeRate: rate(Number(old.clients || 0), conf) }; } for (const p of Object.values(s.players)) { if (p.bank == null) p.bank = 0; if (!p.selectedBank) continue; const b = s.banks[p.selectedBank]; if (b) b.clients = Math.max(0, Number(b.clients || 0)); } return s; }
function rate(clients, conf = cfg()) { const min = Math.max(0, Number(conf.fee.min)); const max = Math.min(0.10, Math.max(min, Number(conf.fee.max))); const base = Math.max(min, Number(conf.fee.base)); const ratio = Math.min(1, Math.max(0, clients / Math.max(1, Number(conf.fee.clientsAtMax)))); return Math.min(0.10, Math.min(max, base + (max - base) * ratio)); }
function findPlayer(s, key) { const q = String(key || '').toLowerCase().trim(); return s.players[key] || Object.values(s.players).find((p) => String(p.id).toLowerCase() === q || String(p.nome || '').toLowerCase() === q || String(p.nome || '').toLowerCase().replace(/\s+/g, '') === q.replace(/\s+/g, '')); }
function ensurePlayer(s, ctx) { let p = s.players[ctx.sender]; if (!p) { const legacyRows = store.readCached(LEGACY_RPG_PATH, []); const legacy = (Array.isArray(legacyRows) ? legacyRows : []).find((x) => x.id === ctx.sender); p = s.players[ctx.sender] = { id: ctx.sender, nome: legacy?.nome || ctx.pushName || ctx.sender.split('@')[0], cash: Number(legacy?.dinheiro || 0), bank: Number(legacy?.carteiraBanco || 0), assets: [], liabilities: [], history: [], creditScore: 600, legacyImportedAt: now() }; } p.cash = Number(p.cash || 0); p.bank = Number(p.bank || 0); return p; }
function bankFor(s, p, key) { const q = normalize(key || p.selectedBank || '').replace(/\s/g, ''); if (!q) return null; return Object.values(s.banks).find((b) => [b.id, b.name].some((n) => normalize(n).replace(/\s/g, '') === q)) || null; }
function reply(ctx, text, mentions = []) { return ctx.reply(text, mentions); }

// ===================== Ajustes do banco =====================
// Regras de segurança aplicadas mesmo que o bank_config.json tenha valores antigos.
const SAFE = {
  loanMultiplierMax: 3,                 // empréstimo de até 3x o que você tem (antes 10x, e o limite crescia a cada empréstimo)
  installmentIntervalMinMs: 60 * 60 * 1000, // parcelas vencem de hora em hora (antes: a cada 1 minuto)
  lateFeeRate: 0.10,                    // multa de 10% na parcela atrasada
  pixCooldownMinMs: 10 * 1000,          // um PIX a cada 10 segundos
  economicDiscount: 0.10                // modo de vida "econômico": -10% na taxa do PIX
};
const TX_LABELS = { DEPOSIT: '📥 Depósito', WITHDRAW: '📤 Saque', PIX: '💠 PIX', LOAN_CREDIT: '💳 Empréstimo recebido', LOAN_INSTALLMENT: '📅 Parcela paga' };
const LOAN_STATUS = { ACTIVE: 'ativo', PAID: 'quitado' };

function normalize(v) { return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function legacyRows() { const rows = store.readCached(LEGACY_RPG_PATH, []); return Array.isArray(rows) ? rows : []; }
function legacyRow(playerId) { return legacyRows().find((row) => row.id === playerId) || null; }
// Valores no jeito brasileiro: 500 · 1.000 · 1.000,50 · 1.5 · 2,5k · 1m
function parseValue(v) {
  let raw = String(v ?? '').toLowerCase().replace(/r\$/g, '').replace(/\s/g, '');
  let mult = 1;
  if (raw.endsWith('k')) { mult = 1000; raw = raw.slice(0, -1); } else if (raw.endsWith('m')) { mult = 1000000; raw = raw.slice(0, -1); }
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) raw = raw.replace(/\./g, '');
  if (!/^\d+(\.\d+)?$/.test(raw)) return NaN;
  return Number(raw) * mult;
}
function dateBR(iso) { try { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return String(iso || ''); } }
function inTime(ms) { const m = Math.max(1, Math.round(ms / 60000)); if (m < 60) return `${m}min`; const h = Math.floor(m / 60); if (h < 48) return `${h}h${m % 60 ? ` ${m % 60}min` : ''}`; return `${Math.floor(h / 24)} dia(s)`; }

// Clientes contados a partir dos jogadores (antes um contador que errava ao trocar de banco).
function recountClients(s, conf = cfg()) {
  for (const b of Object.values(s.banks)) b.clients = 0;
  for (const p of Object.values(s.players)) if (p.selectedBank && s.banks[p.selectedBank]) s.banks[p.selectedBank].clients += 1;
  for (const b of Object.values(s.banks)) b.feeRate = rate(b.clients, conf);
}

// O banco escolhido aqui também vale no RPG (.bancorpg) e vice-versa.
function syncLegacyBank(playerId, bankId) {
  try {
    const rows = store.readJson(LEGACY_RPG_PATH, [], { pretty: true });
    const row = Array.isArray(rows) ? rows.find((x) => x.id === playerId) : null;
    if (row && row.banco !== bankId) { row.banco = bankId; store.writeJson(LEGACY_RPG_PATH, rows, { pretty: true }); }
  } catch (error) { console.error('[BANK] sincronizar banco do RPG:', error.message); }
}
function selectBankFor(playerId, bankId, pushName) {
  return withLock(() => {
    const s = ensureBankData(state());
    const p = ensurePlayer(s, { sender: playerId, pushName });
    const b = bankFor(s, p, bankId);
    if (!b) return null;
    p.selectedBank = b.id; recountClients(s); save(s);
    return b;
  });
}

function mentionedJid(ctx) {
  const m = ctx.info?.message || {};
  for (const value of Object.values(m)) { const jid = value?.contextInfo?.mentionedJid?.[0]; if (jid) return jid; }
  return null;
}
// Destinatário: marcação, chave PIX do RPG ou nome (nome repetido pede marcação).
function findTarget(s, ctx, key) {
  const mention = mentionedJid(ctx);
  if (mention) return s.players[mention] ? { player: s.players[mention] } : { error: '❌ A pessoa marcada ainda não tem conta no banco do RPG.' };
  const q = normalize(key);
  if (!q) return { error: null };
  if (q.endsWith('@pix')) {
    const row = legacyRows().find((x) => String(x.pix || '').toLowerCase() === q);
    if (!row) return { error: '❌ Nenhum jogador com essa chave PIX.' };
    return { player: s.players[row.id] || ensurePlayer(s, { sender: row.id, pushName: row.nome }) };
  }
  if (s.players[key]) return { player: s.players[key] };
  const matches = Object.values(s.players).filter((p) => normalize(p.nome) === q || normalize(p.nome).replace(/\s/g, '') === q.replace(/\s/g, ''));
  if (matches.length > 1) return { error: `⚠️ Existem ${matches.length} jogadores chamados *${key}*. Marque a pessoa certa com @.` };
  return matches.length ? { player: matches[0] } : { error: `❌ Ninguém chamado *${key}* tem conta no banco.` };
}

function playerLoans(s, p) { return Object.values(s.loans).filter((l) => l.userId === p.id); }
function playerInstallments(s, p, statuses) { return Object.values(s.installments).filter((i) => i.userId === p.id && (!statuses || statuses.includes(i.status))).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)); }
function outstandingCents(s, p) { return playerInstallments(s, p, ['PENDING', 'OVERDUE']).reduce((n, i) => n + i.amountCents + Number(i.lateFeeCents || 0), 0); }

// Cobra uma parcela: primeiro do banco, depois da carteira. Sem dinheiro: fica atrasada (multa 1x).
function chargeInstallment(s, i) {
  const p = s.players[i.userId];
  const key = `installment:${i.id}`;
  if (s.bankTransactions.some((x) => x.idempotencyKey === key)) { i.status = 'PAID'; return true; }
  const total = i.amountCents + Number(i.lateFeeCents || 0);
  const bankC = cents(p?.bank); const cashC = cents(p?.cash);
  if (!p || bankC + cashC < total) {
    if (i.status !== 'OVERDUE') { i.status = 'OVERDUE'; i.lateFeeCents = Math.round(i.amountCents * SAFE.lateFeeRate); audit(s, { action: 'INSTALLMENT_OVERDUE', installmentId: i.id, userId: i.userId }); }
    return false;
  }
  const fromBank = Math.min(bankC, total); const fromCash = total - fromBank;
  p.bank = (bankC - fromBank) / 100; p.cash = (cashC - fromCash) / 100;
  i.status = 'PAID'; i.paidAt = now();
  tx(s, { type: 'LOAN_INSTALLMENT', userId: p.id, amountCents: total, lateFeeCents: Number(i.lateFeeCents || 0), loanId: i.loanId, installmentId: i.id, idempotencyKey: key });
  const loan = s.loans[i.loanId];
  if (loan) { loan.paidInstallments = Number(loan.paidInstallments || 0) + 1; if (loan.paidInstallments >= loan.installments) { loan.status = 'PAID'; loan.paidAt = now(); } }
  return true;
}
// Vencidas e atrasadas são cobradas automaticamente (antes, atrasada nunca mais era cobrada).
function processDue(s, limit = 200) {
  const t = Date.now(); let count = 0;
  const due = Object.values(s.installments).filter((i) => (i.status === 'PENDING' && Date.parse(i.dueAt) <= t) || i.status === 'OVERDUE').sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)).slice(0, limit);
  for (const i of due) { chargeInstallment(s, i); count += 1; }
  return count;
}

function listBanks(s, p) { return Object.values(s.banks).map((b) => `${p?.selectedBank === b.id ? '⭐' : '🏦'} *${b.name}* — ${b.description}\n   👥 ${b.clients} cliente(s) · taxa PIX ${(b.feeRate * 100).toFixed(2).replace('.', ',')}%`).join('\n\n'); }

function accountText(s, p, prefix) {
  const b = bankFor(s, p);
  const overdue = playerInstallments(s, p, ['OVERDUE']);
  const next = playerInstallments(s, p, ['PENDING'])[0];
  return `🏦 *MINHA CONTA*\n\n` +
    `🏛️ Banco: ${b ? `*${b.name}* (taxa PIX ${(b.feeRate * 100).toFixed(2).replace('.', ',')}%)` : `nenhum — use *${prefix}abrir_conta nome*`}\n` +
    `💳 Saldo no banco: R$ ${money(cents(p.bank))}\n` +
    `💵 Carteira: R$ ${money(cents(p.cash))}\n` +
    (outstandingCents(s, p) ? `📉 Dívida de empréstimo: R$ ${money(outstandingCents(s, p))}\n` : '') +
    (overdue.length ? `🚨 ${overdue.length} parcela(s) atrasada(s) — use *${prefix}parcelas pagar*\n` : '') +
    (next ? `📅 Próxima parcela: R$ ${money(next.amountCents)} em ${inTime(Date.parse(next.dueAt) - Date.now())}\n` : '') +
    `\n💡 O dinheiro no banco não pode ser roubado.`;
}

function command(ctx) { const c = String(ctx.command || '').toLowerCase(); if (!COMMANDS.has(c)) return false; return withLock(() => {
  const conf = cfg();
  const s = ensureBankData(state()); const p = ensurePlayer(s, ctx); const a = Array.isArray(ctx.args) ? ctx.args : []; const prefix = ctx.prefix || '/';
  processDue(s); recountClients(s, conf);
  const done = (text, mentions) => { save(s); return reply(ctx, text, mentions); };

  if (c === 'bancos') return done(`🏦 *BANCOS DISPONÍVEIS*\n\n${listBanks(s, p)}\n\n⭐ = seu banco · PIX para o mesmo banco não tem taxa\nPara escolher: *${prefix}abrir_conta nome*`);

  if (c === 'selecionar_banco' || (c === 'abrir_conta' && a.length)) {
    const b = bankFor(s, p, a.join(' '));
    if (!b || b.status !== 'ACTIVE') return done(`❌ Banco não encontrado.\n\n${Object.values(s.banks).map((x) => `• ${x.name}`).join('\n')}\n\nUse: *${prefix}${c} nome*`);
    const changed = p.selectedBank !== b.id;
    p.selectedBank = b.id; recountClients(s, conf);
    syncLegacyBank(p.id, b.id);
    return done(`✅ ${changed ? 'Conta aberta no' : 'Você já é cliente do'} *${b.name}*.\nTaxa PIX: ${(b.feeRate * 100).toFixed(2).replace('.', ',')}% (sem taxa para clientes do mesmo banco).`);
  }

  if (c === 'banco' || c === 'abrir_conta') return done(accountText(s, p, prefix) + (p.selectedBank ? '' : `\n\nBancos: ${Object.values(s.banks).map((x) => x.name).join(', ')}`));

  if (c === 'depositar_banco' || c === 'sacar_banco') {
    const deposit = c === 'depositar_banco';
    const n = Math.round(parseValue(a[0]) * 100);
    if (!Number.isInteger(n) || n <= 0) return done(`Use: *${prefix}${c} valor*  (ex: 500 · 1.000 · 2,5k)`);
    if (deposit && !p.selectedBank) return done(`🏦 Abra uma conta primeiro: *${prefix}abrir_conta nome*`);
    if (deposit && cents(p.cash) < n) return done(`💸 Carteira insuficiente. Você tem R$ ${money(cents(p.cash))}.`);
    if (!deposit && cents(p.bank) < n) return done(`💸 Saldo no banco insuficiente. Você tem R$ ${money(cents(p.bank))}.`);
    const key = `${deposit ? 'deposit' : 'withdraw'}:${ctx.idempotencyKey || `${p.id}:${Date.now()}`}`;
    if (s.bankTransactions.some((x) => x.idempotencyKey === key)) return done('Esta operação já foi processada.');
    p.cash = (cents(p.cash) + (deposit ? -n : n)) / 100; p.bank = (cents(p.bank) + (deposit ? n : -n)) / 100;
    tx(s, { type: deposit ? 'DEPOSIT' : 'WITHDRAW', userId: p.id, bankId: p.selectedBank, amountCents: n, idempotencyKey: key });
    // Parcela atrasada é cobrada assim que entra dinheiro no banco.
    if (deposit) processDue(s);
    return done(`✅ ${deposit ? 'Depósito' : 'Saque'} de R$ ${money(n)} realizado.\n💳 Banco: R$ ${money(cents(p.bank))} · 💵 Carteira: R$ ${money(cents(p.cash))}`);
  }

  if (c === 'transferir_banco' || c === 'pix') {
    const parts = a.filter((x) => !x.startsWith('@'));
    const valueText = parts.pop();
    const n = Math.round(parseValue(valueText) * 100);
    if (!a.length || !Number.isInteger(n) || n <= 0) return done(`💠 *PIX*\n\nUse: *${prefix}${c} @pessoa valor*\nou *${prefix}${c} nome valor* · *${prefix}${c} chave@pix valor*\n\nSai do seu saldo no banco; a pessoa recebe no banco dela.\nMesmo banco: sem taxa.`);
    const found = findTarget(s, ctx, parts.join(' '));
    if (!found.player) return done(found.error || `Use: *${prefix}${c} @pessoa valor*`);
    const dest = found.player;
    if (dest.id === p.id) return done('🤨 Você não pode fazer PIX para si mesmo.');
    const b = bankFor(s, p);
    if (!b) return done(`🏦 Abra uma conta primeiro: *${prefix}abrir_conta nome*`);
    if (n < conf.pix.minCents || n > conf.pix.maxCents) return done(`❌ Valor fora do limite (R$ ${money(conf.pix.minCents)} a R$ ${money(conf.pix.maxCents)}).`);
    if (playerInstallments(s, p, ['OVERDUE']).length) return done(`🚨 Você tem parcela atrasada. Pague com *${prefix}parcelas pagar* antes de fazer PIX.`);
    const idem = String(ctx.idempotencyKey || `pix:${p.id}:${dest.id}:${n}:${Date.now()}`);
    if (s.bankTransactions.some((x) => x.idempotencyKey === idem)) return done('Esta operação já foi processada.');
    const cooldown = Math.max(Number(conf.pix.cooldownMs) || 0, SAFE.pixCooldownMinMs);
    const wait = Number(p.lastPixAt || 0) + cooldown - Date.now();
    if (wait > 0) return done(`⏳ Aguarde ${Math.ceil(wait / 1000)}s para fazer outro PIX.`);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const sentToday = s.bankTransactions.filter((x) => x.type === 'PIX' && x.senderId === p.id && Date.parse(x.at) >= dayAgo).reduce((sum, x) => sum + Number(x.amountCents || 0), 0);
    if (sentToday + n > conf.pix.dailyLimitCents) return done(`❌ Limite diário de PIX: R$ ${money(conf.pix.dailyLimitCents)}. Você já enviou R$ ${money(sentToday)} nas últimas 24h.`);
    const sameBank = dest.selectedBank && dest.selectedBank === p.selectedBank;
    const economic = normalize(legacyRow(p.id)?.modoVida) === 'economico';
    const feeRate = sameBank ? 0 : Math.min(0.10, Number(b.feeRate)) * (economic ? 1 - SAFE.economicDiscount : 1);
    const fee = Math.round(n * feeRate);
    const total = n + fee;
    if (cents(p.bank) < total) return done(`💸 Saldo no banco insuficiente.\nNecessário: R$ ${money(total)} (PIX R$ ${money(n)} + taxa R$ ${money(fee)})\nNo banco: R$ ${money(cents(p.bank))}${cents(p.cash) ? `\n💡 Deposite com *${prefix}depositar_banco valor*` : ''}`);
    p.bank = (cents(p.bank) - total) / 100;
    dest.bank = (cents(dest.bank) + n) / 100;
    p.lastPixAt = Date.now();
    tx(s, { type: 'PIX', senderId: p.id, recipientId: dest.id, bankId: b.id, amountCents: n, feeCents: fee, totalDebitedCents: total, idempotencyKey: idem });
    audit(s, { action: 'PIX_COMPLETED', senderId: p.id, recipientId: dest.id, amountCents: n, feeCents: fee });
    processDue(s); // o destinatário pode ter parcela atrasada esperando dinheiro
    const destBank = s.banks[dest.selectedBank];
    return done(`✅ *PIX enviado!*\n\n👤 Para: @${String(dest.id).split('@')[0]}${destBank ? ` (${destBank.name})` : ''}\n💰 Valor: R$ ${money(n)}\n🧾 Taxa: ${fee ? `R$ ${money(fee)}${economic ? ' (desconto Econômico)' : ''}` : 'grátis — mesmo banco'}\n💳 Seu saldo: R$ ${money(cents(p.bank))}`, [dest.id]);
  }

  if (c === 'extrato_bancario' || c === 'historico_bancario') {
    const rows = s.bankTransactions.filter((x) => x.userId === p.id || x.senderId === p.id || x.recipientId === p.id).slice(-15).reverse();
    const line = (x) => {
      const out = x.type === 'WITHDRAW' || x.type === 'LOAN_INSTALLMENT' || (x.type === 'PIX' && x.senderId === p.id);
      const valueC = x.type === 'PIX' && x.senderId === p.id ? Number(x.totalDebitedCents || x.amountCents) : Number(x.amountCents);
      const label = x.type === 'PIX' ? (x.senderId === p.id ? '💠 PIX enviado' : '💠 PIX recebido') : (TX_LABELS[x.type] || x.type);
      const sign = x.type === 'WITHDRAW' ? '' : (out ? '−' : '+');
      return `${dateBR(x.at)} · ${label} · ${sign}R$ ${money(valueC)}`;
    };
    return done(`🧾 *EXTRATO BANCÁRIO* (últimas 15)\n\n${rows.map(line).join('\n') || 'Nenhuma movimentação.'}\n\n💳 Saldo no banco: R$ ${money(cents(p.bank))}`);
  }

  if (c === 'emprestimos') {
    const rows = playerLoans(s, p).sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt)).slice(0, 10);
    return done(`💳 *SEUS EMPRÉSTIMOS*\n\n${rows.map((x) => `${x.status === 'PAID' ? '✅' : '🔄'} R$ ${money(x.principalCents)} → total R$ ${money(x.totalDueCents)} · ${x.paidInstallments}/${x.installments} parcelas · ${LOAN_STATUS[x.status] || x.status} · ${dateBR(x.createdAt)}`).join('\n') || 'Nenhum empréstimo.'}` + (outstandingCents(s, p) ? `\n\n📉 Falta pagar: R$ ${money(outstandingCents(s, p))}` : ''));
  }

  if (c === 'parcelas') {
    if (normalize(a[0]) === 'pagar') {
      const next = playerInstallments(s, p, ['OVERDUE', 'PENDING'])[0];
      if (!next) return done('✅ Você não tem parcelas a pagar.');
      const ok = chargeInstallment(s, next);
      return done(ok ? `✅ Parcela paga: R$ ${money(next.amountCents + Number(next.lateFeeCents || 0))}${next.lateFeeCents ? ' (com multa)' : ''}.\n📉 Falta: R$ ${money(outstandingCents(s, p))}` : `💸 Dinheiro insuficiente para a parcela de R$ ${money(next.amountCents + Number(next.lateFeeCents || 0))} (banco + carteira).`);
    }
    const rows = playerInstallments(s, p, ['OVERDUE', 'PENDING']);
    const t = Date.now();
    return done(`📅 *PARCELAS A PAGAR*\n\n${rows.map((x) => x.status === 'OVERDUE' ? `🚨 R$ ${money(x.amountCents + Number(x.lateFeeCents || 0))} — atrasada (multa R$ ${money(x.lateFeeCents || 0)})` : `🕒 R$ ${money(x.amountCents)} — vence em ${inTime(Date.parse(x.dueAt) - t)}`).join('\n') || '✅ Nenhuma parcela pendente.'}` + (rows.length ? `\n\n📉 Total: R$ ${money(outstandingCents(s, p))}\n💡 As parcelas são cobradas sozinhas (banco, depois carteira). Para adiantar: *${prefix}parcelas pagar*` : ''));
  }

  if (c === 'solicitar_emprestimo' || c === 'emprestimo' || c === 'financiamento') {
    const L = conf.loans;
    const multiplier = Math.min(Number(L.multiplier) || 1, SAFE.loanMultiplierMax);
    const interval = Math.max(Number(L.intervalMs) || 0, SAFE.installmentIntervalMinMs);
    const active = playerLoans(s, p).filter((x) => x.status === 'ACTIVE');
    const baseC = cents(p.bank) + cents(p.cash);
    const limit = Math.max(0, Math.min(L.maxCents, baseC * multiplier));
    const rules = `📏 Limite: até ${multiplier}x o que você tem (carteira + banco) = *R$ ${money(limit)}*\n💹 Juros: ${Math.round(L.interestRate * 100)}% · parcelas: ${L.minInstallments} a ${L.maxInstallments}, uma por hora\n⚠️ Parcela atrasada: multa de ${Math.round(SAFE.lateFeeRate * 100)}%`;
    if (!a[0]) return done(`💳 *EMPRÉSTIMO*\n\nUse: *${prefix}${c} valor parcelas*  (ex: *${prefix}${c} 5000 4*)\n\n${rules}`);
    if (!p.selectedBank) return done(`🏦 Abra uma conta primeiro: *${prefix}abrir_conta nome*`);
    // Um empréstimo por vez e nada atrasado (antes dava para pegar vários e nunca pagar).
    if (active.length) return done(`❌ Você já tem um empréstimo ativo (falta R$ ${money(outstandingCents(s, p))}).\nQuite antes de pedir outro: *${prefix}parcelas*`);
    const n = Math.round(parseValue(a[0]) * 100);
    const installments = a[1] === undefined ? 1 : Number(a[1]);
    if (!Number.isInteger(n) || n < L.minCents) return done(`❌ Valor mínimo: R$ ${money(L.minCents)}.\n\n${rules}`);
    if (n > limit) return done(`❌ Valor acima do seu limite.\n\n${rules}`);
    if (!Number.isInteger(installments) || installments < L.minInstallments || installments > L.maxInstallments) return done(`❌ Parcelas permitidas: ${L.minInstallments} a ${L.maxInstallments}.`);
    const total = Math.round(n * (1 + Number(L.interestRate)));
    const basePart = Math.floor(total / installments); const remainder = total - basePart * installments;
    const loan = { id: id('loan'), userId: p.id, principalCents: n, interestRate: Number(L.interestRate), totalDueCents: total, installments, paidInstallments: 0, status: 'ACTIVE', createdAt: now() };
    s.loans[loan.id] = loan;
    for (let k = 1; k <= installments; k += 1) { const value = basePart + (k <= remainder ? 1 : 0); const ins = { id: id('inst'), loanId: loan.id, userId: p.id, number: k, amountCents: value, dueAt: new Date(Date.now() + k * interval).toISOString(), status: 'PENDING' }; s.installments[ins.id] = ins; }
    // O valor cai no banco (seguro contra assalto), de onde as parcelas são cobradas.
    p.bank = (cents(p.bank) + n) / 100;
    tx(s, { type: 'LOAN_CREDIT', userId: p.id, amountCents: n, loanId: loan.id, idempotencyKey: `loan:${loan.id}` });
    audit(s, { action: 'LOAN_CREATED', loanId: loan.id, userId: p.id, amountCents: n });
    return done(`✅ *Empréstimo aprovado!*\n\n💰 Recebido no banco: R$ ${money(n)}\n🧾 Total a pagar: R$ ${money(total)} (${Math.round(L.interestRate * 100)}% de juros)\n📅 ${installments}x de R$ ${money(basePart)} — uma por hora, cobrada automaticamente\n💳 Saldo no banco: R$ ${money(cents(p.bank))}`);
  }

  save(s); return false;
}); }

// Responde "tratado" para todo comando do banco reconhecido (evita cair na economia antiga).
async function handleCommand(ctx) { const result = command(ctx); if (result === false) return false; await result; return true; }

function processDueInstallments() { return withLock(() => { const s = ensureBankData(state()); const n = processDue(s); save(s); return n; }); }
function migrate() { return withLock(() => { const s = ensureBankData(state()); save(s); return { banks: Object.keys(s.banks).length, players: Object.keys(s.players).length }; }); }
function isBankCommand(c) { return COMMANDS.has(String(c || '').toLowerCase()); }
module.exports = { COMMANDS, isBankCommand, handleCommand, selectBankFor, bankFor, parseValue, processDueInstallments, migrate, rate, DEFAULT_CONFIG, BANK_CONFIG_PATH, STATE_PATH };

if (process.env.DISABLE_BANK_WORKER !== '1') { const worker = setInterval(() => { try { processDueInstallments(); } catch (e) { console.error('[BANK] worker:', e.message); } }, 15000); worker.unref(); }
