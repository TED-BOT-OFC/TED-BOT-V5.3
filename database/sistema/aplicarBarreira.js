// =====================================================================
// 🧱 APLICAR BARREIRA NA BIBLIOTECA
// =====================================================================
// A biblioteca @systemzero/baileys é baixada pelo "npm install" junto com
// os outros módulos. Este script coloca nela o gancho da barreira (o ponto
// onde todo pedido ao WhatsApp passa pela database/sistema/barreiraRede.js).
//
// Roda sozinho:
//   • depois do "npm install" (script "postinstall" do package.json)
//   • toda vez que o bot liga (temux.js), caso o gancho tenha sumido
//     (por exemplo, depois de atualizar a biblioteca)
//
// Também avisa quando a versão baixada é diferente da que foi analisada.
// =====================================================================
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..', '..');
const VERSAO_ANALISADA = '1.1.5';
const MARCA = '__barreiraGanchoBiblioteca';

function acharBiblioteca() {
  const padrao = path.join(RAIZ, 'node_modules', '@systemzero', 'baileys');
  if (fs.existsSync(path.join(padrao, 'package.json'))) return padrao;
  try {
    return path.dirname(require.resolve('@systemzero/baileys/package.json', { paths: [RAIZ] }));
  } catch (_) {
    return null;
  }
}

function aplicar() {
  const dir = acharBiblioteca();
  if (!dir) return { ok: false, motivo: 'a biblioteca @systemzero/baileys não está instalada (rode "npm install")' };

  let versao = '?';
  try { versao = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || '?'; } catch (_) { }
  const resultado = { versao, versaoDiferente: versao !== VERSAO_ANALISADA };

  const arquivo = path.join(dir, 'lib', 'Socket', 'socket.js');
  if (!fs.existsSync(arquivo)) return { ...resultado, ok: false, motivo: 'arquivo lib/Socket/socket.js não encontrado (estrutura da biblioteca mudou)' };

  const original = fs.readFileSync(arquivo, 'utf8');
  if (original.includes(MARCA)) return { ...resultado, ok: true, jaTinha: true };

  // Procura o início da função que envia cada pedido ao WhatsApp
  const padraoSendNode = /(const sendNode = \((\w+)\) => \{[ \t]*\r?\n)/;
  const achado = original.match(padraoSendNode);
  if (!achado) return { ...resultado, ok: false, motivo: 'não encontrei a função sendNode (a biblioteca mudou por dentro)' };

  const frame = achado[2];
  const gancho =
    `        // 🧱 Gancho da barreira do bot (database/sistema/barreiraRede.js): bloqueia pedidos não autorizados\n` +
    `        if (typeof globalThis.__barreiraWA === 'function' && globalThis.__barreiraWA(${frame}) === false) {\n` +
    `            return Promise.reject(Object.assign(new Error('Bloqueado pela barreira do bot'), { statusCode: 403 }));\n` +
    `        }\n`;
  // Em módulos ESM os "import" são processados antes de tudo, então esta linha pode ficar no topo
  const marcaTopo = `globalThis.${MARCA} = true; // 🧱 gancho da barreira do bot presente\n`;

  const novo = marcaTopo + original.replace(padraoSendNode, `$1${gancho}`);
  fs.writeFileSync(arquivo, novo, 'utf8');
  return { ...resultado, ok: true, aplicado: true };
}

function relatar(r, prefixo = '🧱 Barreira') {
  if (r.ok && r.aplicado) console.log(`${prefixo}: gancho aplicado na biblioteca @systemzero/baileys ${r.versao}.`);
  if (!r.ok) console.log(`⚠️ Barreira: não foi possível aplicar o gancho — ${r.motivo}.\n   A proteção de canais/grupos fica parcial (a parte de internet continua funcionando).`);
  if (r.versaoDiferente && r.versao !== '?') {
    console.log(`⚠️ Barreira: a biblioteca baixada é a versão ${r.versao}, diferente da ${VERSAO_ANALISADA} que foi analisada.\n   Ela pode ter mudanças que ninguém conferiu.`);
  }
}

// Executado direto (npm install → postinstall)
if (require.main === module) {
  try { relatar(aplicar()); }
  catch (e) { console.log('⚠️ Barreira: erro ao aplicar o gancho:', e.message); }
  process.exit(0); // nunca faz o npm install falhar
}

module.exports = { aplicar, relatar, VERSAO_ANALISADA };
