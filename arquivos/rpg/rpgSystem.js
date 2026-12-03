'use strict';

const fs = require('fs');
const path = require('path');
const FormData = globalThis.FormData;
const Blob = globalThis.Blob;
const fetch = globalThis.fetch;
const economySync = require('./economySystem');
const profileService = require('./rpgProfileService');
const store = require('./rpgStore');
const { 
  MENU_IMAGES,
  HOUSES,
  LUXURY_CARS,
  CAR_VALUES,
  BANKS,
  LIFE_MODES,
  BET_WARNINGS,
  EXIT_MESSAGES
} = require('./rpgData');

const DATABASE_DIR = path.resolve(__dirname, '../../database');
const FILES = {
  players: path.join(DATABASE_DIR, 'rpg.json'),
  cooldowns: path.join(DATABASE_DIR, 'cooldowns.json'),
  bets: path.join(DATABASE_DIR, 'caixa_apostas.json'),
  bankRatings: path.join(DATABASE_DIR, 'avaliacoesBancos.json'),
  avatars: path.join(DATABASE_DIR, 'avatars.json')
};

const RPG_COMMANDS = new Set([
  'modorpg', 'rpg', 'menurpg',
  'comprarescova', 'escovar', 'registrorpg', 'meupix', 'fazerpix',
  'trabalhar', 'ajudarpg', 'historicoxp', 'abrirbanco', 'minhaconta', 'perfilrpg', 'status', 'statusrpg', 'avatar',
  'sacarrpg', 'rendimentorpg', 'saldorpg', 'depositarrpg', 'depositar', 'sairrpg',
  'lojadeluxorpg', 'lojacasasrpg', 'minhascasasrpg', 'comprarrpgcasa',
  'garagemrpg', 'venderrpgcasa', 'venderrpgdeluxo', 'escolhervida', 'modosvida', 'pagarfianca', 'assaltarrpg',
  'apostarrpg', 'pagarpva', 'comprarrpgdeluxo', 'meuscarros',
  'transferirrpg', 'bancorpg', 'rankbancos', 'rankingrpg'
]);

const workingPlayers = new Set();

// Tempos de espera (anti-spam e anti-abuso)
const MENU_COOLDOWN_MS = 60 * 1000;        // menu com áudio+imagem: 1x por minuto por grupo
const ROBBERY_COOLDOWN_MS = 5 * 60 * 1000; // assalto: 1x a cada 5 min por jogador
// Assalto: ajuste aqui os números do jogo.
const ROBBERY = {
  policeChance: 0.35,               // 35% de chance de ser pego
  minSteal: 0.05, maxSteal: 0.20,   // rouba de 5% a 20% da carteira da vítima
  maxStolen: 20000,                 // no máximo R$ 20.000 por assalto
  minVictimCash: 100,               // vítima com menos de R$ 100 não pode ser assaltada
  victimShieldMs: 15 * 60 * 1000,   // vítima fica protegida por 15 min depois de assaltada
  fineRate: 0.10, maxFine: 10000,   // pego: multa de 10% da carteira (até R$ 10.000) para a vítima
  maxPrisonTurns: 5                 // prisão de 1 a 5 turnos (5 min cada)
};
// Casa de apostas: ajuste aqui os números do jogo.
const BET = {
  min: 500,
  max: 1000000,                     // aposta máxima R$ 1 milhão
  winChance: 0.44,                  // 44%: recebe 2x a aposta
  jackpotChance: 0.01,              // 1%: leva o acumulado
  jackpotMaxMultiplier: 10,         // jackpot limitado a 10x a aposta
  // Conta: ganho médio = 44%×1 + 1%×(até 10) − 55%×1 ≤ −1% da aposta → a casa sempre leva vantagem,
  // não existe "aposta que sempre dá lucro" (antes, apostar 500 com acumulado alto era lucro certo).
  potShare: 0.10,                   // 10% das apostas perdidas vão para o acumulado
  cooldownMs: 30 * 1000             // uma aposta a cada 30 segundos
};
const PRISON_TURN_MS = 5 * 60 * 1000;      // cada "turno" de prisão dura 5 min
const WARNING_COOLDOWN_MS = 30 * 1000;     // aviso de "aguarde" repetido vira só reação
const menuSentAt = new Map();
const avatarChangedAt = new Map();
const warnedAt = new Map();

// Envia pela fila anti-spam do index (ctx.send); sem ela, usa o sock direto.
function send(ctx, jid, content, options) {
  if (typeof ctx.send === 'function') return ctx.send(jid, content, options);
  return ctx.sock.sendMessage(jid, content, options);
}

async function react(ctx, emoji) {
  try { await ctx.sock.sendMessage(ctx.from, { react: { text: emoji, key: ctx.info.key } }); } catch (_) {}
}

// Mostra um aviso só uma vez a cada 30s por pessoa; repetições recebem apenas uma reação.
async function warnOnce(ctx, key, text, emoji = '⏳') {
  const id = `${ctx.sender}:${key}`;
  const now = Date.now();
  if (warnedAt.size > 1000) for (const [k, t] of warnedAt) if (now - t > WARNING_COOLDOWN_MS) warnedAt.delete(k);
  if (now - (warnedAt.get(id) || 0) < WARNING_COOLDOWN_MS) return react(ctx, emoji);
  warnedAt.set(id, now);
  return ctx.reply(text);
}

// ---------------- Rendimento bancário ----------------
// Antes: até 15% a cada 15 min (o dinheiro dobrava em ~1h30 só repetindo o comando).
// Agora: 1x por hora, com taxa por FAIXAS (como imposto de renda, só a parte do saldo
// dentro de cada faixa recebe aquela taxa) e um teto por rendimento.
const INCOME_COOLDOWN_MS = 60 * 60 * 1000;
const INCOME_BRACKETS = [
  { upTo: 10000, rate: 0.01 },       // até R$ 10 mil: 1%
  { upTo: 100000, rate: 0.005 },     // de 10 mil a 100 mil: 0,5%
  { upTo: 1000000, rate: 0.0025 },   // de 100 mil a 1 milhão: 0,25%
  { upTo: Infinity, rate: 0.001 },   // acima de 1 milhão: 0,1%
];
const INCOME_MAX = 5000;             // teto por rendimento: R$ 5.000
const INVESTOR_BONUS = 1.10;         // modo de vida "investidor": +10%

function calculateIncome(balance, lifeMode) {
  const amount = Math.max(0, number(balance));
  let income = 0;
  let floor = 0;
  for (const bracket of INCOME_BRACKETS) {
    if (amount <= floor) break;
    income += (Math.min(amount, bracket.upTo) - floor) * bracket.rate;
    floor = bracket.upTo;
  }
  const investorBonus = String(lifeMode || '').toLowerCase() === 'investidor';
  if (investorBonus) income *= INVESTOR_BONUS;
  const capped = income > INCOME_MAX;
  income = Math.floor(Math.min(income, INCOME_MAX) * 100) / 100; // centavos, sem arredondar para cima
  return { income, capped, investorBonus, effectiveRate: amount > 0 ? income / amount : 0 };
}

// ---------------- Escova ----------------
const BRUSH = { price: 50, xp: 5, maxStreakBonus: 5 }; // +5 XP por dia, +1 por dia seguido (até +5)

// ---------------- Transferências ----------------
const TRANSFER = {
  feeRate: 0.05,            // 5% de taxa entre bancos diferentes
  economicDiscount: 0.10,   // modo de vida "econômico": -10% na taxa
  min: 1,                   // mínimo R$ 1
  max: 10000000,            // máximo R$ 10 milhões por transferência
  cooldownMs: 10 * 1000     // uma transferência a cada 10 segundos
};

function normalizeName(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Aceita o banco pelo código ou nome, com ou sem acento/maiúsculas ("Nubank", "nu bank", "banco do brasil").
function bankById(value) {
  const wanted = normalizeName(value).replace(/\s/g, '');
  if (!wanted) return null;
  return BANKS.find((bank) => [bank.id, bank.nome].some((name) => normalizeName(name).replace(/\s/g, '') === wanted)) || null;
}

// Valores no jeito brasileiro: 500 · 1.000 · 1.000,50 · 2,5k · 1m
function parseBrMoney(value) {
  let raw = String(value || '').toLowerCase().replace(/r\$/g, '').replace(/\s/g, '');
  let multiplier = 1;
  if (raw.endsWith('k')) { multiplier = 1000; raw = raw.slice(0, -1); }
  else if (raw.endsWith('m')) { multiplier = 1000000; raw = raw.slice(0, -1); }
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) raw = raw.replace(/\./g, '');
  if (!/^\d+(\.\d+)?$/.test(raw)) return NaN;
  return Math.round(Number(raw) * multiplier * 100) / 100;
}

// ---------------- IPVA ----------------
// Antes: cobrava 5% sempre que o comando era usado, sem vencimento nem consequência.
// Agora: vence a cada 7 dias; atrasado tem multa e bloqueia comprar/vender carros.
const IPVA = {
  rate: 0.02,                       // 2% do valor dos carros por período
  cycleMs: 7 * 24 * 60 * 60 * 1000, // vence a cada 7 dias
  payWindowMs: 2 * 24 * 60 * 60 * 1000, // pode pagar a partir de 2 dias antes do vencimento
  lateFee: 0.20,                    // multa de 20% se pagar atrasado
  economicDiscount: 0.10            // modo de vida "econômico": -10% em taxas
};

// Situação do IPVA. Jogadores antigos com carros ganham um primeiro prazo de 7 dias.
function ipvaStatus(player, now = Date.now()) {
  const cars = Array.isArray(player?.carros) ? player.carros : [];
  if (!cars.length) return null;
  if (!number(player.ipvaVenceEm, 0)) player.ipvaVenceEm = now + IPVA.cycleMs;
  const dueAt = number(player.ipvaVenceEm);
  const overdue = now > dueAt;
  const carsValue = cars.reduce((sum, car) => sum + number(CAR_VALUES[car], 0), 0);
  const economic = String(player.modoVida || '').toLowerCase() === 'econômico';
  const base = Math.floor(carsValue * IPVA.rate * (economic ? 1 - IPVA.economicDiscount : 1));
  const fee = overdue ? Math.floor(base * IPVA.lateFee) : 0;
  return { cars, dueAt, overdue, carsValue, economic, base, fee, total: base + fee, canPay: overdue || dueAt - now <= IPVA.payWindowMs };
}

function ipvaLine(status, now = Date.now()) {
  if (!status) return '';
  return status.overdue
    ? `🚨 IPVA *atrasado* há ${formatDuration(now - status.dueAt)} — pague com *pagarpva*`
    : `📄 IPVA em dia · vence em ${formatDuration(status.dueAt - now)}`;
}

// ---------------- Lojas de casas e carros ----------------
const LUXURY_DISCOUNT = 0.10; // modo de vida "luxuoso": 10% de desconto em casas e carros
const SELL_RATE = 0.70;       // venda: recebe 70% do valor da loja (comprar e vender sempre dá prejuízo)

function catalogPrice(name, catalog) {
  return number(catalog.find((item) => item.nome === name)?.preco, 0);
}

function sellValue(name, catalog) {
  return Math.floor(catalogPrice(name, catalog) * SELL_RATE);
}

function ownedLines(names, catalog) {
  return names.map((name, index) => {
    const value = sellValue(name, catalog);
    return `*${index + 1}.* ${name}${value ? ` — vende por R$ ${formatNumber(value)}` : ''}`;
  }).join('\n');
}

function luxuryDiscount(player) {
  return String(player?.modoVida || '').toLowerCase() === 'luxuoso' ? LUXURY_DISCOUNT : 0;
}

function discountedPrice(price, discount) {
  return Math.round(number(price) * (1 - discount));
}

function ownedList(player, isHouse) {
  const list = isHouse ? player.casas : player.carros;
  return Array.isArray(list) ? list : [];
}

