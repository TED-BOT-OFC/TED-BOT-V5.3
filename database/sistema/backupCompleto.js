// =====================================================================
// 💾 BACKUP COMPLETO DO BOT (.zip)
// =====================================================================
// Junta num único .zip todos os DADOS do bot — login do WhatsApp, grupos,
// RPG, economia, banco, configurações, figurinhas e imagens — para guardar
// ou levar para outro TED-BOT. O código e o node_modules NÃO entram, então
// o backup pode ser restaurado em outra cópia do bot sem estragar a versão
// dela.
//
// Como restaurar: extraia o .zip DENTRO da pasta do bot (a que tem o
// index.js), aceitando substituir os arquivos, e ligue o bot.
//
// Pelo Termux:   node database/sistema/backupCompleto.js
// Pelo WhatsApp: .backup  (só o dono do bot; o arquivo vai no privado)
// =====================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const RAIZ = path.resolve(__dirname, '..', '..');
const PASTA_SAIDA = path.join(RAIZ, 'database', 'backups', 'completo');
const MANTER_ULTIMOS = 5;

// Pastas com dados do bot (relativas à raiz)
const PASTAS_DADOS = ['database', 'settings', 'arquivos'];

// Pastas que não são dados (ou que são temporárias / o próprio backup)
const IGNORAR_PASTAS = new Set([
  'node_modules',
  path.join('database', 'backups'),
  path.join('database', 'logs'),
  path.join('database', 'temp'),
  path.join('database', 'tests'),
  path.join('database', 'caixa-saida'),
]);

// Código não entra: o backup é só de dados
const EXTENSOES_CODIGO = new Set(['.js', '.cjs', '.mjs', '.md']);

function listarArquivos() {
  const arquivos = [];
  const visitar = (relativo) => {
    if (IGNORAR_PASTAS.has(relativo)) return;
    const absoluto = path.join(RAIZ, relativo);
    for (const item of fs.readdirSync(absoluto, { withFileTypes: true })) {
      const rel = path.join(relativo, item.name);
      if (item.isDirectory()) visitar(rel);
      else if (item.isFile() && !EXTENSOES_CODIGO.has(path.extname(item.name).toLowerCase())
        && !item.name.endsWith('.part')) arquivos.push(rel);
    }
  };
  for (const pasta of PASTAS_DADOS) {
    if (fs.existsSync(path.join(RAIZ, pasta))) visitar(pasta);
  }
  return arquivos.sort();
}

// ---------------------------------------------------------------------
// Gerador de .zip simples (sem dependências), compatível com qualquer
// descompactador (ZIP "deflate", sem zip64 — aguenta até 4 GB).
// ---------------------------------------------------------------------
function dataDos(data) {
  const hora = (data.getHours() << 11) | (data.getMinutes() << 5) | Math.floor(data.getSeconds() / 2);
  const dia = ((data.getFullYear() - 1980) << 9) | ((data.getMonth() + 1) << 5) | data.getDate();
  return { hora, dia };
}

