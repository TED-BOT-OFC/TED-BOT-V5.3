'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.DISABLE_ECONOMY_WORKER = '1';
const activityManager = require('../sistema/activityManager');
const economy = require('../../arquivos/rpg/economySystem');
const activityPath = path.join(__dirname, '../activity.json');
const previousActivity = fs.existsSync(activityPath) ? fs.readFileSync(activityPath) : null;
const groupId = 'test-message-ranking@g.us';

async function run() {
  try {
    const activity = previousActivity ? JSON.parse(previousActivity.toString('utf8')) : {};
    activity[groupId] = {};
    for (let i = 1; i <= 11; i += 1) {
      activity[groupId][`user${i}@s.whatsapp.net`] = {
        userId: `user${i}@s.whatsapp.net`,
        userName: `User ${i}`,
        messages: 12 - i,
        commands: i === 11 ? 1000 : 0,
        stickers: i === 11 ? 1000 : 0
      };
    }
    fs.writeFileSync(activityPath, JSON.stringify(activity, null, 2));

    const messageRanking = await activityManager.getMessageRanking(groupId);
    assert.strictEqual(messageRanking.length, 10, 'o Top 10 deve retornar no máximo 10 usuários');
    assert.strictEqual(messageRanking[0].userId, 'user1@s.whatsapp.net', 'a ordenação deve priorizar o maior número de mensagens');
    assert.strictEqual(messageRanking[0].messages, 11, 'a contagem usada deve ser a de mensagens');
    assert(!messageRanking.some((user) => user.userId === 'user11@s.whatsapp.net'), 'comandos e figurinhas não podem elevar alguém no ranking de mensagens');

    const activityRanking = await activityManager.getRanking(groupId);
    assert.strictEqual(activityRanking[0].userId, 'user11@s.whatsapp.net', 'o ranking de atividade deve continuar somando mensagens, comandos e figurinhas');
    assert.strictEqual(economy.isEconomyCommand('ranking'), false, 'o comando `.ranking` não deve ser interceptado pelo RPG/economia');
    assert.strictEqual(economy.isEconomyCommand('rankingpatrimonial'), true, 'o ranking patrimonial do RPG deve ter comando próprio');

    console.log('TESTE RANKING DE MENSAGENS: PASSOU');
  } finally {
    if (previousActivity === null) fs.rmSync(activityPath, { force: true });
    else fs.writeFileSync(activityPath, previousActivity);
  }
}

run().catch((error) => {
  console.error('TESTE RANKING DE MENSAGENS: FALHOU');
  console.error(error.stack || error);
  process.exitCode = 1;
});
