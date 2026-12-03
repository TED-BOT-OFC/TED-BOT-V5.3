const chalk = require("chalk");
const path = require("path");
const fs = require("fs");

// =====================================================================
// 🖥️ LOGS DO CONSOLE — mesmo visual de caixas de sempre, com mais precisão:
//   • data + hora de Brasília em todos os eventos;
//   • número formatado (+55 (11) 98888-7777) em vez do ID cru;
//   • comando com prefixo e argumentos;
//   • erro com a mensagem inteira (quebrada em linhas, nunca cortada);
//   • "Membro Saiu" e "Backup" com caixa própria (antes caíam em "Debug");
//   • texto cortado sem quebrar emoji.
// O formato é sempre o mesmo, em qualquer tela (Termux ou hospedagem).
//
// settings/config.json → "logConsole":
//   "completo"   (padrão) mostra mensagens, comandos e eventos
//   "silencioso" esconde as mensagens comuns (mostra comandos, erros e eventos)
//   "detalhado"  igual ao completo + avisos de debug
// =====================================================================

const CONFIG_PATH = path.join(__dirname, "..", "..", "settings", "config.json");
const LINE = "══════════════════════════════════════════════════";
const CONTENT_MAX = 80;

const TYPE_ICONS = { Texto: "💬", Imagem: "📷", "Vídeo": "🎥", "Áudio": "🎧", Figurinha: "🧩", Documento: "📄" };

function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); } catch (_) { return {}; }
}

