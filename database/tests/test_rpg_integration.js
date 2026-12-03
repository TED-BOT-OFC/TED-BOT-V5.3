'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const rpg = require(path.join(PROJECT_ROOT, 'arquivos/rpg/rpgSystem'));
const profileService = require(path.join(PROJECT_ROOT, 'arquivos/rpg/rpgProfileService'));
const rpgManager = require(path.join(PROJECT_ROOT, 'database/sistema/rpgManager'));
const data = require(path.join(PROJECT_ROOT, 'arquivos/rpg/rpgData'));

const files = [
  rpg.FILES.players,
  rpg.FILES.cooldowns,
  rpg.FILES.bets,
  rpg.FILES.bankRatings,
  rpg.FILES.avatars,
  profileService.STATE_PATH,
  path.join(PROJECT_ROOT, 'database/economy_transactions.json'),
  path.join(PROJECT_ROOT, 'database/economy_audit.json'),
  rpgManager.CONFIG_PATH
];
const backups = new Map();
for (const file of files) backups.set(file, fs.existsSync(file) ? fs.readFileSync(file) : null);

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function player(jid) { return readJson(rpg.FILES.players).find((item) => item.id === jid); }

const messages = [];
const groupFlags = {};
const sock = {
  async sendMessage(from, content) {
    messages.push({ from, content });
    return { key: { id: String(messages.length) } };
  },
  async sendPresenceUpdate() {}
};

function makeContext(command, args = [], sender = '11111111111@s.whatsapp.net', extras = {}) {
  const text = `${extras.prefix || '!'}${command}${args.length ? ` ${args.join(' ')}` : ''}`;
  return {
    sock,
    from: extras.from || '120363000000000000@g.us',
    info: extras.info || { key: { id: 'abc', remoteJid: extras.from || '120363000000000000@g.us', participant: sender }, message: {} },
    sender,
    command,
    args,
    isGroup: extras.isGroup !== undefined ? extras.isGroup : true,
    prefix: extras.prefix || '!',
    botName: 'TED BOT',
    body: text,
    reply: async (textReply, mentions = []) => messages.push({ from: extras.from || '120363000000000000@g.us', content: { text: textReply, mentions } }),
    isRpgEnabled: (group) => groupFlags[group] === true,
    setRpgEnabled: (group, enabled) => { groupFlags[group] = enabled; },
    getVerification: async () => ({ isSenderAdmin: true, isSenderOwner: false, isSenderDonoBot: false, isBotAdmin: true }),
    downloadImage: async () => Buffer.from('image')
  };
}

async function run(command, args = [], sender, extras) {
  const handled = await rpg.handleCommand(makeContext(command, args, sender, extras));
  assert.strictEqual(handled, true, `${command} deveria ser tratado pelo núcleo RPG`);
}

