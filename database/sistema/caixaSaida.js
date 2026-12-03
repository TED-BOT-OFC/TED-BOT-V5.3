// =====================================================================
// 📤 CAIXA DE SAÍDA
// =====================================================================
// Permite mandar mensagens pelo bot que já está rodando, sem abrir uma
// segunda conexão (duas conexões com a mesma sessão derrubam uma à outra).
//
// Como usar: crie um arquivo .json em database/caixa-saida/ com:
//   { "para": "120363...@g.us", "texto": "oi" }
// O bot envia em até 3 segundos e apaga o arquivo. Se der erro, o arquivo
// é renomeado para .erro com o motivo dentro.
// =====================================================================
const fs = require('fs');
const path = require('path');

const PASTA = path.resolve(__dirname, '..', 'caixa-saida');
const INTERVALO_MS = 3000;

let iniciado = false;
let ocupado = false;

async function processar() {
  if (ocupado) return;
  const sock = global.__tedSock;
  if (!sock) return;
  ocupado = true;
  try {
    const arquivos = fs.readdirSync(PASTA).filter((nome) => nome.endsWith('.json')).sort();
    for (const nome of arquivos) {
      const caminho = path.join(PASTA, nome);
      try {
        const pedido = JSON.parse(fs.readFileSync(caminho, 'utf8'));
        if (!pedido.para || !pedido.texto) throw new Error('campos "para" e "texto" são obrigatórios');
        await sock.sendMessage(pedido.para, { text: String(pedido.texto) });
        fs.unlinkSync(caminho);
        console.log(`📤 Caixa de saída: mensagem enviada para ${pedido.para}`);
      } catch (erro) {
        console.error(`📤 Caixa de saída: falha em ${nome}:`, erro.message);
        try { fs.writeFileSync(`${caminho}.erro`, String(erro.stack || erro.message)); fs.unlinkSync(caminho); } catch (_) { }
      }
    }
  } catch (_) {
    // pasta inexistente ou ilegível: ignora até a próxima rodada
  } finally {
    ocupado = false;
  }
}

// ---------------------------------------------------------------------
// 📝 REGISTROS (para manutenção sem precisar ver a tela do Termux)
//   • database/logs/erros.log  → todo console.error/console.warn (sempre)
//   • database/logs/teste.log  → todo console.log + respostas do bot,
//     só enquanto existir o arquivo database/caixa-saida/.registrar
// ---------------------------------------------------------------------
const PASTA_LOGS = path.resolve(__dirname, '..', 'logs');
const ARQ_ERROS = path.join(PASTA_LOGS, 'erros.log');
const ARQ_TESTE = path.join(PASTA_LOGS, 'teste.log');
const FLAG_REGISTRAR = path.join(PASTA, '.registrar');
const LIMITE_LOG = 2 * 1024 * 1024; // 2 MB por arquivo

const semCor = (texto) => String(texto).replace(/\x1b\[[0-9;]*m/g, '');

function gravar(arquivo, linha) {
  try {
    try { if (fs.statSync(arquivo).size > LIMITE_LOG) fs.renameSync(arquivo, `${arquivo}.antigo`); } catch (_) { }
    fs.appendFileSync(arquivo, `${new Date().toISOString()} ${semCor(linha)}\n`);
  } catch (_) { }
}

const registrando = () => fs.existsSync(FLAG_REGISTRAR);

function formatar(args) {
  return args.map((a) => (a instanceof Error ? a.stack : typeof a === 'object' ? (() => { try { return JSON.stringify(a); } catch { return String(a); } })() : String(a))).join(' ');
}

function capturarConsole() {
  const original = { log: console.log, warn: console.warn, error: console.error };
  console.error = (...args) => { original.error(...args); gravar(ARQ_ERROS, `[ERRO] ${formatar(args)}`); if (registrando()) gravar(ARQ_TESTE, `[ERRO] ${formatar(args)}`); };
  console.warn = (...args) => { original.warn(...args); gravar(ARQ_ERROS, `[AVISO] ${formatar(args)}`); if (registrando()) gravar(ARQ_TESTE, `[AVISO] ${formatar(args)}`); };
  console.log = (...args) => { original.log(...args); if (registrando()) gravar(ARQ_TESTE, `[LOG] ${formatar(args)}`); };
}

// Chamado pelo index.js para cada mensagem enviada pelo próprio bot que não é comando
function registrarResposta(Info) {
  if (!registrando()) return;
  try {
    const msg = Info.message || {};
    const tipo = Object.keys(msg).filter((k) => k !== 'messageContextInfo')[0] || '?';
    const texto = msg.conversation || msg.extendedTextMessage?.text || msg[tipo]?.caption ||
      msg[tipo]?.text || msg.interactiveMessage?.body?.text || msg.viewOnceMessage?.message?.interactiveMessage?.body?.text || '';
    gravar(ARQ_TESTE, `[RESPOSTA] chat=${Info.key.remoteJid} tipo=${tipo} texto=${JSON.stringify(String(texto).slice(0, 200))}`);
  } catch (_) { }
}

function iniciar() {
  if (iniciado) return;
  iniciado = true;
  try { fs.mkdirSync(PASTA, { recursive: true }); } catch (_) { }
  try { fs.mkdirSync(PASTA_LOGS, { recursive: true }); } catch (_) { }
  capturarConsole();
  setInterval(processar, INTERVALO_MS).unref();
  console.log('📤 Caixa de saída ativada (database/caixa-saida)');
}

module.exports = { iniciar, registrarResposta, PASTA };
