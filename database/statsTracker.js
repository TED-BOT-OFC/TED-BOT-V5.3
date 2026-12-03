const repository = require('./statsRepository');
const { onShutdown } = require('./utils/shutdown');
const MAX_EVENT_IDS = 10000;
const SAVE_DELAY_MS = 3000;
let state = repository.read();
let seenIds = new Set(state.processedEventIds);
let writeChain = Promise.resolve();
let saveTimer = null;
let dirty = false;

// Agrupa várias atualizações numa única gravação (antes: 1 gravação do arquivo inteiro por mensagem).
function persistNow() {
  dirty = false;
  const data = JSON.stringify(state);
  writeChain = writeChain.then(() => repository.writeRaw(data)).catch(err => console.error('[stats] erro ao persistir:', err.message));
  return writeChain;
}
function queueSave() {
  dirty = true;
  if (!saveTimer) {
    saveTimer = setTimeout(() => { saveTimer = null; if (dirty) persistNow(); }, SAVE_DELAY_MS);
    if (saveTimer.unref) saveTimer.unref();
  }
  return Promise.resolve();
}
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  return dirty ? persistNow() : writeChain;
}
onShutdown(() => { if (dirty) repository.writeRawSync(JSON.stringify(state)); });

function now() { return new Date().toISOString(); }
function group(id) {
  if (!state.groups[id]) state.groups[id] = { id, name: null, memberCount: null, receivedMessages: 0, processedMessages: 0, commandsExecuted: 0, commandUsers: {}, commands: {}, firstActivityAt: null, lastActivityAt: null, lastMemberSyncAt: null };
  return state.groups[id];
}
// Set em vez de Array.includes: busca instantânea mesmo com 10 mil IDs guardados.
function seen(eventId) {
  if (!eventId) return false;
  if (seenIds.has(eventId)) return true;
  seenIds.add(eventId);
  state.processedEventIds.push(eventId);
  const over = state.processedEventIds.length - MAX_EVENT_IDS;
  if (over > 0) for (const old of state.processedEventIds.splice(0, over)) seenIds.delete(old);
  return false;
}
function touch(g, at) { g.firstActivityAt = g.firstActivityAt || at; g.lastActivityAt = at; state.updatedAt = at; }

async function recordMessage({ groupId, userId, eventId, userName, fromMe = false }) {
  if (fromMe || !groupId || !groupId.endsWith('@g.us') || seen(eventId)) return false;
  const at = now(); const g = group(groupId); touch(g, at);
  g.receivedMessages += 1; g.processedMessages += 1; state.totals.receivedMessages += 1; state.totals.processedMessages += 1;
  if (userId) { state.knownUsers[userId] = true; }
  return queueSave().then(() => true);
}
async function recordCommand({ groupId, userId, command, eventId, userName }) {
  if (!groupId || !command) return false;
  const key = eventId ? `command:${eventId}` : null;
  if (seen(key)) return false;
  const at = now(); const g = group(groupId); touch(g, at);
  g.commandsExecuted += 1; g.commands[command] = (g.commands[command] || 0) + 1; state.totals.commandsExecuted += 1;
  if (userId) { g.commandUsers[userId] = true; state.commandUsers[userId] = true; state.knownUsers[userId] = true; }
  return queueSave().then(() => true);
}
async function registerGroup({ groupId, name, memberCount }) {
  if (!groupId || !groupId.endsWith('@g.us')) return;
  const g = group(groupId); if (name) g.name = name;
  if (Number.isFinite(memberCount)) g.memberCount = memberCount;
  g.lastMemberSyncAt = now(); state.updatedAt = now(); return queueSave();
}
function snapshot() { return JSON.parse(JSON.stringify(state)); }
module.exports = { recordMessage, recordCommand, registerGroup, snapshot, flush, reload: () => { state = repository.read(); seenIds = new Set(state.processedEventIds); } };