function formatDuration(ms) {
  const total = Math.max(1, Math.ceil(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days) return hours ? `${days}d ${hours}h` : `${days} dia(s)`;
  if (hours) return minutes ? `${hours}h ${minutes}min` : `${hours}h`;
  if (minutes) return seconds ? `${minutes}m ${seconds}s` : `${minutes}min`;
  return `${seconds}s`;
}

// Prisão com tempo real: libera sozinho quando o tempo acaba.
function prisonRemaining(player, now = Date.now()) {
  if (!player?.preso) return 0;
  if (!player.presoAte) {
    // Registros antigos (sem horário) passam a contar a partir de agora.
    player.presoAte = now + Math.max(1, number(player.tempoPrisao, 1)) * PRISON_TURN_MS;
  }
  const remaining = number(player.presoAte) - now;
  if (remaining <= 0) {
    player.preso = false;
    delete player.presoAte;
    delete player.tempoPrisao;
    return 0;
  }
  return remaining;
}

function ensureDirectory() {
  fs.mkdirSync(DATABASE_DIR, { recursive: true });
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// Leitura/gravação pelo rpgStore: arquivo corrompido ganha uma cópia de segurança
// em vez de ser trocado por dados vazios.
function readJson(filePath, fallback) {
  ensureDirectory();
  return store.readJson(filePath, fallback, { pretty: true });
}

function writeJson(filePath, data) {
  ensureDirectory();
  store.writeJson(filePath, data, { pretty: true });
}

function getPlayers() {
  const players = readJson(FILES.players, []);
  return Array.isArray(players) ? players : [];
}

function savePlayers(players) {
  writeJson(FILES.players, players);
  economySync.syncLegacyWrite(players);
}

function getPlayer(players, jid) {
  return players.find((player) => player.id === jid);
}

function parseInteger(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function parseMoney(value) {
  if (value === undefined || value === null || value === '') return NaN;
  const cents = profileService.cents(String(value));
  return cents > 0 ? profileService.fromCents(cents) : NaN;
}

function randomFrom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function number(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function formatNumber(value) {
  return number(value).toLocaleString('pt-BR');
}

function commandHelp(command, prefix) {
  const p = prefix || '!';
  const help = {
    depositar: `🏦 *DEPÓSITO RPG*\n\nServe para transferir dinheiro em espécie para sua conta bancária.\n\nComo usar:\n*${p}depositar <valor>*\nExemplo: *${p}depositar 5000*\n\nRequisitos:\n• possuir conta bancária;\n• possuir dinheiro suficiente;\n• valor maior que zero.\n\nErros comuns:\n• *Valor inválido*: use apenas números;\n• *Saldo insuficiente*: escolha um valor menor ou consulte *${p}saldorpg*.` ,
    sacar: `🏦 *SAQUE RPG*\n\nTransfere saldo bancário para o dinheiro em espécie.\n\nSintaxe: *${p}sacar <valor>*\nExemplo: *${p}sacarrpg 1000*\n\nRequisitos: conta bancária e saldo suficiente.`,
    status: `📊 *STATUS RPG*\n\nMostra XP global, level derivado, dinheiro, banco, profissão, empréstimos, estatísticas e patrimônio sem inventar dados.\n\nUse: *${p}statusrpg* ou *${p}status*`,
    saldo: `💰 *SALDO RPG*\n\nMostra apenas carteira, banco, total disponível, dívidas e patrimônio líquido.\n\nUse: *${p}saldorpg*`,
    trabalhar: `💼 *TRABALHAR*\n\nRealiza uma atividade e concede dinheiro e XP global.\n\nSintaxe: *${p}trabalhar* ou *${p}trabalhar <profissão>*\nExemplo: *${p}trabalhar vendedor*\n\nCada turno paga uma parte do salário da profissão (veja *${p}empregos*). O turno dura 15 segundos e depois você descansa 3 minutos.`,
    fazerpix: `💠 *FAZER PIX*\n\nTransfere dinheiro para outro jogador pela chave PIX.\n\nSintaxe: *${p}fazerpix chavePIX/valor*\nExemplo: *${p}fazerpix 12345678901@pix/500*\n\nO PIX não concede XP automaticamente; se uma regra futura conceder XP, ela deverá usar o XPService.`,
    historicoxp: `📜 *HISTÓRICO DE XP*\n\nExibe alterações de XP, motivo, origem, operação e level antes/depois.\n\nUse: *${p}historicoxp*`,
    rpg: `📚 *AJUDA RPG — COMO COMEÇAR*\n\n1️⃣ *${p}registrorpg seu nome* — cria seu personagem\n2️⃣ *${p}empregos* e *${p}trabalhar código* — escolha uma profissão e trabalhe\n3️⃣ *${p}abrirbanco* e *${p}depositar valor* — guarde dinheiro (no banco não pode ser roubado)\n4️⃣ *${p}rendimentorpg* — rende 1x por hora\n5️⃣ *${p}lojacasasrpg* · *${p}lojadeluxorpg* — compre casas e carros\n\n📊 *${p}statusrpg* · 💰 *${p}saldorpg* · 🏆 *${p}rankingrpg*\n🎲 *${p}apostarrpg* · 🕵️ *${p}assaltarrpg @pessoa* · 💸 *${p}transferirrpg @pessoa valor*\n\nMenu completo: *${p}menurpg*\nAjuda de um comando: *${p}trabalhar help*, *${p}depositar help*`
  };
  return help[command] || help.rpg;
}

function extractRawArgument(ctx) {
  const prefixAndCommand = `${ctx.prefix}${ctx.command}`;
  const body = typeof ctx.body === 'string' ? ctx.body : '';
  if (body.toLowerCase().startsWith(prefixAndCommand.toLowerCase())) {
    return body.slice(prefixAndCommand.length).trim();
  }
  return (ctx.args || []).join(' ').trim();
}

function getMentionedJid(info) {
  return info?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || null;
}

function getExitMessages(level) {
  for (const [limit, messages] of Object.entries(EXIT_MESSAGES)) {
    if (limit === 'infinity' || level < Number(limit)) return messages;
  }
  return EXIT_MESSAGES.infinity;
}


// ---------------- Imagem do menu (embutida) ----------------
// Usa a mesma imagem do menu principal (settings/todasimg.json). Na primeira vez baixa e
// salva em arquivos/rpg/midia/menu.jpg; depois usa sempre o arquivo salvo (sem internet).
// Para trocar: substitua o menu.jpg (ou apague para baixar de novo do todasimg.json).
const MEDIA_DIR = path.join(__dirname, 'midia');
const MENU_IMAGE_FILES = ['menu.jpg', 'menu.png'].map((name) => path.join(MEDIA_DIR, name));
const MAIN_MENU_IMAGES = path.resolve(__dirname, '../../settings/todasimg.json');
const MENU_DOWNLOAD_RETRY_MS = 30 * 60 * 1000;
let menuImageCache = null;
let menuDownloadFailedAt = 0;

function readLocalMenuImage() {
  for (const file of MENU_IMAGE_FILES) {
    try { if (fs.existsSync(file)) return fs.readFileSync(file); } catch (_) {}
  }
  return null;
}

function mainMenuImageUrls() {
  try {
    const list = JSON.parse(fs.readFileSync(MAIN_MENU_IMAGES, 'utf8')).imagens;
    return [...new Set((Array.isArray(list) ? list : []).filter((url) => /^https?:\/\//.test(String(url))))];
  } catch (_) {
    return [];
  }
}

async function downloadMenuImage(url) {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 1000) throw new Error('imagem vazia');
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

async function menuImage() {
  if (menuImageCache) return menuImageCache;
  const local = readLocalMenuImage();
  if (local) { menuImageCache = local; return local; }
  if (Date.now() - menuDownloadFailedAt < MENU_DOWNLOAD_RETRY_MS) return null;
  // No máximo 3 tentativas (imagem do menu principal primeiro) para o menu não demorar.
  for (const url of [...new Set([...mainMenuImageUrls(), ...MENU_IMAGES])].slice(0, 3)) {
    try {
      const buffer = await downloadMenuImage(url);
      if (!buffer) continue;
      try {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
        fs.writeFileSync(MENU_IMAGE_FILES[0], buffer);
        console.log('[RPG] Imagem do menu salva no bot (arquivos/rpg/midia/menu.jpg).');
      } catch (error) {
        console.error('[RPG] Não foi possível salvar a imagem do menu:', error.message);
      }
      menuImageCache = buffer;
      return buffer;
    } catch (error) {
      console.warn(`[RPG] Não consegui baixar a imagem do menu (${error?.cause?.code || error?.message}): ${url}`);
    }
  }
  menuDownloadFailedAt = Date.now();
  return null;
}

// ---------------- Menu RPG ----------------
// Menu principal curto (categorias) + submenus completos: ".menurpg banco".
const MENU_SECTIONS = [
  { key: 'inicio', aliases: ['comecar', 'começar', 'perfil'], icon: '🚀', title: 'COMEÇAR & PERFIL', highlight: ['registrorpg nome', 'statusrpg', 'ajudarpg'], items: [
    ['registrorpg nome', 'criar seu personagem'], ['ajudarpg', 'guia rápido'], ['statusrpg', 'seu status completo'], ['perfilrpg', 'perfil resumido'],
    ['avatar', 'responda uma imagem: foto do status'], ['historicoxp', 'histórico de XP'], ['comprarescova', 'escova (R$ 50)'], ['escovar', '+XP 1x por dia'],
    ['modosvida', 'ver modos de vida'], ['escolhervida modo', 'trocar a cada 24h'], ['sairrpg', 'apagar personagem']], also: 'status' },
  { key: 'trabalho', aliases: ['emprego', 'empregos'], icon: '💼', title: 'TRABALHO', highlight: ['trabalhar', 'empregos'], items: [
    ['empregos', 'profissões e salários'], ['trabalhar', 'trabalhar um turno (15s + 3min de descanso)'], ['trabalhar código', 'trocar de profissão e trabalhar'],
    ['trabalho código', 'só trocar de profissão'], ['salario', 'quanto você ganha']] },
  { key: 'banco', aliases: ['bancos', 'dinheiro', 'pix'], icon: '🏦', title: 'BANCO & PIX', highlight: ['saldorpg', 'depositar valor', 'pix @pessoa valor'], items: [
    ['abrirbanco nome', 'abrir conta (bônus R$ 100)'], ['banco', 'sua conta'], ['bancos', 'bancos e taxas'], ['saldorpg', 'carteira + banco'],
    ['depositar valor', 'carteira → banco (ou "tudo")'], ['sacarrpg valor', 'banco → carteira (ou "tudo")'], ['rendimentorpg', 'rende 1x por hora'],
    ['extrato_bancario', 'movimentações'], ['pix @pessoa valor', 'banco → banco'], ['transferirrpg @pessoa valor', 'carteira/banco → carteira'],
    ['fazerpix chave/valor', 'PIX pela chave'], ['meupix', 'sua chave PIX'], ['emprestimo valor parcelas', 'pegar empréstimo'],
    ['parcelas', 'parcelas a pagar ("parcelas pagar")'], ['emprestimos', 'seus empréstimos'], ['rankbancos', 'ranking dos bancos']],
    also: 'bancorpg · abrir_conta · selecionar_banco · minhaconta · depositarrpg · depositar_banco · sacar_banco · transferir_banco · historico_bancario · solicitar_emprestimo · financiamento' },
  { key: 'lojas', aliases: ['loja', 'casas', 'carros'], icon: '🛍️', title: 'CASAS & CARROS', highlight: ['lojacasasrpg', 'lojadeluxorpg'], items: [
    ['lojacasasrpg', 'loja de casas'], ['comprarrpgcasa nº', 'comprar casa'], ['minhascasasrpg', 'suas casas'], ['venderrpgcasa nº', 'vender (70%)'],
    ['lojadeluxorpg', 'loja de carros'], ['comprarrpgdeluxo nº', 'comprar carro'], ['garagemrpg', 'seus carros'], ['venderrpgdeluxo nº', 'vender (70%)'],
    ['pagarpva', 'IPVA (vence a cada 7 dias)']], also: 'meuscarros' },
  { key: 'risco', aliases: ['acao', 'ação', 'aposta', 'crime'], icon: '🎲', title: 'AÇÃO & RISCO', highlight: ['apostarrpg valor', 'assaltarrpg @pessoa'], items: [
    ['apostarrpg', 'regras da casa de apostas'], ['apostarrpg valor', 'apostar (1x a cada 30s)'], ['assaltarrpg @pessoa', 'assaltar a carteira (35% de ser preso)'],
    ['pagarfianca', 'sair da prisão (R$ 5.000)']] },
  { key: 'investimentos', aliases: ['investir', 'bolsa', 'imoveis', 'imóveis'], icon: '📈', title: 'INVESTIMENTOS', highlight: ['bolsa', 'fundos', 'imoveis'], items: [
    ['bolsa', 'ações e preços'], ['comprar_acao TICKER qtd', 'comprar ações'], ['vender_acao TICKER qtd', 'vender ações'], ['fundos', 'fundos de investimento'],
    ['comprar_fundo id cotas', 'comprar cotas'], ['vender_fundo id cotas', 'vender cotas'], ['imoveis', 'imóveis para alugar'], ['comprar_imovel tipo', 'comprar imóvel'],
    ['vender_imovel tipo', 'vender (95%)'], ['alugar', 'receber aluguéis (1x por dia)'], ['recursos', 'preços de recursos']], also: 'acoes · mercado · precos' },
  { key: 'empresas', aliases: ['empresa'], icon: '🏢', title: 'EMPRESAS', highlight: ['criar_empresa tipo nome', 'empresa'], items: [
    ['criar_empresa tipo nome', 'abrir empresa (R$ 5.000)'], ['empresa', 'suas empresas e lucro por dia'], ['contratar [nº] cargo salário', 'contratar (mín. R$ 1.500)'],
    ['demitir [nº]', 'demitir'], ['caixa sacar valor [nº]', 'retirar lucro'], ['produtos', 'produção']], also: 'empresa_status · caixa · estoque' },
  { key: 'cidade', aliases: ['ranking', 'rankings', 'economia', 'governo'], icon: '🌍', title: 'CIDADE & RANKINGS', highlight: ['rankingrpg', 'rankingpatrimonial', 'economia'], items: [
    ['rankingrpg', 'ranking de XP'], ['rankingpatrimonial', 'ranking de patrimônio'], ['perfil', 'perfil econômico'], ['patrimonio', 'seus bens'],
    ['extrato', 'suas movimentações'], ['dividas', 'suas dívidas'], ['pagar valor', 'pagar dívida antiga'], ['doar @pessoa valor', 'doar do banco (sem taxa)'],
    ['economia', 'indicadores'], ['governo', 'caixa do governo'], ['impostos', 'imposto estimado'], ['pagar_imposto valor', 'pagar imposto (+score)'],
    ['noticias', 'notícias da cidade'], ['economiaajuda', 'ajuda da economia'], ['modorpg on/off', 'admins: ligar/desligar'], ['tickeconomia dias', 'dono: avançar calendário']],
    also: 'saldo · historico · eventos · orcamento · inflacao · juros · desemprego' }
];

function findMenuSection(value) {
  const wanted = normalizeName(value);
  if (!wanted) return null;
  return MENU_SECTIONS.find((section) => section.key === wanted || section.aliases.some((alias) => normalizeName(alias) === wanted)) || null;
}

function renderMenuSection(section, prefix) {
  return `${section.icon} *${section.title}*\n\n` +
    section.items.map(([cmd, desc]) => `• *${prefix}${cmd}* — ${desc}`).join('\n') +
    (section.also ? `\n\n🔁 Também funcionam: ${section.also.split(' · ').map((cmd) => `${prefix}${cmd}`).join(' · ')}` : '') +
    `\n\n📋 Outras categorias: ${MENU_SECTIONS.filter((item) => item !== section).map((item) => item.key).join(' · ')}\nUse: *${prefix}menurpg categoria*`;
}

function renderRpgMenu(prefix, botName, sender, summary) {
  const now = new Date();
  const currentTime = now.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  const currentDate = now.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const me = summary
    ? `│ ⭐ Level ${summary.level} · ${formatNumber(summary.xp)} XP\n│ 💵 R$ ${profileService.formatMoney(summary.cash)} · 💳 R$ ${profileService.formatMoney(summary.bank)}\n`
    : `│ 🆕 Crie seu personagem:\n│ ${prefix}registrorpg seu nome\n`;
  return `╭──── 🎮 *MENU RPG* ────╮
│ 👤 @${sender.split('@')[0]}
${me}│ 📅 ${currentDate} · ⏰ ${currentTime}
╰─────────────────────╯

${MENU_SECTIONS.map((section) => `${section.icon} *${section.title}* → _${prefix}menurpg ${section.key}_\n${section.highlight.map((cmd) => `   • ${prefix}${cmd}`).join('\n')}`).join('\n\n')}

📋 Lista completa de uma categoria:
*${prefix}menurpg banco* (ou trabalho, lojas, risco...)
📚 Primeira vez? *${prefix}ajudarpg*`;
}

// Resumo do jogador no topo do menu (null se ainda não registrado).
function menuSummary(sender) {
  try {
    if (!getPlayer(getPlayers(), sender)) return null;
    const profile = profileService.getProfile(sender);
    return { level: profile.level, xp: profile.xp, cash: profile.cash, bank: profile.bank };
  } catch (_) {
    return null;
  }
}

function createPix() {
  let pix = '';
  for (let index = 0; index < 11; index += 1) pix += Math.floor(Math.random() * 10);
  return `${pix}@pix`;
}

async function sendMenu(ctx) {
  if (!ctx.isGroup || !ctx.isRpgEnabled(ctx.from)) {
    await ctx.reply(`⚠️ O modo RPG está desativado neste grupo.\n\nPara ativar, um administrador deve usar:\n*${ctx.prefix}modorpg 1*`);
    return;
  }

  // Submenu: só texto, uma mensagem (sem áudio e imagem).
  if (ctx.args?.[0]) {
    const section = findMenuSection(ctx.args.join(' '));
    if (!section) {
      await ctx.reply(`❓ Categoria não encontrada.\nCategorias: ${MENU_SECTIONS.map((item) => item.key).join(' · ')}\nUse: *${ctx.prefix}menurpg banco*`);
      return;
    }
    await ctx.reply(renderMenuSection(section, ctx.prefix));
    return;
  }

  const lastMenu = menuSentAt.get(ctx.from) || 0;
  if (Date.now() - lastMenu < MENU_COOLDOWN_MS) {
    // O menu acabou de ser enviado neste grupo: só reage, sem mandar tudo de novo.
    await react(ctx, '☝️');
    return;
  }
  menuSentAt.set(ctx.from, Date.now());

  const caption = renderRpgMenu(ctx.prefix, ctx.botName, ctx.sender, menuSummary(ctx.sender));
  const quoted = { quoted: ctx.info };

  // Imagem do menu principal, embutida no bot (baixada 1x e salva em arquivos/rpg/midia/menu.jpg).
  const image = await menuImage();
  if (image) {
    try {
      await send(ctx, ctx.from, { image, caption, contextInfo: { mentionedJid: [ctx.sender] } }, quoted);
      return;
    } catch (error) {
      console.error('[RPG] Imagem do menu falhou, enviando só texto:', error?.message || error);
    }
  }
  // Nenhuma imagem funcionou: o menu sai só em texto (antes aparecia "Erro ao carregar o menu").
  try {
    await send(ctx, ctx.from, { text: caption, contextInfo: { mentionedJid: [ctx.sender] } }, quoted);
  } catch (error) {
    console.error('[RPG] Erro ao enviar o menu:', error?.message || error);
    await ctx.reply('❌ Não consegui enviar o menu RPG agora. Tente de novo em instantes.');
  }
}

async function handleModeToggle(ctx) {
  if (!ctx.isGroup) return ctx.reply('Este comando só pode ser usado em grupos.');
  const verification = await ctx.getVerification();
  const canManage = verification.isSenderAdmin || verification.isSenderOwner || verification.isSenderDonoBot;
  if (!canManage) return ctx.reply('🚫 Só administradores do grupo podem ligar ou desligar o RPG.');
  // Antes exigia que o BOT fosse admin, sem necessidade: ligar o RPG não mexe no grupo.
  const option = String(ctx.args[0] || '').toLowerCase();
  const on = ['1', 'on', 'ligar', 'ativar', 'sim'].includes(option);
  const off = ['0', 'off', 'desligar', 'desativar', 'nao', 'não'].includes(option);
  const enabled = ctx.isRpgEnabled(ctx.from);
  if (!on && !off) {
    return ctx.reply(`🎮 RPG neste grupo: *${enabled ? 'ligado ✅' : 'desligado ❌'}*\n\nUse *${ctx.prefix}${ctx.command} on* ou *${ctx.prefix}${ctx.command} off*`);
  }
  const mention = `@${ctx.sender.split('@')[0]}`;
  if (on === enabled) return ctx.reply(`ℹ️ O RPG já está ${enabled ? 'ligado' : 'desligado'} neste grupo.`);
  ctx.setRpgEnabled(ctx.from, on);
  return ctx.reply(on
    ? `✅ RPG *ligado* por ${mention}!\nComece com *${ctx.prefix}registrorpg seu nome* e veja tudo em *${ctx.prefix}menurpg*.`
    : `❌ RPG *desligado* por ${mention}.`, [ctx.sender]);
}

async function handleAvatar(ctx) {
  const imageMessage = ctx.info?.message?.imageMessage || ctx.info?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
  if (!imageMessage) {
    return ctx.reply(`❌ Envie ou responda uma *imagem* com o comando *${ctx.prefix}avatar*`);
  }

  // Anti-spam: 1 troca de avatar por minuto; imagem até 5 MB.
  const lastAvatar = avatarChangedAt.get(ctx.sender) || 0;
  if (Date.now() - lastAvatar < 60 * 1000) return warnOnce(ctx, 'avatar', `⏳ Espere *${formatDuration(60 * 1000 - (Date.now() - lastAvatar))}* para trocar o avatar de novo.`);
  if (Number(imageMessage.fileLength || 0) > 5 * 1024 * 1024) return ctx.reply('❌ Imagem muito grande. Envie uma imagem de até 5 MB.');
  avatarChangedAt.set(ctx.sender, Date.now());
  try {
    const buffer = await ctx.downloadImage(imageMessage);
    const mimeType = imageMessage.mimetype || 'image/jpeg';
    const extension = mimeType.includes('png') ? 'png' : 'jpg';
    if (!FormData || !Blob || !fetch) throw new Error('As APIs nativas de upload não estão disponíveis neste ambiente.');
    const formData = new FormData();
    formData.append('file', new Blob([buffer], { type: mimeType }), `avatar.${extension}`);
    const response = await fetch('https://tedzinho.com.br/upload', {
      method: 'POST',
      body: formData
    });
    const uploaded = await response.json();
    if (!uploaded.fileUrl) throw new Error(uploaded.message || 'Resposta inválida do servidor de upload.');

    const avatars = readJson(FILES.avatars, []);
    const avatarIndex = avatars.findIndex((avatar) => avatar.id === ctx.sender);
    if (avatarIndex >= 0) avatars[avatarIndex].avatar = uploaded.fileUrl;
    else avatars.push({ id: ctx.sender, avatar: uploaded.fileUrl });
    writeJson(FILES.avatars, avatars);
    return ctx.reply(`✅ Avatar atualizado! Ele aparece no seu *${ctx.prefix}statusrpg*.`);
  } catch (error) {
    console.error('[RPG] Erro no avatar:', error.message);
    return ctx.reply('❌ Não foi possível atualizar o avatar. Tente novamente com outra imagem.');
  }
}

// Trabalho: 15s trabalhando + espera de 3 min entre um turno e outro (antes eram só 15s,
// o que permitia trabalhar sem parar).
const WORK_DURATION_MS = 15 * 1000;
const WORK_COOLDOWN_MS = 3 * 60 * 1000;

async function handleWork(ctx, player) {
  const cooldowns = readJson(FILES.cooldowns, {});
  const now = Date.now();
  const lastWork = number(cooldowns[ctx.sender], 0);
  if (workingPlayers.has(ctx.sender)) {
    return warnOnce(ctx, 'trabalho', `⏳ Você já está trabalhando! Aguarde *${formatDuration(WORK_DURATION_MS - (now - lastWork))}*.`);
  }
  if (now - lastWork < WORK_COOLDOWN_MS) {
    return warnOnce(ctx, 'trabalho', `😮‍💨 Você está descansando. Próximo turno em *${formatDuration(WORK_COOLDOWN_MS - (now - lastWork))}*.`);
  }

  cooldowns[ctx.sender] = now;
  writeJson(FILES.cooldowns, cooldowns);
  workingPlayers.add(ctx.sender);
  // Antes era uma mensagem "começou a trabalhar"; agora é só uma reação (menos mensagens).
  await react(ctx, '💼');

  setTimeout(async () => {
    try {
      const operationId = `work:${ctx.sender}:${ctx.info?.key?.id || now}`;
      const result = profileService.completeWork(ctx.sender, {
        operationId,
        pushName: player.nome,
        lifeMode: player.modoVida,
        reason: 'Trabalho — turno concluído',
        source: 'trabalho'
      });
      if (result.duplicate) return;
      const pay = result.pay;
      const pct = (value) => `${Math.round(value * 100)}%`;
      const bonuses = [
        pay.experience > 0 ? `experiência +${pct(pay.experience)}` : null,
        pay.levelBonus > 0 ? `level +${pct(pay.levelBonus)}` : null,
        pay.worker > 0 ? `trabalhador +${pct(pay.worker)}` : null
      ].filter(Boolean);
      const day = pay.variation >= 1.05 ? '😄 Dia bom!' : pay.variation <= 0.95 ? '😓 Dia puxado.' : '🙂 Dia normal.';
      const levelMessage = result.levelUp ? `\n🎉 *LEVEL UP!* Você alcançou o Level *${result.afterLevel}*.` : '';
      const jobTip = result.jobName ? '' : `\n\n💡 Sem profissão você faz só bicos. Veja *${ctx.prefix}empregos* e use *${ctx.prefix}trabalhar código*.`;
      await send(ctx, ctx.from, {
        text: `💼 *Turno concluído!* ${day}\n\n` +
          `👔 Profissão: *${result.jobName || 'Bico (sem profissão)'}*\n` +
          `💰 Pagamento base: R$ ${profileService.formatMoney(pay.base)}\n` +
          `📈 Bônus: ${bonuses.length ? bonuses.join(' · ') : 'nenhum ainda'}\n` +
          `💸 *Você ganhou: R$ ${profileService.formatMoney(result.earnedMoney)}*\n` +
          `⭐ XP: +${result.earnedXp} (total ${formatNumber(result.afterXp)})\n` +
          `🔁 Turnos trabalhados: ${result.workCount} · próximo em ${formatDuration(WORK_COOLDOWN_MS - WORK_DURATION_MS)}` +
          levelMessage + jobTip
      }, { quoted: ctx.info });
    } catch (error) {
      console.error('[RPG] Falha ao concluir trabalho:', error);
      await send(ctx, ctx.from, { text: `❌ Não foi possível concluir o trabalho: ${error.message}` }, { quoted: ctx.info });
    } finally {
      workingPlayers.delete(ctx.sender);
    }
  }, WORK_DURATION_MS);
}

async function handleStatus(ctx, player) {
  const now = Date.now();
  const profile = profileService.getProfile(ctx.sender, { pushName: player.nome });
  const avatars = readJson(FILES.avatars, []);
  const avatar = avatars.find((item) => item.id === ctx.sender)?.avatar;
  const bank = bankById(profile.bankId || profile.bankName || player.banco);
  const info = profile.levelInfo;
  const bar = '▰'.repeat(Math.round(info.progressPercent / 10)) + '▱'.repeat(10 - Math.round(info.progressPercent / 10));
  const jailed = prisonRemaining(player, now);
  const ipva = ipvaStatus(player, now);
  // Só mostra o que existe (antes eram várias linhas "Não disponível").
  const lines = [
    `👤 *${profile.name}*${player.idade ? ` · ${player.idade} anos` : ''}`,
    `⭐ Level *${profile.level}* · ${formatNumber(profile.xp)} XP`,
    `${bar} ${info.progressPercent}% (faltam ${info.remainingXp} XP)`,
    '',
    `💵 Carteira: R$ ${profileService.formatMoney(profile.cash)}`,
    `💳 Banco${bank ? ` (${bank.nome})` : ''}: R$ ${profileService.formatMoney(profile.bank)}`,
    profile.debt > 0 ? `📉 Dívidas: R$ ${profileService.formatMoney(profile.debt)}` : null,
    `📦 Patrimônio líquido: *R$ ${profileService.formatMoney(profile.netWorth)}*`,
    '',
    `💼 Profissão: ${profile.profession || 'bico (sem profissão)'} · ${profile.workCount || 0} turno(s)`,
    player.modoVida ? `🌱 Modo de vida: ${player.modoVida}` : null,
    player.casas?.length ? `🏠 Casas: ${player.casas.length}` : null,
    player.carros?.length ? `🚘 Carros: ${player.carros.length}` : null,
    ipva ? (ipva.overdue ? '🚨 IPVA atrasado' : '📄 IPVA em dia') : null,
    jailed ? `⛓️ Preso por mais ${formatDuration(jailed)}` : null,
    player.pix ? `💠 PIX: ${player.pix}` : null
  ].filter((line) => line !== null);
  const caption = `╭━━━〔 📊 *STATUS RPG* 〕━━━╮\n${lines.map((line) => line ? `┃ ${line}` : '┃').join('\n')}\n╰━━━━━━━━━━━━━━━━━━━━━╯`;
  if (avatar) {
    try {
      return await send(ctx, ctx.from, { image: { url: avatar }, caption }, { quoted: ctx.info });
    } catch (error) {
      console.error('[RPG] Avatar do status falhou:', error?.message || error);
    }
  }
  return ctx.reply(caption);
}

// Qualquer comando do RPG reconhecido conta como "tratado", mesmo quando a resposta
// é descartada pela fila anti-spam (antes isso fazia o index procurar o comando de novo).
async function handleCommand(ctx) {
  const command = String(ctx.command || '').toLowerCase();
  if (!RPG_COMMANDS.has(command)) return false;
  await handleRpgCommand(ctx);
  return true;
}

async function handleRpgCommand(ctx) {
  const command = ctx.command.toLowerCase();
  if (!RPG_COMMANDS.has(command)) return false;

  if (command === 'modorpg') {
    await handleModeToggle(ctx);
    return true;
  }
  if (['rpg', 'menurpg'].includes(command)) {
    await sendMenu(ctx);
    return true;
  }
  if (command === 'avatar') {
    await handleAvatar(ctx);
    return true;
  }

  const players = economySync.syncLegacyRead(getPlayers());
  let player = getPlayer(players, ctx.sender);
  const requirePlayer = async () => {
    if (player) return true;
    await ctx.reply(`❌ Você não está registrado no RPG!\nUse: *${ctx.prefix}registrorpg nome*`);
    return false;
  };

  if (command === 'ajudarpg') {
    await ctx.reply(commandHelp('rpg', ctx.prefix));
    return true;
  }

  if (command === 'registrorpg') {
    if (!ctx.isGroup) {
      await ctx.reply('Esse comando só pode ser usado em grupos.');
      return true;
    }
    if (player) {
      await ctx.reply(`✅ Você já está registrado como *${player.nome}*.\nVeja seu personagem: *${ctx.prefix}statusrpg*`);
      return true;
    }
    // Nome limpo: sem quebra de linha nem formatação, de 2 a 25 caracteres.
    const name = extractRawArgument(ctx).replace(/[\r\n\t*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 25).trim();
    if (name.length < 2) {
      await ctx.reply(`📝 Escolha um nome (2 a 25 letras).\nUse: *${ctx.prefix}registrorpg Seu Nome*`);
      return true;
    }
    const age = Math.floor(Math.random() * 43) + 17;
    player = { id: ctx.sender, nome: name, idade: age, dinheiro: 100, xp: 0, nivel: 1, pix: createPix(), registradoEm: Date.now() };
    players.push(player);
    savePlayers(players);
    await ctx.reply(
      `✅ *Bem-vindo(a) ao RPG, ${name}!*\n\n` +
      `🎂 Idade: ${age} anos\n💰 Dinheiro inicial: R$ 100\n💠 Chave PIX: ${player.pix}\n\n` +
      `👉 Próximos passos:\n• *${ctx.prefix}trabalhar* — ganhe dinheiro e XP\n• *${ctx.prefix}abrirbanco* — abra sua conta\n• *${ctx.prefix}ajudarpg* — guia rápido`);
    return true;
  }

  if (command === 'comprarescova') {
    if (!await requirePlayer()) return true;
    if (player.escova) return ctx.reply(`🪥 Você já tem uma escova! Use *${ctx.prefix}escovar* uma vez por dia.`);
    try {
      const paid = profileService.payFromCashAndBank(ctx.sender, BRUSH.price, 'Compra de escova', { pushName: player.nome, source: 'escova' });
      player.dinheiro = paid.cash;
      player.carteiraBanco = paid.bank;
    } catch (error) {
      return ctx.reply(`💸 A escova custa R$ ${BRUSH.price}. ${error.message}`);
    }
    player.escova = true;
    savePlayers(players);
    await ctx.reply(`🪥 Escova comprada por R$ ${BRUSH.price}!\nEscove 1x por dia com *${ctx.prefix}escovar* e ganhe *+${BRUSH.xp} XP* (sequência de dias dá bônus).`);
    return true;
  }

  if (command === 'escovar') {
    if (!await requirePlayer()) return true;
    if (!player.escova) return ctx.reply(`🪥 Você não tem escova! Compre com *${ctx.prefix}comprarescova* (R$ ${BRUSH.price}).`);
    // Antes não fazia nada. Agora: 1x por dia, +XP, com bônus por dias seguidos.
    const today = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    if (player.ultimaEscovacao === today) return warnOnce(ctx, 'escovar', `✨ Você já escovou hoje! Volte amanhã (sequência: ${player.sequenciaEscovar || 1} dia(s)).`, '🪥');
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    player.sequenciaEscovar = player.ultimaEscovacao === yesterday ? number(player.sequenciaEscovar, 0) + 1 : 1;
    player.ultimaEscovacao = today;
    const xp = BRUSH.xp + Math.min(BRUSH.maxStreakBonus, player.sequenciaEscovar - 1);
    let entry = null;
    try { entry = profileService.addXP(ctx.sender, xp, 'Escovou os dentes', 'escovar', `brush:${ctx.sender}:${today}`, { pushName: player.nome }); } catch (error) { console.error('[RPG] XP escovar:', error.message); }
    savePlayers(players);
    await ctx.reply(`✨ Dentes escovados! Que sorriso brilhante 😁\n⭐ +${xp} XP · 🔥 sequência: ${player.sequenciaEscovar} dia(s)${entry?.levelUp ? `\n🎉 *LEVEL UP!* Level ${entry.levelAfter}` : ''}`);
    return true;
  }

  if (command === 'meupix') {
    if (!await requirePlayer()) return true;
    if (!player.pix) {
      // Jogadores antigos sem chave ganham uma agora.
      player.pix = createPix();
      savePlayers(players);
    }
    await send(ctx, ctx.from, {
      text: `💠 *Sua chave PIX*\n\n*${player.pix}*\n\nPara receber, a pessoa usa:\n*${ctx.prefix}fazerpix ${player.pix}/valor*\nou *${ctx.prefix}transferirrpg ${player.pix}/valor*`,
      interactiveButtons: [{
        name: 'cta_copy',
        buttonParamsJson: JSON.stringify({ display_text: 'Copiar Chave PIX', id: 'pix_copia_e_cola', copy_code: player.pix })
      }]
    }, { quoted: ctx.info });
    return true;
  }

  if (command === 'fazerpix') {
    if (!await requirePlayer()) return true;
    if (ctx.args[0]?.toLowerCase() === 'help' || ctx.args[0]?.toLowerCase() === 'ajuda') return ctx.reply(commandHelp('fazerpix', ctx.prefix));
    const [pix, valueText] = (ctx.args[0] || '').split('/');
    const value = parseMoney(valueText);
    if (!pix || !Number.isFinite(value) || value <= 0) return ctx.reply(`❌ Formato inválido. Use: chavePIX/valor. Exemplo: *${ctx.prefix}fazerpix 06179180069@pix/500*`);
    if (!pix.endsWith('@pix')) return ctx.reply("❌ Chave PIX inválida. Deve terminar com '@pix'.");
    const target = players.find((candidate) => candidate.pix === pix);
    if (!target) return ctx.reply('❌ Nenhum jogador encontrado com essa chave PIX.');
    if (target.id === ctx.sender) return ctx.reply('🤨 Você não pode transferir para si mesmo.');
    try {
      const result = profileService.transferCash(ctx.sender, target.id, value, { operationId: `pix-legacy:${ctx.info?.key?.id || `${ctx.sender}:${target.id}:${value}`}`, pushName: player.nome, description: 'PIX legado', source: 'pix' });
      player.dinheiro = result.sender;
      target.dinheiro = result.recipient;
      savePlayers(players);
    } catch (error) {
      return ctx.reply(`❌ ${error.message}\n\nComo corrigir: consulte *${ctx.prefix}saldorpg* e tente novamente com um valor menor.`);
    }
    await ctx.reply(`✅ Transferência feita com sucesso!\n\n💸 Valor: *R$ ${formatNumber(value)}*\n📤 Para: *${target.nome}*\n🔐 Via chave PIX: *${pix}*`);
    return true;
  }

  if (command === 'trabalhar') {
    if (!await requirePlayer()) return true;
    const jailed = prisonRemaining(player);
    if (jailed) {
      await warnOnce(ctx, 'preso', `⛓️ Você está preso! Sai em *${formatDuration(jailed)}* ou use *${ctx.prefix}pagarfianca*.`, '⛓️');
      return true;
    }
    const requestedJob = ctx.args[0]?.toLowerCase();
    if (requestedJob === 'help' || requestedJob === 'ajuda') {
      await ctx.reply(commandHelp('trabalhar', ctx.prefix));
      return true;
    }
    if (requestedJob) {
      const job = profileService.getJob(requestedJob);
      if (!job) {
        await ctx.reply(`❌ Profissão não encontrada.\nComo corrigir: use *${ctx.prefix}empregos* para ver os códigos disponíveis.`);
        return true;
      }
      const profile = profileService.getProfile(ctx.sender, { pushName: player.nome });
      const missingLevel = Math.max(0, job.minLevel - profile.level);
      const missingXp = Math.max(0, job.minXp - profile.xp);
      if (missingLevel > 0 || missingXp > 0) {
        await ctx.reply(`💼 *TRABALHO: ${job.nome.toUpperCase()}*\n\n⭐ Level atual: *${profile.level}*\n⭐ Level mínimo: *${job.minLevel}*\n✨ XP global atual: *${profile.xp}*\n✨ XP mínimo: *${job.minXp}*\n\n❌ Você ainda não possui os requisitos.\nFalta: *${missingLevel} level* e *${missingXp} XP*.\n\nComo corrigir: realize atividades disponíveis no RPG e tente novamente.`);
        return true;
      }
      profileService.setJob(ctx.sender, job, { pushName: player.nome });
      player.profissao = job.nome;
    }
    await handleWork(ctx, player);
    return true;
  }

  if (command === 'abrirbanco') {
    if (!await requirePlayer()) return true;
    const wanted = extractRawArgument(ctx);
    const chosen = wanted ? bankById(wanted) : null;
    if (wanted && !chosen) return ctx.reply(`❌ Banco não encontrado: *${wanted}*\nBancos: ${BANKS.map((bank) => bank.nome).join(', ')}`);
    // Antes: quem zerava o banco podia "abrir" de novo e ganhar +100 infinitas vezes.
    const firstTime = !player.contaAberta && !(number(player.carteiraBanco) > 0);
    if (chosen) {
      player.banco = chosen.id;
      try { require('./bankSystem').selectBankFor(ctx.sender, chosen.id, player.nome); } catch (error) { console.error('[RPG] abrir banco:', error.message); }
    }
    if (!firstTime && player.contaAberta) {
      savePlayers(players);
      return ctx.reply(chosen ? `🏦 Banco alterado para *${chosen.nome}*.` : `🏦 Você já tem conta${bankById(player.banco) ? ` no *${bankById(player.banco).nome}*` : ''}.\nTrocar de banco: *${ctx.prefix}abrirbanco nome*`);
    }
    player.contaAberta = true;
    if (firstTime) player.carteiraBanco = profileService.adjustBankBalance(ctx.sender, 100, 'Bônus de abertura de conta', { pushName: player.nome }).after;
    player.areaInvestimento = 1;
    savePlayers(players);
    const bank = bankById(player.banco);
    await ctx.reply(`✅ *Conta aberta${bank ? ` no ${bank.nome}` : ''}!*${firstTime ? '\n🎁 Bônus de boas-vindas: R$ 100 no banco' : ''}\n\n` +
      (bank ? '' : `🏦 Escolha seu banco: *${ctx.prefix}abrirbanco nome* (${BANKS.map((item) => item.nome).join(', ')})\n`) +
      `📥 Depositar: *${ctx.prefix}depositar valor*\n📈 Render: *${ctx.prefix}rendimentorpg*`);
    return true;
  }

  if (command === 'minhaconta') {
    if (!player || player.carteiraBanco === undefined) return ctx.reply(`Você ainda não criou uma conta.\nUse: *${ctx.prefix}abrirbanco*`);
    await ctx.reply(`🏦 *Sua Conta Bancária RPG* 🏦\n\n💰 Saldo: R$ ${formatNumber(player.carteiraBanco)}\n🧠 XP: ${formatNumber(player.xp)}\n⬆️ Nível: ${player.nivel || 1}`);
    return true;
  }

  if (command === 'perfilrpg') {
    if (!await requirePlayer()) return true;
    await ctx.reply(`📜 *Perfil RPG* 📜\n\n👤 Nome: ${player.nome}\n🎂 Idade: ${player.idade}\n🚻 Gênero: ${player.genero || 'Não informado'}\n💰 Dinheiro: R$ ${formatNumber(player.dinheiro)}\n⭐ XP: ${formatNumber(player.xp)}\n⬆️ Nível: ${player.nivel || 1}${prisonRemaining(player) ? `\n⛓️ Preso por mais ${formatDuration(prisonRemaining(player))}` : ''}`);
    return true;
  }

  if (command === 'sacarrpg' || command === 'depositarrpg' || command === 'depositar') {
    if (!await requirePlayer()) return true;
    const operation = command === 'sacarrpg' ? 'sacar' : 'depositar';
    if (ctx.args[0]?.toLowerCase() === 'help' || ctx.args[0]?.toLowerCase() === 'ajuda') {
      await ctx.reply(commandHelp(operation, ctx.prefix));
      return true;
    }
    const value = String(ctx.args[0] || '').toLowerCase() === 'tudo' ? NaN : parseBrMoney(ctx.args[0]);
    if (!ctx.args[0]) return ctx.reply(`🏦 *${operation.toUpperCase()} RPG*\n\n${operation === 'depositar' ? 'Coloca dinheiro em espécie no banco.' : 'Traz dinheiro do banco para a carteira.'}\n\nUse: *${ctx.prefix}${command} <valor>*\nExemplo: *${ctx.prefix}${command} 5000*\n\nConsulte seu saldo com *${ctx.prefix}saldorpg*.`);
    let amountValue = value;
    if (String(ctx.args[0]).toLowerCase() === 'tudo') {
      const current = profileService.getProfile(ctx.sender, { pushName: player.nome });
      amountValue = operation === 'depositar' ? current.cash : current.bank;
    }
    if (!Number.isFinite(amountValue) || amountValue <= 0) return ctx.reply(`❌ Valor inválido.\nUse: *${ctx.prefix}${command} valor* ou *${ctx.prefix}${command} tudo*\nExemplos: 500 · 1.000 · 2,5k`);
    if (!Number.isFinite(Number(player.carteiraBanco)) && operation === 'sacar') return ctx.reply(`Você ainda não criou uma conta.\nUse: *${ctx.prefix}abrirbanco*`);
    try {
      const result = profileService.transferCashBank(ctx.sender, operation === 'depositar' ? 'deposit' : 'withdraw', amountValue, { pushName: player.nome, description: operation === 'depositar' ? 'Depósito RPG' : 'Saque RPG' });
      player.dinheiro = result.cash;
      player.carteiraBanco = result.bank;
      savePlayers(players);
      await ctx.reply(`✅ ${operation === 'depositar' ? 'Depósito' : 'Saque'} de R$ ${profileService.formatMoney(amountValue)} realizado.\n💵 Carteira: R$ ${profileService.formatMoney(result.cash)}\n💳 Banco: R$ ${profileService.formatMoney(result.bank)}`);
    } catch (error) {
      await ctx.reply(`❌ ${error.message}\n\nComo corrigir: confira seu saldo com *${ctx.prefix}saldorpg* e tente um valor menor.`);
    }
    return true;
  }

  if (command === 'saldorpg') {
    if (!await requirePlayer()) return true;
    const summary = profileService.getFinancialSummary(ctx.sender, { pushName: player.nome });
    const bank = bankById(summary.bankName || player.banco);
    const fm = profileService.formatMoney;
    await ctx.reply(
      `💰 *SALDO RPG*\n\n` +
      `💵 Carteira: R$ ${fm(summary.cash)}\n` +
      `💳 Banco${bank ? ` (${bank.nome})` : ''}: R$ ${fm(summary.bank)}\n` +
      `➕ Total disponível: *R$ ${fm(summary.available)}*\n` +
      (summary.debt > 0 ? `📉 Dívidas: R$ ${fm(summary.debt)}\n` : '') +
      `📦 Patrimônio líquido: R$ ${fm(summary.netWorth)}\n\n` +
      `💡 Carteira pode ser roubada; banco não.`);
    return true;
  }

  if (command === 'rendimentorpg') {
    if (!await requirePlayer()) return true;
    const balance = profileService.getProfile(ctx.sender, { pushName: player.nome }).bank;
    if (balance <= 0) return ctx.reply(`🏦 Você não tem saldo no banco para render.\nDeposite com *${ctx.prefix}depositar valor*.`);
    const now = Date.now();
    const last = number(player.ultimoRendimento, 0);
    if (now - last < INCOME_COOLDOWN_MS) {
      await warnOnce(ctx, 'rendimento', `⏳ Seu dinheiro ainda está rendendo.\nPróximo rendimento em *${formatDuration(INCOME_COOLDOWN_MS - (now - last))}*.`);
      return true;
    }
    const result = calculateIncome(balance, player.modoVida);
    if (result.income <= 0) {
      return ctx.reply(`🏦 Seu saldo ainda é pequeno demais para render.\nDeposite mais com *${ctx.prefix}depositar valor*.`);
    }
    const bank = profileService.adjustBankBalance(ctx.sender, result.income, 'Rendimento bancário', { pushName: player.nome });
    player.carteiraBanco = bank.after;
    player.ultimoRendimento = now;
    savePlayers(players);
    await ctx.reply(
      `📈 *Rendimento aplicado!*\n\n` +
      `🏦 Saldo anterior: R$ ${profileService.formatMoney(balance)}\n` +
      `📊 Taxa efetiva: ${(result.effectiveRate * 100).toFixed(2).replace('.', ',')}%` +
      `${result.investorBonus ? ' (com bônus de Investidor +10%)' : ''}\n` +
      `➕ Rendimento: R$ ${profileService.formatMoney(result.income)}${result.capped ? ' (limite máximo)' : ''}\n` +
      `💰 Novo saldo: R$ ${profileService.formatMoney(bank.after)}\n\n` +
      `🕒 Próximo rendimento em ${formatDuration(INCOME_COOLDOWN_MS)}.`
    );
    return true;
  }

  if (command === 'sairrpg') {
    if (!await requirePlayer()) return true;
    // Não deixa sair com dívida (antes dava para sair e "zerar" a vida mantendo empréstimos).
    const exitProfile = profileService.getProfile(ctx.sender, { pushName: player.nome });
    if (exitProfile.debt > 0) return ctx.reply(`❌ Você tem R$ ${profileService.formatMoney(exitProfile.debt)} em dívidas. Quite antes de sair (*${ctx.prefix}parcelas*).`);
    if (!ctx.args[0] || ctx.args[0].toLowerCase() !== 'confirmar') return ctx.reply(`⚠️ *Sair do RPG apaga seu personagem*: nome, casas, carros e progresso.\n\nPara confirmar: *${ctx.prefix}sairrpg confirmar*`);
    const message = randomFrom(getExitMessages(number(player.nivel, 1)));
    const index = players.findIndex((candidate) => candidate.id === ctx.sender);
    players.splice(index, 1);
    savePlayers(players);
    await ctx.reply(`✅ Seus dados foram apagados com sucesso.\n\n${message}`);
    return true;
  }

  if (command === 'historicoxp') {
    if (!await requirePlayer()) return true;
    const rows = profileService.xpHistory(ctx.sender, 10);
    if (!rows.length) {
      await ctx.reply('📜 Ainda não há alterações de XP registradas.');
      return true;
    }
    const when = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    await ctx.reply(`📜 *HISTÓRICO DE XP* (últimos 10)\n\n${rows.map((row) => `${when(row.at)} · *${row.xpDelta > 0 ? '+' : ''}${row.xpDelta} XP* · ${row.reason}${row.levelUp ? ` · 🎉 level ${row.levelAfter}` : ''}`).join('\n')}\n\n⭐ XP total: ${formatNumber(rows[0].xpAfter)}`);
    return true;
  }

  if (command === 'status' || command === 'statusrpg') {
    if (!await requirePlayer()) return true;
    await handleStatus(ctx, player);
    return true;
  }

  if (command === 'lojadeluxorpg' || command === 'lojacasasrpg') {
    const isHouse = command === 'lojacasasrpg';
    const catalog = isHouse ? HOUSES : LUXURY_CARS;
    const owned = new Set(player ? ownedList(player, isHouse) : []);
    const discount = player ? luxuryDiscount(player) : 0;
    const funds = player ? profileService.getProfile(ctx.sender, { pushName: player.nome }) : null;
    const available = funds ? funds.cash + funds.bank : 0;
    const lines = catalog.map((item, index) => {
      const price = discountedPrice(item.preco, discount);
      const mark = owned.has(item.nome) ? '✅' : (player && available >= price ? '🟢' : '▫️');
      return `${mark} *${index + 1}.* ${item.nome} — R$ ${formatNumber(price)}`;
    });
    await ctx.reply(
      `${isHouse ? '🏡 *LOJA DE CASAS DE LUXO*' : '💎 *LOJA DE CARROS DE LUXO*'}\n\n` +
      lines.join('\n') +
      `\n\n✅ já é seu · 🟢 dá para comprar` +
      (player ? `\n💰 Carteira + banco: R$ ${formatNumber(available)}` : '') +
      (discount ? `\n👑 Desconto Luxuoso: -${Math.round(discount * 100)}% (já aplicado)` : '') +
      `\n\nPara comprar: *${ctx.prefix}${isHouse ? 'comprarrpgcasa' : 'comprarrpgdeluxo'} número*`);
    return true;
  }

  if (command === 'minhascasasrpg') {
    if (!await requirePlayer()) return true;
    if (!player.casas?.length) return ctx.reply(`🏠 Você ainda não possui nenhuma casa.\nVeja a loja: *${ctx.prefix}lojacasasrpg*`);
    await ctx.reply(`🏡 *SUAS CASAS* (${player.casas.length})\n\n${ownedLines(player.casas, HOUSES)}\n\n💲 Vender: *${ctx.prefix}venderrpgcasa número* (recebe ${Math.round(SELL_RATE * 100)}% do valor)`);
    return true;
  }

  if (command === 'comprarrpgcasa' || command === 'comprarrpgdeluxo') {
    if (!await requirePlayer()) return true;
    const isHouse = command === 'comprarrpgcasa';
    const shop = isHouse ? 'lojacasasrpg' : 'lojadeluxorpg';
    if (!ctx.args[0]) return ctx.reply(`Use: *${ctx.prefix}${command} número*\nVeja os números em *${ctx.prefix}${shop}*.`);
    const catalog = isHouse ? HOUSES : LUXURY_CARS;
    const index = parseInteger(ctx.args[0]) - 1;
    if (!Number.isFinite(index) || index < 0 || index >= catalog.length) return ctx.reply(`❌ Número inválido. Escolha entre 1 e ${catalog.length} (veja *${ctx.prefix}${shop}*).`);
    const item = catalog[index];
    const property = isHouse ? 'casas' : 'carros';
    player[property] = Array.isArray(player[property]) ? player[property] : [];
    // Antes dava para comprar o mesmo item de novo: pagava 2x, mas o patrimônio contava 1x.
    if (player[property].includes(item.nome)) return ctx.reply(`✅ Você já tem ${isHouse ? 'a casa' : 'o carro'} *${item.nome}*.\nEscolha outro em *${ctx.prefix}${shop}*.`);
    const ipvaBefore = isHouse ? null : ipvaStatus(player);
    if (ipvaBefore?.overdue) return ctx.reply(`🚨 Seu IPVA está atrasado. Pague com *${ctx.prefix}pagarpva* antes de comprar outro carro.`);
    const discount = luxuryDiscount(player);
    const price = discountedPrice(item.preco, discount);
    let paid;
    try {
      // Usa a carteira primeiro e completa com o banco (não precisa sacar antes).
      paid = profileService.payFromCashAndBank(ctx.sender, price, `Compra de ${item.nome}`, { pushName: player.nome, operationId: `buy:${ctx.info?.key?.id || Date.now()}`, source: command });
    } catch (error) {
      return ctx.reply(`💸 ${error.message}\n\n🏷️ Preço: R$ ${formatNumber(price)}`);
    }
    player.dinheiro = paid.cash;
    player.carteiraBanco = paid.bank;
    player[property].push(item.nome);
    if (!isHouse && !number(player.ipvaVenceEm, 0)) player.ipvaVenceEm = Date.now() + IPVA.cycleMs; // primeiro carro: 7 dias até o 1º IPVA
    savePlayers(players);
    const icon = isHouse ? '🏠' : '🚘';
    const payment = [
      paid.fromCash > 0 ? `carteira R$ ${formatNumber(paid.fromCash)}` : null,
      paid.fromBank > 0 ? `banco R$ ${formatNumber(paid.fromBank)}` : null
    ].filter(Boolean).join(' + ');
    const caption = `${icon} Você comprou ${isHouse ? 'a casa' : 'o carro'} *${item.nome}*!\n\n` +
      `💰 Valor pago: R$ ${formatNumber(price)}${discount ? ` (desconto Luxuoso -${Math.round(discount * 100)}%)` : ''}\n` +
      `💳 Pagamento: ${payment}\n` +
      `📄 ${item.descricao}\n` +
      `${isHouse ? '🏘️' : '🅿️'} Você tem ${player[property].length} ${isHouse ? 'casa(s)' : 'carro(s)'} · veja em *${ctx.prefix}${isHouse ? 'minhascasasrpg' : 'garagemrpg'}*`;
    try {
      await send(ctx, ctx.from, { image: { url: item.imagem }, caption }, { quoted: ctx.info });
    } catch (error) {
      // Se a imagem falhar, a compra já foi feita: confirma por texto.
      console.error('[RPG] Imagem da compra falhou:', error?.message || error);
      await ctx.reply(caption);
    }
    return true;
  }

  if (command === 'garagemrpg' || command === 'meuscarros') {
    if (!await requirePlayer()) return true;
    if (!player.carros?.length) return ctx.reply(`🚗 Você ainda não tem nenhum carro na garagem.\nVeja a loja: *${ctx.prefix}lojadeluxorpg*`);
    const ipvaInfo = ipvaLine(ipvaStatus(player)).replace('*pagarpva*', `*${ctx.prefix}pagarpva*`);
    savePlayers(players);
    await ctx.reply(`🚘 *SUA GARAGEM* (${player.carros.length})\n\n${ownedLines(player.carros, LUXURY_CARS)}\n\n${ipvaInfo}\n💲 Vender: *${ctx.prefix}venderrpgdeluxo número* (recebe ${Math.round(SELL_RATE * 100)}% do valor)`);
    return true;
  }

  if (command === 'venderrpgcasa' || command === 'venderrpgdeluxo') {
    if (!await requirePlayer()) return true;
    const isHouse = command === 'venderrpgcasa';
    const property = isHouse ? 'casas' : 'carros';
    const listCommand = isHouse ? 'minhascasasrpg' : 'garagemrpg';
    const list = Array.isArray(player[property]) ? player[property] : [];
    if (!list.length) return ctx.reply(`${isHouse ? '🏠 Você não tem casas' : '🚗 Você não tem carros'} para vender.`);
    if (!ctx.args[0]) return ctx.reply(`💲 Use: *${ctx.prefix}${command} número*\n\n${ownedLines(list, isHouse ? HOUSES : LUXURY_CARS)}`);
    const index = parseInteger(ctx.args[0]) - 1;
    if (!Number.isFinite(index) || index < 0 || index >= list.length) return ctx.reply(`❌ Número inválido. Escolha entre 1 e ${list.length} (veja *${ctx.prefix}${listCommand}*).`);
    const name = list[index];
    const value = sellValue(name, isHouse ? HOUSES : LUXURY_CARS);
    if (value <= 0) return ctx.reply(`❌ Não encontrei o valor de *${name}* na loja, então ele não pode ser vendido.`);
    if (!isHouse && ipvaStatus(player)?.overdue) {
      savePlayers(players);
      return ctx.reply(`🚨 Seu IPVA está atrasado. Pague com *${ctx.prefix}pagarpva* antes de vender um carro.`);
    }
    const hasBank = player.carteiraBanco !== undefined && player.carteiraBanco !== null;
    const destination = hasBank ? 'banco' : 'carteira';
    // Confirmação: evita vender algo caro sem querer.
    if (String(ctx.args[1] || '').toLowerCase() !== 'confirmar') {
      return ctx.reply(
        `💲 *Vender ${isHouse ? 'casa' : 'carro'}: ${name}*\n\n` +
        `🏷️ Valor na loja: R$ ${formatNumber(catalogPrice(name, isHouse ? HOUSES : LUXURY_CARS))}\n` +
        `💰 Você recebe: *R$ ${formatNumber(value)}* (${Math.round(SELL_RATE * 100)}%) no ${destination}\n\n` +
        `Para confirmar: *${ctx.prefix}${command} ${index + 1} confirmar*`);
    }
    const description = `Venda de ${name}`;
    const meta = { pushName: player.nome, operationId: `sell:${ctx.info?.key?.id || Date.now()}`, source: command };
    if (hasBank) player.carteiraBanco = profileService.adjustBankBalance(ctx.sender, value, description, meta).after;
    else player.dinheiro = profileService.adjustCash(ctx.sender, value, description, meta).after;
    list.splice(index, 1);
    player[property] = list;
    if (!isHouse && !list.length) delete player.ipvaVenceEm; // sem carros, sem IPVA
    savePlayers(players);
    await ctx.reply(
      `✅ *${name}* ${isHouse ? 'vendida' : 'vendido'}!\n\n` +
      `💰 Recebido: R$ ${formatNumber(value)} no ${destination}\n` +
      `${isHouse ? '🏘️' : '🅿️'} Restam ${list.length} ${isHouse ? 'casa(s)' : 'carro(s)'}`);
    return true;
  }

  if (command === 'escolhervida') {
    if (!await requirePlayer()) return true;
    const rawChoice = ctx.args[0]?.toLowerCase();
    const choice = rawChoice === 'economico' ? 'econômico' : rawChoice;
    if (!choice) return ctx.reply(`🌱 Modo de vida atual: *${player.modoVida || 'Nenhum'}*\n\nUse: *${ctx.prefix}escolhervida trabalhador/investidor/aventureiro/econômico/luxuoso*`);
    if (!LIFE_MODES.includes(choice)) return ctx.reply(`❌ Modo inválido!\nUse: *${ctx.prefix}escolhervida trabalhador/investidor/aventureiro/econômico/luxuoso*`);
    const now = Date.now();
    const limit = 24 * 60 * 60 * 1000;
    if (player.ultimoModoVida && now - player.ultimoModoVida < limit) {
      const remaining = ((limit - (now - player.ultimoModoVida)) / 3600000).toFixed(1);
      return ctx.reply(`⏳ Você só pode trocar de modo a cada 24h.\nFaltam *${remaining}h* para trocar novamente.`);
    }
    player.modoVida = choice;
    player.ultimoModoVida = now;
    savePlayers(players);
    await ctx.reply(`✅ *${player.nome}*, seu novo modo de vida é: *${choice}* 🌍\nTudo pronto para uma nova jornada!`);
    return true;
  }

  if (command === 'modosvida') {
    await ctx.reply(`📚 *Modos de Vida Disponíveis*:\n\n1. *Trabalhador* - +20% ao trabalhar\n2. *Investidor* - +10% no rendimento bancário\n3. *Aventureiro* - +XP em tudo\n4. *Econômico* - -10% no IPVA e na taxa de transferência\n5. *Luxuoso* - 10% de desconto em casas e carros de luxo\n\nUse: *${ctx.prefix}escolhervida nome*`);
    return true;
  }

  if (command === 'pagarfianca') {
    if (!await requirePlayer()) return true;
    if (!prisonRemaining(player)) {
      savePlayers(players);
      return ctx.reply('✅ Você não está preso.');
    }
    const bail = 5000;
    if (number(player.dinheiro) < bail) return ctx.reply(`💸 Você não tem dinheiro suficiente para pagar a fiança.\n💵 Fiança: *${bail} moedas*`);
    player.dinheiro = profileService.adjustCash(ctx.sender, -bail, 'Pagamento de fiança', { pushName: player.nome }).after;
    player.preso = false;
    delete player.tempoPrisao;
    delete player.presoAte;
    savePlayers(players);
    await ctx.reply(`🔓 Você pagou *${bail} moedas* e foi libertado da prisão!\nNão cometa mais crimes, hein... 👮`);
    return true;
  }

  if (command === 'assaltarrpg') {
    const targetJid = getMentionedJid(ctx.info);
    if (!targetJid) return ctx.reply(`⚠️ Marque a pessoa que você quer assaltar.\nEx: *${ctx.prefix}assaltarrpg @pessoa*`);
    if (!await requirePlayer()) return true;
    const victim = getPlayer(players, targetJid);
    if (!victim) return ctx.reply('❌ Essa pessoa não está registrada no RPG.');
    if (targetJid === ctx.sender) return ctx.reply('❌ Você não pode se assaltar, gênio.');
    const now = Date.now();
    const jailed = prisonRemaining(player, now);
    if (jailed) return warnOnce(ctx, 'preso', `⛓️ Você está preso! Sai em *${formatDuration(jailed)}* ou use *${ctx.prefix}pagarfianca*.`, '⛓️');
    const sinceLastRobbery = now - number(player.ultimoAssalto, 0);
    if (sinceLastRobbery < ROBBERY_COOLDOWN_MS) {
      return warnOnce(ctx, 'assalto', `🕵️ A polícia está de olho em você. Espere *${formatDuration(ROBBERY_COOLDOWN_MS - sinceLastRobbery)}* para assaltar de novo.`);
    }
    // Vítima recém-assaltada fica protegida (antes vários podiam zerar a mesma pessoa).
    const shield = number(victim.protegidoAte, 0) - now;
    if (shield > 0) return ctx.reply(`🛡️ *${victim.nome}* foi assaltado(a) há pouco e está sob proteção policial.\nTente de novo em *${formatDuration(shield)}*.`);
    const victimCash = profileService.getProfile(targetJid, { pushName: victim.nome }).cash;
    if (victimCash < ROBBERY.minVictimCash) {
      return ctx.reply(`❌ *${victim.nome}* está liso(a), tem menos de R$ ${formatNumber(ROBBERY.minVictimCash)} na carteira.\n💡 Dinheiro no banco não pode ser roubado.`);
    }

    player.ultimoAssalto = now;
    const mentions = [targetJid];
    const victimTag = `@${targetJid.split('@')[0]}`;

    if (Math.random() < ROBBERY.policeChance) {
      // Pego pela polícia: prisão + multa paga à vítima como indenização.
      const turns = Math.floor(Math.random() * ROBBERY.maxPrisonTurns) + 1;
      player.preso = true;
      player.tempoPrisao = turns;
      player.presoAte = now + turns * PRISON_TURN_MS;
      const robberCash = profileService.getProfile(ctx.sender, { pushName: player.nome }).cash;
      const fine = Math.min(ROBBERY.maxFine, Math.floor(robberCash * ROBBERY.fineRate));
      if (fine > 0) {
        const paid = profileService.transferCash(ctx.sender, targetJid, fine, { operationId: `robbery-fine:${ctx.info?.key?.id || now}`, pushName: player.nome, description: 'Multa por tentativa de assalto', source: 'assalto' });
        player.dinheiro = paid.sender;
        victim.dinheiro = paid.recipient;
      }
      savePlayers(players);
      await ctx.reply(
        `🚨 *${player.nome} tentou assaltar ${victimTag}, mas foi preso!*\n\n` +
        `⛓️ Prisão: *${formatDuration(turns * PRISON_TURN_MS)}*\n` +
        (fine > 0 ? `💸 Multa: *R$ ${formatNumber(fine)}* (paga à vítima)\n` : '') +
        `🪪 Para sair antes: *${ctx.prefix}pagarfianca*`, mentions);
      return true;
    }

    // Sucesso: rouba de 5% a 20% da carteira da vítima, com teto.
    const percent = ROBBERY.minSteal + Math.random() * (ROBBERY.maxSteal - ROBBERY.minSteal);
    const stolen = Math.max(1, Math.min(ROBBERY.maxStolen, Math.floor(victimCash * percent)));
    const result = profileService.transferCash(targetJid, ctx.sender, stolen, { operationId: `robbery:${ctx.info?.key?.id || now}`, pushName: victim.nome, description: `Assaltado por ${player.nome}`, source: 'assalto' });
    victim.dinheiro = result.sender;
    player.dinheiro = result.recipient;
    victim.protegidoAte = now + ROBBERY.victimShieldMs;
    savePlayers(players);
    await ctx.reply(
      `💰 *Assalto realizado com sucesso!*\n\n` +
      `👤 Assaltante: ${player.nome}\n` +
      `🎯 Vítima: ${victimTag}\n` +
      `🪙 Valor roubado: *R$ ${formatNumber(stolen)}* (${Math.round(percent * 100)}% da carteira)\n` +
      `🛡️ A vítima fica protegida por ${formatDuration(ROBBERY.victimShieldMs)}.\n` +
      `💡 Dica: dinheiro no banco não pode ser roubado.`, mentions);
    return true;
  }

  if (command === 'apostarrpg') {
    if (!await requirePlayer()) return true;
    const house = readJson(FILES.bets, { total: 0, nivel: 1 });
    house.total = Math.max(0, number(house.total, 0));
    house.nivel = number(house.nivel, 1) || 1;
    if (!ctx.args[0] || ['help', 'ajuda'].includes(ctx.args[0].toLowerCase())) {
      return ctx.reply(
        `🎰 *CASA DE APOSTAS*\n\n` +
        `Use: *${ctx.prefix}apostarrpg valor*  (ex: *${ctx.prefix}apostarrpg 1000*)\n\n` +
        `🎲 Vitória: *${Math.round(BET.winChance * 100)}%* de chance → recebe *2x* o valor\n` +
        `💎 Jackpot: *${Math.round(BET.jackpotChance * 100)}%* de chance → leva o acumulado (até ${BET.jackpotMaxMultiplier}x a aposta)\n` +
        `💰 Acumulado agora: *R$ ${formatNumber(house.total)}*\n` +
        `📏 Aposta: de R$ ${formatNumber(BET.min)} a R$ ${formatNumber(BET.max)}\n` +
        `⏱️ Uma aposta a cada ${formatDuration(BET.cooldownMs)}`);
    }
    const value = parseInteger(ctx.args[0]);
    if (!Number.isFinite(value) || value < BET.min) return ctx.reply(`❌ Valor inválido. A aposta mínima é R$ ${formatNumber(BET.min)}.`);
    if (value > BET.max) return ctx.reply(`❌ A aposta máxima é R$ ${formatNumber(BET.max)}.`);
    const jailedBet = prisonRemaining(player);
    if (jailedBet) return warnOnce(ctx, 'preso', `⛓️ Você está preso! Sai em *${formatDuration(jailedBet)}*.`, '⛓️');
    const now = Date.now();
    const sinceLastBet = now - number(player.ultimaAposta, 0);
    if (sinceLastBet < BET.cooldownMs) return warnOnce(ctx, 'aposta', `🎰 Calma! Próxima aposta em *${formatDuration(BET.cooldownMs - sinceLastBet)}*.`);
    const cash = profileService.getProfile(ctx.sender, { pushName: player.nome }).cash;
    if (cash < value) return ctx.reply(`💸 Você não tem dinheiro suficiente.\nNa carteira: R$ ${formatNumber(cash)}`);

    player.ultimaAposta = now;
    // O aviso de aposta alta vai junto da resposta (uma mensagem só).
    const warning = value >= 50000 ? `${randomFrom(BET_WARNINGS)}\n\n` : '';
    const opId = ctx.info?.key?.id || `${ctx.sender}:${now}`;
    player.dinheiro = profileService.adjustCash(ctx.sender, -value, 'Aposta na Casa de Apostas', { pushName: player.nome, operationId: `bet:${opId}`, source: 'aposta' }).after;

    const roll = Math.random();
    let text;
    if (roll < BET.jackpotChance && house.total > 0) {
      // Jackpot: leva o acumulado, limitado a um múltiplo da aposta (aposta pequena não leva tudo).
      const jackpot = Math.min(house.total, value * BET.jackpotMaxMultiplier);
      const prize = value + jackpot;
      player.dinheiro = profileService.adjustCash(ctx.sender, prize, 'Jackpot da Casa de Apostas', { pushName: player.nome, operationId: `bet-jackpot:${opId}`, source: 'aposta' }).after;
      house.total -= jackpot;
      house.nivel = 1;
      text = `💎 *JACKPOT, ${player.nome}!*\n\n🪙 Apostado: R$ ${formatNumber(value)}\n🏆 Recebeu: *R$ ${formatNumber(prize)}*\n💰 Acumulado restante: R$ ${formatNumber(house.total)}`;
    } else if (roll < BET.jackpotChance + BET.winChance) {
      const prize = value * 2;
      player.dinheiro = profileService.adjustCash(ctx.sender, prize, 'Prêmio da Casa de Apostas', { pushName: player.nome, operationId: `bet-win:${opId}`, source: 'aposta' }).after;
      text = `🎉 *Você ganhou, ${player.nome}!*\n\n🪙 Apostado: R$ ${formatNumber(value)}\n🏆 Recebeu: *R$ ${formatNumber(prize)}* (lucro R$ ${formatNumber(value)})\n💰 Carteira: R$ ${formatNumber(player.dinheiro)}`;
    } else {
      // Só uma parte da aposta perdida vai para o acumulado (antes 115% — criava dinheiro do nada).
      const toPot = Math.floor(value * BET.potShare);
      house.total += toPot;
      house.nivel += 1;
      text = `😢 *Você perdeu, ${player.nome}...*\n\n🪙 Apostado: R$ ${formatNumber(value)}\n💰 Acumulado do jackpot: *R$ ${formatNumber(house.total)}*\n💸 Carteira: R$ ${formatNumber(player.dinheiro)}`;
    }
    savePlayers(players);
    writeJson(FILES.bets, house);
    await ctx.reply(warning + text);
    return true;
  }

  if (command === 'pagarpva') {
    if (!await requirePlayer()) return true;
    const now = Date.now();
    const status = ipvaStatus(player, now);
    if (!status) return ctx.reply('🚗 Você não tem carros, então não paga IPVA.');
    const detail =
      `🚘 Carros: ${status.cars.length} (valor R$ ${formatNumber(status.carsValue)})\n` +
      `🧾 IPVA (${Math.round(IPVA.rate * 100)}%${status.economic ? ', -10% Econômico' : ''}): R$ ${formatNumber(status.base)}` +
      (status.fee ? `\n⚠️ Multa por atraso (${Math.round(IPVA.lateFee * 100)}%): R$ ${formatNumber(status.fee)}` : '');
    if (!status.canPay) {
      savePlayers(players);
      return ctx.reply(`✅ *Seu IPVA está em dia!*\n\n${detail}\n📅 Vence em *${formatDuration(status.dueAt - now)}*\n💡 O pagamento abre 2 dias antes do vencimento.`);
    }
    let paid;
    try {
      paid = profileService.payFromCashAndBank(ctx.sender, status.total, status.fee ? 'IPVA atrasado com multa' : 'Pagamento de IPVA', { pushName: player.nome, operationId: `ipva:${ctx.info?.key?.id || now}`, source: 'ipva' });
    } catch (error) {
      savePlayers(players);
      return ctx.reply(`💸 ${error.message}\n\n${detail}\n💰 Total: R$ ${formatNumber(status.total)}`);
    }
    player.dinheiro = paid.cash;
    player.carteiraBanco = paid.bank;
    // Pagando adiantado, o novo prazo conta a partir do vencimento; atrasado, a partir de agora.
    player.ipvaVenceEm = Math.max(now, status.dueAt) + IPVA.cycleMs;
    savePlayers(players);
    await ctx.reply(`✅ *IPVA pago!*\n\n${detail}\n💰 Total pago: R$ ${formatNumber(status.total)}\n📅 Próximo vencimento em *${formatDuration(player.ipvaVenceEm - now)}*`);
    return true;
  }


  if (command === 'transferirrpg') {
    const usage = `💸 *TRANSFERÊNCIA RPG*\n\n` +
      `Use uma destas formas:\n` +
      `• *${ctx.prefix}transferirrpg @pessoa 500*\n` +
      `• *${ctx.prefix}transferirrpg nome/500*\n` +
      `• *${ctx.prefix}transferirrpg chave@pix/500*\n\n` +
      `💳 Sai da sua carteira e, se faltar, do banco. A pessoa recebe na carteira.\n` +
      `🏦 Bancos iguais: sem taxa · bancos diferentes: ${Math.round(TRANSFER.feeRate * 100)}% de taxa\n` +
      `Escolha seu banco com *${ctx.prefix}bancorpg nome* (${BANKS.map((bank) => bank.nome).join(', ')}).`;
    if (!ctx.args.length || ['help', 'ajuda'].includes(String(ctx.args[0]).toLowerCase())) return ctx.reply(usage);
    if (!await requirePlayer()) return true;

    // Destinatário: marcação, chave PIX ou nome (nome repetido pede marcação).
    const mentioned = getMentionedJid(ctx.info);
    let target = null;
    let valueText = '';
    if (mentioned) {
      target = getPlayer(players, mentioned);
      valueText = ctx.args.filter((arg) => !arg.startsWith('@')).pop() || '';
      if (!target) return ctx.reply('❌ A pessoa marcada não está registrada no RPG.');
    } else {
      const raw = ctx.args.join(' ');
      const slash = raw.lastIndexOf('/');
      if (slash <= 0) return ctx.reply(usage);
      const key = raw.slice(0, slash).trim();
      valueText = raw.slice(slash + 1).trim();
      if (key.toLowerCase().endsWith('@pix')) {
        target = players.find((candidate) => candidate.pix === key.toLowerCase());
        if (!target) return ctx.reply('❌ Nenhum jogador encontrado com essa chave PIX.');
      } else {
        const matches = players.filter((candidate) => normalizeName(candidate.nome) === normalizeName(key));
        if (!matches.length) return ctx.reply(`❌ Nenhum jogador chamado *${key}*.\n💡 Marque a pessoa: *${ctx.prefix}transferirrpg @pessoa valor*`);
        if (matches.length > 1) return ctx.reply(`⚠️ Existem ${matches.length} jogadores chamados *${key}*. Marque a pessoa certa:\n*${ctx.prefix}transferirrpg @pessoa valor*`);
        target = matches[0];
      }
    }
    if (target.id === ctx.sender) return ctx.reply('🤨 Você não pode transferir para si mesmo.');
    const value = parseBrMoney(valueText);
    if (!Number.isFinite(value) || value < TRANSFER.min) return ctx.reply(`❌ Valor inválido. Mínimo: R$ ${formatNumber(TRANSFER.min)}.\nExemplos: 500 · 1.000 · 2,5k · 1m`);
    if (value > TRANSFER.max) return ctx.reply(`❌ O máximo por transferência é R$ ${formatNumber(TRANSFER.max)}.`);
    const senderBank = bankById(player.banco);
    const targetBank = bankById(target.banco);
    if (!senderBank || !targetBank) {
      const who = !senderBank ? 'Você precisa' : `*${target.nome}* precisa`;
      return ctx.reply(`🏦 ${who} escolher um banco antes.\nUse: *${ctx.prefix}bancorpg nome*\nBancos: ${BANKS.map((bank) => bank.nome).join(', ')}`);
    }
    const now = Date.now();
    const since = now - number(player.ultimaTransferencia, 0);
    if (since < TRANSFER.cooldownMs) return warnOnce(ctx, 'transferencia', `⏳ Aguarde *${formatDuration(TRANSFER.cooldownMs - since)}* para fazer outra transferência.`);

    const economic = String(player.modoVida || '').toLowerCase() === 'econômico';
    const rate = senderBank.id === targetBank.id ? 0 : TRANSFER.feeRate * (economic ? 1 - TRANSFER.economicDiscount : 1);
    const fee = Math.round(value * rate * 100) / 100;
    const received = Math.round((value - fee) * 100) / 100;
    let result;
    try {
      result = profileService.transferFromCashAndBank(ctx.sender, target.id, value, { recipientValue: received, operationId: `transfer-rpg:${ctx.info?.key?.id || `${ctx.sender}:${target.id}:${now}`}`, pushName: player.nome, description: `Transferência para ${target.nome}`, source: 'transferirrpg' });
    } catch (error) {
      return ctx.reply(`💸 ${error.message}\n\nVocê tentou enviar R$ ${formatNumber(value)}${fee ? ` (a taxa de R$ ${formatNumber(fee)} já está inclusa)` : ''}.`);
    }
    if (result.duplicate) return true;
    player.dinheiro = result.senderCash;
    player.carteiraBanco = result.senderBank;
    target.dinheiro = result.recipientCash;
    player.ultimaTransferencia = now;
    savePlayers(players);
    const source = [
      result.fromCash > 0 ? `carteira R$ ${formatNumber(result.fromCash)}` : null,
      result.fromBank > 0 ? `banco R$ ${formatNumber(result.fromBank)}` : null
    ].filter(Boolean).join(' + ');
    await ctx.reply(
      `💸 *Transferência realizada!*\n\n` +
      `👤 De: *${player.nome}*\n` +
      `👤 Para: @${target.id.split('@')[0]}\n` +
      `🏦 ${senderBank.nome} → ${targetBank.nome}\n` +
      `💰 Enviado: R$ ${formatNumber(value)} (${source})\n` +
      `🧾 ${fee > 0 ? `Taxa: R$ ${formatNumber(fee)} (${(rate * 100).toFixed(1).replace('.0', '').replace('.', ',')}%${economic ? ', desconto Econômico' : ''})` : 'Sem taxa — mesmo banco!'}\n` +
      `📥 Recebido: *R$ ${formatNumber(received)}* na carteira`, [target.id]);
    return true;
  }

  if (command === 'bancorpg') {
    if (!await requirePlayer()) return true;
    const bankName = extractRawArgument(ctx);
    const current = bankById(player.banco);
    const list = BANKS.map((bank) => `• ${bank.nome}`).join('\n');
    if (!bankName) return ctx.reply(`🏦 Seu banco: *${current?.nome || 'nenhum'}*\n\nEscolha um:\n${list}\n\nUse: *${ctx.prefix}bancorpg nome*  (ex: *${ctx.prefix}bancorpg nubank*)`);
    // Antes aceitava qualquer texto ("Nubank" ≠ "nubank" cobrava taxa e não contava no ranking).
    const bank = bankById(bankName);
    if (!bank) return ctx.reply(`❌ Banco não encontrado: *${bankName}*\n\nBancos disponíveis:\n${list}`);
    player.banco = bank.id;
    savePlayers(players);
    // Mesmo banco também no sistema bancário (.banco, .pix, .emprestimo).
    try { require('./bankSystem').selectBankFor(ctx.sender, bank.id, player.nome); } catch (error) { console.error('[RPG] sincronizar banco:', error.message); }
    await ctx.reply(`✅ Banco registrado: *${bank.nome}*\n\nTransferências para clientes do ${bank.nome} não têm taxa.`);
    return true;
  }

  if (command === 'rankingrpg') {
    const ranking = [...players].sort((first, second) => number(second.xp) - number(first.xp)).slice(0, 10);
    if (!ranking.length) return ctx.reply('🏆 Ainda não há jogadores registrados no RPG.');
    const medals = ['🥇', '🥈', '🥉'];
    const myPosition = players.length ? [...players].sort((first, second) => number(second.xp) - number(first.xp)).findIndex((candidate) => candidate.id === ctx.sender) + 1 : 0;
    const message = `🏆 *RANKING RPG — XP*\n\n` + ranking.map((candidate, index) =>
      `${medals[index] ? `${medals[index]} ` : ''}${index + 1}º ${candidate.nome || 'Jogador'} — Lv ${candidate.nivel || 1} · ${formatNumber(candidate.xp)} XP`
    ).join('\n') + (myPosition > 10 ? `\n\n📍 Você está em ${myPosition}º lugar.` : '');
    await ctx.reply(message);
    return true;
  }

  if (command === 'rankbancos') {
    const ratings = readJson(FILES.bankRatings, {});
    const ranking = BANKS.map((bank) => {
      const clients = players.filter((candidate) => bankById(candidate.banco)?.id === bank.id).length;
      const scores = Array.isArray(ratings[bank.id]) ? ratings[bank.id] : [];
      const average = scores.length ? (scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1) : bank.estrelas;
      return { ...bank, clients, average };
    }).sort((first, second) => second.clients - first.clients);
    let message = '🏦 *Ranking dos Bancos RPG*\n\n';
    ranking.forEach((bank, index) => {
      message += `*${index + 1}º lugar: ${bank.nome}*\n👥 Clientes: ${bank.clients}\n⭐ Avaliação: ${bank.average} estrelas\n\n`;
    });
    await ctx.reply(message.trim());
    return true;
  }

  return false;
}

function isRpgCommand(command) {
  return RPG_COMMANDS.has(String(command || '').toLowerCase());
}

module.exports = { isRpgCommand, handleCommand, FILES, RPG_COMMANDS };
