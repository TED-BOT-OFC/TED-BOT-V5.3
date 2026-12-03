// Bots online: manda um sinal leve para a hospedagem a cada ~5 minutos.
// Envia só CONTAGENS (pessoas e grupos que mandaram mensagem no período) — nenhum número é enviado.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const BASE_URL = "https://api.tedhost.com.br";
const INTERVALO_MS = 5 * 60 * 1000;
const ID_FILE = path.join(__dirname, "..", "database", "botId.json");

let timer = null;
let pessoas = new Set();
let grupos = new Set();
const inicio = Date.now();

function botId() {
  try {
    const salvo = JSON.parse(fs.readFileSync(ID_FILE, "utf8")).botId;
    if (/^[A-Za-z0-9_-]{8,64}$/.test(salvo)) return salvo;
  } catch {}
  const novo = "bot-" + crypto.randomBytes(12).toString("hex");
  try { fs.writeFileSync(ID_FILE, JSON.stringify({ botId: novo }, null, 2)); } catch {}
  return novo;
}

// Chamado a cada mensagem recebida: guarda só um hash, para contar pessoas únicas.
function registrarMensagem(msg) {
  try {
    if (!msg?.key || msg.key.fromMe) return;
    const chat = msg.key.remoteJid || "";
    if (chat === "status@broadcast") return;
    const autor = msg.key.participant || chat;
    pessoas.add(crypto.createHash("sha1").update(autor).digest("hex").slice(0, 12));
    if (chat.endsWith("@g.us")) grupos.add(crypto.createHash("sha1").update(chat).digest("hex").slice(0, 12));
  } catch {}
}

function lerConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "settings", "config.json"), "utf8")); } catch { return {}; }
}

async function postar(key, corpo) {
  try {
    await fetch(`${BASE_URL}/api/bots/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    // Sem internet ou site fora: tenta de novo no próximo ciclo, sem incomodar o terminal.
  }
}

// Quando o WhatsApp cai, avisa na hora (no máx. 1 vez por minuto) para o painel mostrar "desconectado".
let ultimoAviso = 0;
let conectado = false;
function avisarDesconexao() {
  if (!conectado || Date.now() - ultimoAviso < 60000) return;
  conectado = false;
  ultimoAviso = Date.now();
  const key = lerConfig().API_KEY_TED2;
  if (key) postar(key, { botId: botId(), status: "offline" });
}

async function enviar() {
  if (!conectado) return; // WhatsApp caído: não finge que está online.
  const config = lerConfig();
  const key = config.API_KEY_TED2;
  const corpo = {
    botId: botId(),
    name: config.NomeDoBot || "TED-BOT",
    version: (() => { try { return require("../package.json").version; } catch { return null; } })(),
    platform: process.platform,
    activeUsers: pessoas.size,
    groups: grupos.size,
    uptimeSec: Math.round((Date.now() - inicio) / 1000),
  };
  pessoas = new Set();
  grupos = new Set();
  if (!key) return;
  await postar(key, corpo);
}

// Inicia uma única vez (reconexões não criam outro timer).
function iniciarHeartbeat() {
  // Reconectou depois de uma queda: manda sinal logo, para voltar a "conectado" rápido.
  if (timer) { if (!conectado) { conectado = true; setTimeout(enviar, 15000); } return; }
  conectado = true;
  const jitter = Math.floor(Math.random() * 30000);
  setTimeout(enviar, 20000 + jitter);
  timer = setInterval(enviar, INTERVALO_MS);
  if (timer.unref) timer.unref();
}

module.exports = { iniciarHeartbeat, registrarMensagem, avisarDesconexao };
