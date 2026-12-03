// Primeira configuração do bot (só roda quando o número do dono ainda não foi definido).
// Pergunta no terminal: número do dono, apelido e a API Key do site TED API.
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const CONFIG = path.join(__dirname, "..", "..", "settings", "config.json");

function perguntar(rl, texto) {
  return new Promise((resolve) => rl.question(texto, (resposta) => resolve(String(resposta || "").trim())));
}

async function primeiraConfig() {
  let config;
  try { config = JSON.parse(fs.readFileSync(CONFIG, "utf8")); } catch { return; }
  if (String(config.numerodono || "").replace(/\D/g, "")) return; // já configurado
  if (!process.stdin.isTTY) return;

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log("\n╭──────────────────────────────────────────────╮");
  console.log("│  ⚙️  PRIMEIRA CONFIGURAÇÃO DO TED-BOT          │");
  console.log("╰──────────────────────────────────────────────╯");
  console.log("Responda uma vez só. Depois dá para mudar em settings/config.json.\n");

  let numero = "";
  while (numero.length < 10) {
    numero = (await perguntar(rl, "👑 Seu número de DONO com DDI (ex: 5511999999999): ")).replace(/\D/g, "");
    if (numero.length < 10) console.log("   Número inválido. Use DDI + DDD + número, só dígitos.");
  }
  const nick = (await perguntar(rl, "🏷️  Seu apelido de dono (Enter = Dono): ")) || "Dono";
  const nomeBot = (await perguntar(rl, `🤖 Nome do bot (Enter = ${config.NomeDoBot || "TED-BOT"}): `)) || config.NomeDoBot || "TED-BOT";
  const prefixo = (await perguntar(rl, `🔣 Prefixo dos comandos (Enter = ${config.prefix || "."}): `)) || config.prefix || ".";
  console.log("\n🔑 A API Key libera downloads, figurinhas e consultas.");
  console.log("   Crie a sua grátis em https://api.tedhost.com.br (menu KEY).");
  const key = await perguntar(rl, "🔑 Cole sua API Key (Enter = configurar depois): ");
  rl.close();

  config.numerodono = numero;
  config.NickDono = nick.slice(0, 40);
  config.NomeDoBot = nomeBot.slice(0, 40);
  config.prefix = prefixo.slice(0, 3);
  if (key) config.API_KEY_TED2 = key; // chave do site api.tedhost.com.br
  fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2) + "\n");
  console.log("\n✅ Configuração salva! Agora vamos conectar o WhatsApp.\n");
}

module.exports = { primeiraConfig };
