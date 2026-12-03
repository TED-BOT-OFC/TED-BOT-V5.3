const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa'];
function compact(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 1000) return String(Math.round(n));
  const index = Math.min(Math.floor(Math.log10(Math.abs(n)) / 3), UNITS.length - 1);
  const scaled = n / (1000 ** index);
  return `${Number(scaled.toFixed(scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2))}${UNITS[index]}`;
}
function date(value) { return value ? new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'não disponível'; }
function panel({ name, totals, groups, updatedAt }) {
  const list = Object.values(groups || {});
  const active = list.filter(g => g.lastActivityAt && Date.now() - new Date(g.lastActivityAt).getTime() <= 30 * 24 * 3600 * 1000).length;
  const members = list.reduce((s, g) => s + (Number(g.memberCount) || 0), 0);
  const uniqueUsers = new Set(Object.keys(arguments[0].commandUsers || {}));
  const commands = list.reduce((s, g) => s + (g.commandsExecuted || 0), 0);
  const types = new Set(list.flatMap(g => Object.keys(g.commands || {}))).size;
  return `╭━━〔 ESTATÍSTICAS GLOBAIS 〕━━╮\n┃ 🤖 Bot: ${name}\n┃ 🟢 Status: Online\n┣━━〔 REDE DE GRUPOS 〕━━\n┃ 👥 Grupos registrados: ${compact(list.length)}\n┃ 📈 Grupos ativos (30d): ${compact(active)}\n┃ 👤 Membros somados: ${compact(members)}\n┃ 🧑 Usuários que usaram comandos: ${compact(uniqueUsers.size)}\n┣━━〔 MENSAGENS 〕━━\n┃ 💬 Mensagens recebidas: ${compact(totals.receivedMessages)}\n┃ ⚙️ Mensagens processadas: ${compact(totals.processedMessages)}\n┣━━〔 COMANDOS 〕━━\n┃ 🚀 Comandos executados: ${compact(commands)}\n┃ 👨‍💻 Usuários únicos de comandos: ${compact(uniqueUsers.size)}\n┃ 📊 Tipos de comandos utilizados: ${compact(types)}\n┣━━〔 SISTEMA 〕━━\n┃ 🗃️ Banco de dados: conectado\n┃ 🔄 Última atualização: ${date(updatedAt)}\n╰━━━━━━━━━━━━━━━━━━━━╯`;
}
function groupPanel(g) {
  const top = Object.entries(g.commands || {}).sort((a,b) => b[1] - a[1])[0];
  return `╭━━〔 ESTATÍSTICAS DO GRUPO 〕━━╮\n┃ ${g.name || 'Grupo'}\n┃ 🆔 ${g.id}\n┃ 👥 Membros atuais: ${g.memberCount == null ? 'não disponível' : compact(g.memberCount)}\n┃ 💬 Mensagens recebidas: ${compact(g.receivedMessages)}\n┃ 🚀 Comandos executados: ${compact(g.commandsExecuted)}\n┃ 👨‍💻 Usuários únicos de comandos: ${compact(Object.keys(g.commandUsers || {}).length)}\n┃ 🏆 Mais utilizado: ${top ? `${top[0]} (${compact(top[1])})` : 'não disponível'}\n┃ 🟢 Primeira atividade: ${date(g.firstActivityAt)}\n┃ 🔄 Última atividade: ${date(g.lastActivityAt)}\n╰━━━━━━━━━━━━━━━━━━━━╯`;
}
module.exports = { compact, panel, groupPanel };
