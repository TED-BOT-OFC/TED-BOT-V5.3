'use strict';

// =====================================================================
// 💾 LEITURA E GRAVAÇÃO DOS DADOS DO RPG (rápida e segura)
//
// • readJson: se o arquivo estiver corrompido, NÃO apaga os dados. Guarda uma
//   cópia "<arquivo>.corrompido-<data>" e usa o valor padrão. (Antes, a economia
//   e o banco sobrescreviam o arquivo inteiro com dados vazios.)
// • readCached: para arquivos só de leitura (configurações, rpg.json legado),
//   guarda o conteúdo em memória e só relê do disco quando o arquivo muda.
//   Evita ler o mesmo arquivo dezenas de vezes no mesmo comando.
// • writeJson: grava de forma atômica (arquivo temporário + rename). Arquivos
//   grandes são gravados compactos (sem espaços), o que é bem mais rápido.
// =====================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const cache = new Map(); // arquivo -> { mtimeMs, size, value }

function clone(value) {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

function statOf(file) {
  try { return fs.statSync(file); } catch { return null; }
}

function writeJson(file, value, { pretty = false } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporaryPath = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporaryPath, pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value), 'utf8');
  fs.renameSync(temporaryPath, file);
  cache.delete(file);
}

function backupCorrupted(file, error) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `${file}.corrompido-${stamp}`;
  try {
    fs.copyFileSync(file, backup);
    console.error(`[RPG] ${path.basename(file)} estava corrompido (${error.message}). Cópia salva em ${backup}`);
  } catch (copyError) {
    console.error(`[RPG] ${path.basename(file)} corrompido e não foi possível copiar:`, copyError.message);
  }
}

/** Lê um JSON para alterar (sempre uma cópia nova). */
function readJson(file, fallback, { pretty = false } = {}) {
  if (!statOf(file)) {
    writeJson(file, fallback, { pretty });
    return clone(fallback);
  }
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw.trim()) return clone(fallback);
  try {
    return JSON.parse(raw);
  } catch (error) {
    backupCorrupted(file, error);
    return clone(fallback);
  }
}

/**
 * Lê um JSON só para consulta. Devolve o MESMO objeto enquanto o arquivo não
 * mudar no disco — não altere o resultado (use clone() se precisar mudar).
 */
function readCached(file, fallback) {
  const stat = statOf(file);
  if (!stat) return fallback;
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.value;
  let value = fallback;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    value = raw.trim() ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.error(`[RPG] JSON inválido em ${path.basename(file)}:`, error.message);
    return fallback;
  }
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, value });
  return value;
}

/** Mantém só os últimos `max` itens de uma lista (para o arquivo não crescer sem fim). */
function keepLast(list, max) {
  return Array.isArray(list) && list.length > max ? list.slice(-max) : list;
}

/** Valores no jeito brasileiro: 500 · 1.000 · 1.000,50 · 1.5 · 2,5k · 1m → número (ou NaN). */
function parseMoneyBR(value) {
  let raw = String(value ?? '').toLowerCase().replace(/r\$/g, '').replace(/\s/g, '');
  let mult = 1;
  if (raw.endsWith('k')) { mult = 1000; raw = raw.slice(0, -1); } else if (raw.endsWith('m')) { mult = 1000000; raw = raw.slice(0, -1); }
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) raw = raw.replace(/\./g, '');
  if (!/^\d+(\.\d+)?$/.test(raw)) return NaN;
  return Math.round(Number(raw) * mult * 100) / 100;
}

module.exports = { readJson, readCached, writeJson, keepLast, clone, parseMoneyBR };