async function test() {
  try {
    writeJson(rpg.FILES.players, []);
    writeJson(rpg.FILES.cooldowns, {});
    writeJson(rpg.FILES.bets, { total: 0, nivel: 1 });
    writeJson(rpg.FILES.bankRatings, {});
    writeJson(rpg.FILES.avatars, []);
    fs.rmSync(profileService.STATE_PATH, { force: true });
    fs.rmSync(path.join(PROJECT_ROOT, 'database/economy_transactions.json'), { force: true });
    fs.rmSync(path.join(PROJECT_ROOT, 'database/economy_audit.json'), { force: true });
    writeJson(rpgManager.CONFIG_PATH, {});

    const senderA = '11111111111@s.whatsapp.net';
    const senderB = '22222222222@s.whatsapp.net';

    assert.strictEqual(rpg.isRpgCommand('registrorpg'), true);
    assert.strictEqual(rpg.isRpgCommand('rankbancos'), true);
    assert.strictEqual(rpg.isRpgCommand('comandoinexistente'), false);
    assert.strictEqual(data.HOUSES.length, 15);
    assert.strictEqual(data.LUXURY_CARS.length, 15);
    assert.strictEqual(data.BANKS.length, 5);

    await run('modorpg', ['1'], senderA);
    assert.strictEqual(groupFlags['120363000000000000@g.us'], true);
    await run('menurpg', [], senderA);
    assert(!messages.some((message) => message.content.audio), 'menu RPG não envia mais áudio');
    // Imagem embutida quando disponível; sem internet o menu sai só em texto (plano B).
    const menuMessage = messages.find((message) => (message.content.caption || message.content.text || '').includes('MENU RPG'));
    assert(menuMessage, 'menu RPG deveria ser enviado (com imagem ou só texto)');
    const menuCaption = menuMessage.content.caption || menuMessage.content.text;
    assert(menuCaption.includes('!rankingrpg') && menuCaption.includes('!rankingpatrimonial'), 'menu deveria listar o ranking RPG e o patrimonial separadamente');

    await run('registrorpg', ['Alice'], senderA);
    await run('registrorpg', ['Bruno'], senderB);
    assert.strictEqual(player(senderA).dinheiro, 100);
    assert.match(player(senderA).pix, /^\d{11}@pix$/);

    let rankingPlayers = readJson(rpg.FILES.players);
    rankingPlayers.find((item) => item.id === senderA).xp = 450;
    rankingPlayers.find((item) => item.id === senderB).xp = 120;
    writeJson(rpg.FILES.players, rankingPlayers);
    assert.strictEqual(rpg.isRpgCommand('rankingrpg'), true, 'rankingrpg deve ser um comando exclusivo do RPG');
    const rankingStart = messages.length;
    await run('rankingrpg', [], senderA);
    const rankingReply = messages.slice(rankingStart).find((message) => message.content.text)?.content.text;
    assert(rankingReply?.includes('1º Alice') && rankingReply.indexOf('1º Alice') < rankingReply.indexOf('2º Bruno'), 'ranking RPG deveria ordenar por nível/XP');

    await run('comprarescova', [], senderA);
    assert.strictEqual(player(senderA).escova, true);
    assert.strictEqual(player(senderA).dinheiro, 50);
    await run('escovar', [], senderA);

    await run('abrirbanco', [], senderA);
    await run('depositarrpg', ['25'], senderA);
    assert.strictEqual(player(senderA).carteiraBanco, 125);
    assert.strictEqual(player(senderA).dinheiro, 25);
    await run('sacarrpg', ['25'], senderA);
    assert.strictEqual(player(senderA).carteiraBanco, 100);
    assert.strictEqual(player(senderA).dinheiro, 50);

    await run('meupix', [], senderA);
    assert(messages.some((message) => message.content.interactiveButtons?.[0]?.name === 'cta_copy'), 'meupix deveria enviar botão de cópia');

    let players = readJson(rpg.FILES.players);
    players.find((item) => item.id === senderA).dinheiro = 30000000;
    players.find((item) => item.id === senderB).dinheiro = 100000;
    writeJson(rpg.FILES.players, players);

    await run('fazerpix', [`${player(senderB).pix}/500`], senderA);
    assert.strictEqual(player(senderB).dinheiro, 100500);

    await run('bancorpg', ['nubank'], senderA);
    await run('bancorpg', ['bradesco'], senderB);
    const beforeTransferB = player(senderB).dinheiro;
    await run('transferirrpg', ['Bruno/1000'], senderA);
    assert.strictEqual(player(senderB).dinheiro, beforeTransferB + 950, 'transferência entre bancos distintos deve cobrar 5%');

    await run('comprarrpgcasa', ['1'], senderA);
    await run('comprarrpgdeluxo', ['1'], senderA);
    assert.deepStrictEqual(player(senderA).casas, ['Apartamento Simples']);
    assert.deepStrictEqual(player(senderA).carros, ['Ferrari SF90 Stradale']);
    await run('minhascasasrpg', [], senderA);
    await run('garagemrpg', [], senderA);
    await run('meuscarros', [], senderA);
    // IPVA: vence a cada 7 dias (2% do valor dos carros); carro novo começa em dia.
    const moneyBeforeTax = player(senderA).dinheiro;
    await run('pagarpva', [], senderA);
    assert.strictEqual(player(senderA).dinheiro, moneyBeforeTax, 'IPVA em dia não deve cobrar');
    const rowsIpva = readJson(rpg.FILES.players);
    rowsIpva.find((row) => row.id === senderA).ipvaVenceEm = Date.now() - 1000;
    fs.writeFileSync(rpg.FILES.players, JSON.stringify(rowsIpva, null, 2));
    await run('pagarpva', [], senderA);
    assert.strictEqual(player(senderA).dinheiro, moneyBeforeTax - 12000, 'IPVA atrasado deve ser 2% do valor do veículo + 20% de multa');

    await run('escolhervida', ['trabalhador'], senderA);
    assert.strictEqual(player(senderA).modoVida, 'trabalhador');
    await run('modosvida', [], senderA);

    players = readJson(rpg.FILES.players);
    players.find((item) => item.id === senderA).ultimoModoVida = Date.now();
    writeJson(rpg.FILES.avatars, [{ id: senderA, avatar: 'https://example.test/avatar.jpg' }]);
    await run('statusrpg', [], senderA);
    assert(messages.some((message) => message.content.image?.url === 'https://example.test/avatar.jpg'), 'status deveria enviar o avatar gravado');
    await run('status', [], senderA);
    await run('saldorpg', [], senderA);
    await run('ajudarpg', [], senderA);
    await run('depositar', ['help'], senderA);
    await run('historicoxp', [], senderA);
    assert(messages.some((message) => message.content.text?.includes('DEPÓSITO RPG')), 'depósito semântico deveria oferecer ajuda contextual');
    // .escovar agora dá XP (1x por dia), então o histórico mostra a escovação.
    assert(messages.some((message) => message.content.text?.includes('Escovou os dentes')), 'histórico de XP deveria mostrar o XP da escovação');

    const originalRandom = Math.random;
    Math.random = () => 0;
    await run('apostarrpg', ['500'], senderA);
    Math.random = originalRandom;
    assert.strictEqual(readJson(rpg.FILES.bets).total, 0, 'vitória deve zerar a casa de apostas');

    players = readJson(rpg.FILES.players);
    players.find((item) => item.id === senderA).dinheiro = 6000;
    players.find((item) => item.id === senderA).preso = true;
    players.find((item) => item.id === senderA).tempoPrisao = 2;
    writeJson(rpg.FILES.players, players);
    await run('pagarfianca', [], senderA);
    assert.strictEqual(player(senderA).preso, false);
    assert.strictEqual(player(senderA).dinheiro, 1000);

    await run('rankbancos', [], senderA);
    assert(messages.some((message) => message.content.text?.includes('Ranking dos Bancos RPG')), 'ranking bancário deveria ser exibido');

    await run('sairrpg', ['confirmar'], senderB);
    assert.strictEqual(player(senderB), undefined, 'sairrpg confirmar deve apagar o cadastro do jogador');

    console.log('TESTE RPG: PASSOU');
  } finally {
    for (const [file, backup] of backups) {
      if (backup === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, backup);
    }
  }
}

test().catch((error) => {
  console.error('TESTE RPG: FALHOU');
  console.error(error.stack || error);
  process.exitCode = 1;
});
