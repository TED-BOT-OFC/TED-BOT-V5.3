'use strict';

// =====================================================================
// 🛡️ ANTI-SPAM DO RPG
//
// O WhatsApp pode banir números que mandam muitas mensagens em pouco tempo.
// Este módulo protege o bot de duas formas:
//
// 1. LIMITE DE USO: cada pessoa pode usar no máximo LIMITE_PESSOA comandos de
//    RPG a cada JANELA_MS, e cada grupo no máximo LIMITE_GRUPO. Passou disso,
//    o bot avisa UMA vez e depois ignora em silêncio até a janela passar.
//
// 2. FILA DE ENVIO: as respostas do RPG saem em fila, com um intervalo mínimo
//    entre uma mensagem e outra no mesmo chat (e no bot inteiro). Assim, mesmo
//    com 10 pessoas usando ao mesmo tempo, o bot não dispara uma rajada.
// =====================================================================

const LIMITE_PESSOA = 5;          // comandos por pessoa...
const LIMITE_GRUPO = 15;          // comandos por grupo...
const JANELA_MS = 20 * 1000;      // ...a cada 20 segundos

const INTERVALO_CHAT_MS = 700;    // tempo mínimo entre duas mensagens no mesmo chat
const INTERVALO_GLOBAL_MS = 250;  // tempo mínimo entre duas mensagens do RPG no bot todo
const MAX_FILA_CHAT = 20;         // mensagens esperando por chat (acima disso, descarta)

const usosPessoa = new Map();     // sender -> [timestamps]
const usosGrupo = new Map();      // from -> [timestamps]
const avisado = new Map();        // chave -> timestamp até quando já foi avisado

function recentes(mapa, chave, agora) {
  const lista = (mapa.get(chave) || []).filter((t) => agora - t < JANELA_MS);
  mapa.set(chave, lista);
  return lista;
}

function limpar(agora) {
  for (const mapa of [usosPessoa, usosGrupo]) {
    if (mapa.size < 1000) continue;
    for (const [chave, lista] of mapa) if (!lista.some((t) => agora - t < JANELA_MS)) mapa.delete(chave);
  }
  if (avisado.size > 1000) for (const [chave, ate] of avisado) if (ate < agora) avisado.delete(chave);
}

/**
 * Registra um uso de comando de RPG.
 * Retorna { ok: true } ou { ok: false, avisar: boolean, espera: segundos }.
 */
function verificar(sender, from) {
  const agora = Date.now();
  limpar(agora);
  const pessoa = recentes(usosPessoa, sender, agora);
  const grupo = recentes(usosGrupo, from, agora);

  let lista = null;
  let chaveAviso = null;
  if (pessoa.length >= LIMITE_PESSOA) { lista = pessoa; chaveAviso = `p:${sender}`; }
  else if (grupo.length >= LIMITE_GRUPO) { lista = grupo; chaveAviso = `g:${from}`; }

  if (lista) {
    const espera = Math.max(1, Math.ceil((lista[0] + JANELA_MS - agora) / 1000));
    const jaAvisado = (avisado.get(chaveAviso) || 0) > agora;
    if (!jaAvisado) avisado.set(chaveAviso, agora + espera * 1000);
    return { ok: false, avisar: !jaAvisado, espera, motivo: chaveAviso.startsWith('g:') ? 'grupo' : 'pessoa' };
  }

  pessoa.push(agora);
  grupo.push(agora);
  return { ok: true };
}

// ---------------- Fila de envio ----------------
const filas = new Map();          // jid -> { corrente: Promise, tamanho: number, ultimo: number }
let ultimoGlobal = 0;
const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Envia uma mensagem respeitando os intervalos. Reações saem na hora
 * (são leves e não aparecem como mensagem nova no chat).
 */
function enviar(sock, jid, conteudo, opcoes) {
  if (conteudo && conteudo.react) return sock.sendMessage(jid, conteudo, opcoes);

  let fila = filas.get(jid);
  if (!fila) { fila = { corrente: Promise.resolve(), tamanho: 0, ultimo: 0 }; filas.set(jid, fila); }
  if (fila.tamanho >= MAX_FILA_CHAT) {
    console.warn(`[RPG ANTI-SPAM] fila cheia em ${jid}; mensagem descartada.`);
    return Promise.resolve(null);
  }

  fila.tamanho += 1;
  const tarefa = fila.corrente.then(async () => {
    const agora = Date.now();
    const espera = Math.max(fila.ultimo + INTERVALO_CHAT_MS - agora, ultimoGlobal + INTERVALO_GLOBAL_MS - agora, 0);
    // Reserva o horário antes de esperar, para outras filas respeitarem o intervalo global.
    ultimoGlobal = Math.max(ultimoGlobal, agora + espera);
    if (espera > 0) await dormir(espera);
    try {
      return await sock.sendMessage(jid, conteudo, opcoes);
    } finally {
      fila.ultimo = Date.now();
      ultimoGlobal = Math.max(ultimoGlobal, fila.ultimo);
    }
  });
  fila.corrente = tarefa.catch(() => {}).finally(() => {
    fila.tamanho -= 1;
    // Limpa filas paradas há mais de 1 minuto (mantém o "ultimo" das recentes).
    if (filas.size > 500) {
      const limite = Date.now() - 60 * 1000;
      for (const [chave, f] of filas) if (f.tamanho <= 0 && f.ultimo < limite) filas.delete(chave);
    }
  });
  return tarefa;
}

module.exports = { verificar, enviar, LIMITE_PESSOA, LIMITE_GRUPO, JANELA_MS };