// Corta por caractere inteiro (não quebra emoji) e deixa em uma linha só.
function clip(value, max) {
  const chars = Array.from(String(value ?? "").replace(/\s+/g, " ").trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}

// Quebra texto longo em várias linhas (para erros aparecerem inteiros).
function wrap(value, max) {
  const words = String(value ?? "").replace(/\s+/g, " ").trim().split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    if (current && Array.from(current).length + Array.from(word).length + 1 > max) { lines.push(current); current = ""; }
    current = current ? `${current} ${word}` : word;
    while (Array.from(current).length > max) {
      lines.push(Array.from(current).slice(0, max).join(""));
      current = Array.from(current).slice(max).join("");
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 8);
}

// 5511988887777 → +55 (11) 98888-7777 · IDs que não são número (ex.: @lid) ficam como estão.
function formatPhone(value) {
  const raw = String(value || "").split("@")[0].split(":")[0];
  const digits = raw.replace(/\D/g, "");
  if (!digits || digits !== raw) return raw || null;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    return `+55 (${ddd}) ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
  }
  return `+${digits}`;
}

function stamp() {
  return new Date().toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  }).replace(",", "");
}

/**
 * 🎨 Classe de formatação visual (mesmo estilo de antes)
 */
class Formatter {
  constructor() {
    this.colors = {
      primary: chalk.hex("#00BFFF"),    // Azul Neon
      success: chalk.hex("#32CD32"),    // Verde Vibrante
      warning: chalk.hex("#FFD700"),    // Dourado
      error: chalk.hex("#FF4500"),      // Laranja avermelhado
      info: chalk.hex("#9370DB"),       // Roxo suave
      system: chalk.hex("#40E0D0"),     // Turquesa
      api: chalk.hex("#FF69B4"),        // Rosa vibrante
      debug: chalk.hex("#A9A9A9"),      // Cinza
      leave: chalk.hex("#FF7F7F")       // Vermelho claro (saída de membro)
    };
  }

  divider(color = this.colors.primary) {
    return color(`╔${LINE}╗`);
  }

  footer(color = this.colors.primary) {
    return color(`╚${LINE}╝`);
  }

  header(icon, title, color) {
    return `${this.divider(color)}\n${color.bold(` ${icon} ${title}`)}  ${chalk.gray(stamp())}`;
  }

  detail(label, value, color) {
    const labelStyled = chalk.white.bold(`› ${label}:`);
    const empty = value === undefined || value === null || value === "";
    const valueStyled = empty ? chalk.gray("N/A") : chalk.white(value);
    return `${color(labelStyled)} ${valueStyled}`;
  }

  // Várias linhas com o mesmo rótulo (a primeira com rótulo, as outras alinhadas).
  details(label, lines, color) {
    return lines.map((line, index) => (index === 0
      ? this.detail(label, line, color)
      : `${" ".repeat(label.length + 4)}${chalk.white(line)}`));
  }
}

/**
 * 🚀 Logger
 */
class Logger {
  constructor() {
    this.formatter = new Formatter();
    this.botStartTime = Date.now();
    this.counters = { mensagens: 0, comandos: 0, erros: 0 };
    this.settings = { mode: "completo", prefix: "." };
    this.settingsReadAt = 0;
  }

  // Relê o modo e o prefixo do config.json no máximo a cada 30s (muda sem reiniciar).
  readSettings() {
    if (Date.now() - this.settingsReadAt > 30000) {
      const config = readConfig();
      const envMode = String(process.env.LOG_MODE || "").toLowerCase();
      const mode = envMode || String(config.logConsole || "completo").toLowerCase();
      this.settings = { mode: mode === "compacto" ? "completo" : mode, prefix: config.prefix || "." };
      this.settingsReadAt = Date.now();
    }
    return this.settings;
  }

  getUptime() {
    const uptimeMs = Date.now() - this.botStartTime;
    const days = Math.floor(uptimeMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((uptimeMs / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((uptimeMs / (1000 * 60)) % 60);
    return `${days}d ${hours}h ${minutes}m`;
  }

  log(type, details = {}) {
    const { mode, prefix } = this.readSettings();
    const { colors } = this.formatter;
    const f = this.formatter;
    const output = [];
    const phone = formatPhone(details.phoneNumber || details.privateId || details.userId);

    const beautify = (icon, title, color, lines = []) => {
      output.push(f.header(icon, title, color));
      for (const line of lines.flat()) if (line) output.push(line);
      output.push(f.footer(color));
    };

    switch (type) {
      case "MESSAGE_RECEIVED": {
        this.counters.mensagens += 1;
        if (mode === "silencioso") return;
        const icon = TYPE_ICONS[details.messageType] || "💬";
        const content = details.messageContent
          ? clip(details.messageContent, CONTENT_MAX)
          : chalk.gray(`[${String(details.messageType || "mensagem").toLowerCase()} sem legenda]`);
        beautify("💬", "Mensagem Recebida", colors.primary, [
          f.detail("De", clip(details.sender || "Sem nome", 40), colors.primary),
          f.detail("Número", phone, colors.primary),
          f.detail("Chat", details.isGroup ? `👥 ${clip(details.groupName || "Grupo", 40)}` : "👤 Privado", colors.primary),
          f.detail("Tipo", `${icon} ${details.messageType || "Texto"}`, colors.primary),
          f.detail("Conteúdo", content, colors.primary)
        ]);
        break;
      }

      case "COMMAND_EXECUTED": {
        this.counters.comandos += 1;
        const args = Array.isArray(details.args) ? details.args.join(" ") : String(details.args || "");
        beautify("⚡", `Comando Executado: ${prefix}${details.command}`, colors.success, [
          args ? f.detail("Argumentos", clip(args, 60), colors.success) : "",
          f.detail("Chat", details.isGroup ? `👥 ${clip(details.groupName || "Grupo", 40)}` : "👤 Privado", colors.success),
          f.detail("Usuário", clip(details.sender || "Sem nome", 40), colors.success),
          f.detail("Número", phone, colors.success)
        ]);
        break;
      }

      case "ERROR_OCCURRED":
        this.counters.erros += 1;
        beautify("🚨", `Erro: ${details.errorType || "desconhecido"}`, colors.error, [
          f.details("Mensagem", wrap(details.errorMessage || "Sem detalhes", 44), colors.error),
          details.command ? f.detail("Comando", `${prefix}${details.command}`, colors.error) : "",
          phone ? f.detail("Origem", phone, colors.error) : ""
        ]);
        break;

      case "ANTILINK_TRIGGERED":
        beautify("🚫", "Anti-Link Ativado", colors.warning, [
          f.detail("Grupo", clip(details.groupName || "Grupo", 40), colors.warning),
          f.detail("Usuário", String(details.sender || "").includes("@") ? formatPhone(details.sender) : clip(details.sender || "Sem nome", 40), colors.warning),
          f.detail("Número", phone, colors.warning),
          f.detail("Ação", details.action, colors.warning)
        ]);
        break;

      case "USER_JOINED":
        beautify("👋", "Novo Membro no Grupo", colors.info, [
          f.detail("Grupo", clip(details.groupName || "Grupo", 40), colors.info),
          f.detail("Número", phone, colors.info)
        ]);
        break;

      case "USER_LEFT":
        beautify("🚪", "Membro Saiu do Grupo", colors.leave, [
          f.detail("Grupo", clip(details.groupName || "Grupo", 40), colors.leave),
          f.detail("Número", phone, colors.leave)
        ]);
        break;

      case "BACKUP_CREATED":
        beautify("💾", "Backup Criado", colors.system, [
          f.detail("Arquivo", details.path ? path.basename(String(details.path)) : "", colors.system),
          f.detail("Pedido por", clip(details.creator || "Dono", 40), colors.system),
          details.groupName ? f.detail("Grupo", clip(details.groupName, 40), colors.system) : ""
        ]);
        break;

      case "CONFIG_CHANGED":
        beautify("⚙️", "Configuração Alterada", colors.system, [
          f.detail("Config", details.setting, colors.system),
          f.detail("Valor", details.value ? "ATIVADO" : "DESATIVADO", colors.system),
          f.detail("Alterado por", details.changer, colors.system)
        ]);
        break;

      case "API_CALL":
        beautify("🌐", `Chamada de API: ${details.apiName}`, colors.api, [
          f.detail("Status", details.status, colors.api)
        ]);
        break;

      case "BOT_STATUS":
        beautify("🤖", `Status do Bot: ${details.status}`, colors.primary, [
          details.message ? f.detail("Info", details.message, colors.primary) : "",
          f.detail("Uptime", this.getUptime(), colors.primary),
          f.detail("Mensagens", String(this.counters.mensagens), colors.primary),
          f.detail("Comandos", String(this.counters.comandos), colors.primary),
          f.detail("Erros", String(this.counters.erros), colors.primary)
        ]);
        break;

      case "DEBUG_INFO":
        // Avisos ignorados (ex.: "não marcou como lida"): só no modo detalhado.
        if (mode !== "detalhado") return;
        beautify("🐞", "Debug", colors.debug, [
          f.detail("Info", details.message, colors.debug),
          details.data ? f.detail("Dados", clip(JSON.stringify(details.data), 120), colors.debug) : ""
        ]);
        break;

      default:
        if (mode === "silencioso") return;
        beautify("🐞", `Debug: ${type}`, colors.debug, [
          f.detail("Dados", clip(JSON.stringify(details), 120), colors.debug)
        ]);
        break;
    }

    console.log(output.join("\n"));
  }
}

module.exports = new Logger();
