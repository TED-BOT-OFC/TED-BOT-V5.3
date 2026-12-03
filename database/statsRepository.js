const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'globalStats.json');
const tempPath = `${filePath}.tmp`;
const initial = () => ({
  version: 1,
  updatedAt: null,
  totals: { receivedMessages: 0, processedMessages: 0, commandsExecuted: 0 },
  groups: {},
  commandUsers: {},
  knownUsers: {},
  processedEventIds: [],
});

function read() {
  try {
    if (!fs.existsSync(filePath)) return initial();
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...initial(), ...parsed, totals: { ...initial().totals, ...(parsed.totals || {}) }, groups: parsed.groups || {}, commandUsers: parsed.commandUsers || {}, knownUsers: parsed.knownUsers || {}, processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [] };
  } catch (error) {
    console.error('[stats] erro ao ler banco:', error.message);
    return initial();
  }
}

function write(data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

async function writeRaw(text) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(tempPath, text, 'utf8');
  await fs.promises.rename(tempPath, filePath);
}

function writeRawSync(text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, text, 'utf8');
  fs.renameSync(tempPath, filePath);
}

module.exports = { filePath, read, write, writeRaw, writeRawSync, initial };
