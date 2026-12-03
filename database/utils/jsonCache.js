// Leitura de JSON com cache em memória.
// Só relê do disco quando o arquivo realmente mudou (mtime/tamanho), então
// checagens feitas a cada mensagem deixam de ler e interpretar o arquivo inteiro.
const fs = require('fs');

const cache = new Map(); // arquivo -> { mtimeMs, size, data }

function clone(v) {
  return typeof v === 'function' ? v() : (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
}

function readJson(file, fallback = {}) {
  try {
    const st = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.data;
    const raw = fs.readFileSync(file, 'utf8');
    const data = raw.trim() ? JSON.parse(raw) : clone(fallback);
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`[jsonCache] erro ao ler ${file}: ${err.message}`);
    return clone(fallback);
  }
}

function writeJson(file, data, indent = 2) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, indent), 'utf8');
  fs.renameSync(tmp, file);
  try {
    const st = fs.statSync(file);
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data });
  } catch { cache.delete(file); }
}

function invalidate(file) { if (file) cache.delete(file); else cache.clear(); }

module.exports = { readJson, writeJson, invalidate };
