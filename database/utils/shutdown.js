// Garante que dados adiados em memória sejam gravados ao desligar o bot
// (Ctrl+C, kill, restart ou saída normal).
const hooks = [];
let done = false;

function runAll() {
  if (done) return;
  done = true;
  for (const fn of hooks) {
    try { fn(); } catch (e) { console.error('[shutdown] erro ao gravar dados:', e.message); }
  }
}

function onShutdown(fn) { hooks.push(fn); }

process.on('exit', runAll);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { runAll(); process.exit(sig === 'SIGINT' ? 130 : 143); });
}

module.exports = { onShutdown };