function criarZip(entradas) {
  const partes = [];
  const central = [];
  let posicao = 0;

  for (const { nome, dados, data } of entradas) {
    const nomeBuf = Buffer.from(nome.split(path.sep).join('/'), 'utf8');
    const comprimido = zlib.deflateRawSync(dados, { level: 9 });
    const usarDeflate = comprimido.length < dados.length;
    const conteudo = usarDeflate ? comprimido : dados;
    const crc = zlib.crc32(dados) >>> 0;
    const { hora, dia } = dataDos(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);              // versão necessária
    local.writeUInt16LE(0x0800, 6);          // nomes em UTF-8
    local.writeUInt16LE(usarDeflate ? 8 : 0, 8);
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(conteudo.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const cabecalho = Buffer.alloc(46);
    cabecalho.writeUInt32LE(0x02014b50, 0);
    cabecalho.writeUInt16LE(20, 4);
    cabecalho.writeUInt16LE(20, 6);
    cabecalho.writeUInt16LE(0x0800, 8);
    cabecalho.writeUInt16LE(usarDeflate ? 8 : 0, 10);
    cabecalho.writeUInt16LE(hora, 12);
    cabecalho.writeUInt16LE(dia, 14);
    cabecalho.writeUInt32LE(crc, 16);
    cabecalho.writeUInt32LE(conteudo.length, 20);
    cabecalho.writeUInt32LE(dados.length, 24);
    cabecalho.writeUInt16LE(nomeBuf.length, 28);
    cabecalho.writeUInt32LE(posicao, 42);    // onde começa o arquivo

    partes.push(local, nomeBuf, conteudo);
    central.push(cabecalho, nomeBuf);
    posicao += local.length + nomeBuf.length + conteudo.length;
  }

  const centralBuf = Buffer.concat(central);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(centralBuf.length, 12);
  fim.writeUInt32LE(posicao, 16);

  return Buffer.concat([...partes, centralBuf, fim]);
}

const LEIA_ME = (data, total) => `BACKUP COMPLETO DO TED-BOT
Criado em: ${data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
Arquivos: ${total}

O QUE TEM AQUI
- database/qr/ted-qr ........ LOGIN do WhatsApp (a sessão do bot)
- database/*.json ........... economia, banco, RPG, jogos, apostas, estatísticas
- database/sistema/*.json ... configurações dos grupos (antilink, boas-vindas, etc.)
- database/data, messages ... dados e mensagens dos grupos
- settings/config.json ...... configuração do bot e CHAVES DAS APIs
- arquivos/ ................. figurinhas, imagens do RPG e configurações dos menus

COMO RESTAURAR EM OUTRO BOT
1. Desligue o bot de destino.
2. Extraia este .zip DENTRO da pasta do bot (a que tem o index.js),
   aceitando substituir os arquivos.
3. Ligue o bot. Ele entra no mesmo WhatsApp, sem QR code.

⚠️ ATENÇÃO
- Este arquivo dá acesso ao WhatsApp do bot e às chaves das APIs.
  Não envie para ninguém em quem você não confia.
- Nunca deixe dois bots ligados com o mesmo login ao mesmo tempo:
  um derruba o outro. Desligue o antigo antes de ligar o novo.
`;

function carimbo(data) {
  const p = (n) => String(n).padStart(2, '0');
  const br = new Date(data.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  return `${br.getFullYear()}${p(br.getMonth() + 1)}${p(br.getDate())}-${p(br.getHours())}${p(br.getMinutes())}${p(br.getSeconds())}`;
}

function criarBackup() {
  const agora = new Date();
  const arquivos = listarArquivos();
  const entradas = [];

  for (const rel of arquivos) {
    try {
      const absoluto = path.join(RAIZ, rel);
      entradas.push({ nome: rel, dados: fs.readFileSync(absoluto), data: fs.statSync(absoluto).mtime });
    } catch (_) {
      // arquivo sumiu/trocou durante a leitura (o bot está rodando): pula
    }
  }
  entradas.push({ nome: 'LEIA-ME-BACKUP.txt', dados: Buffer.from(LEIA_ME(agora, entradas.length), 'utf8'), data: agora });

  const zip = criarZip(entradas);
  fs.mkdirSync(PASTA_SAIDA, { recursive: true });
  const caminho = path.join(PASTA_SAIDA, `TED-BOT-backup-${carimbo(agora)}.zip`);
  fs.writeFileSync(caminho, zip);

  // Guarda só os últimos backups para não lotar o celular
  const antigos = fs.readdirSync(PASTA_SAIDA).filter((n) => /^TED-BOT-backup-.*\.zip$/.test(n)).sort();
  for (const nome of antigos.slice(0, Math.max(0, antigos.length - MANTER_ULTIMOS))) {
    try { fs.unlinkSync(path.join(PASTA_SAIDA, nome)); } catch (_) { }
  }

  const temLogin = entradas.some((e) => e.nome.split(path.sep).join('/').startsWith('database/qr/ted-qr/creds.json'));
  return { caminho, nome: path.basename(caminho), arquivos: entradas.length, bytes: zip.length, temLogin };
}

module.exports = { criarBackup, listarArquivos };

// Pelo Termux: node database/sistema/backupCompleto.js
if (require.main === module) {
  const r = criarBackup();
  console.log(`💾 Backup criado: ${r.caminho}`);
  console.log(`   ${r.arquivos} arquivos, ${(r.bytes / 1024 / 1024).toFixed(2)} MB, login incluído: ${r.temLogin ? 'sim' : 'NÃO'}`);
}
