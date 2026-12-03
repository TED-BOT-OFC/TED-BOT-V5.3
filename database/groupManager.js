// groupManager.js - Sistema avançado de gerenciamento de dados de grupos
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const fsp = fs.promises;
const { onShutdown } = require('./utils/shutdown');
const statsTracker = require('./statsTracker');
const { getBrasiliaDateKey, formatBrasiliaTime } = require('./sistema/timezone');

class GroupManager {
  constructor() {
    this.dataPath = path.join(__dirname, 'groups');
    this.messagesPath = path.join(__dirname, 'messages');
    this.backupPath = path.join(__dirname, 'backups');
    
    // Criar diretórios se não existirem
    [this.dataPath, this.messagesPath, this.backupPath].forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
    
    this.cache = new Map();
    this.messageBuffer = new Map();
    this.saveInterval = null;
    this._live = new Map();       // contadores em memória por grupo
    this._dirty = new Set();      // grupos com dados a gravar
    this._writeTimer = null;
    this._flushChain = new Map(); // gravações de mensagens em fila, por grupo
    onShutdown(() => this.flushAllSync());
    
    // Iniciar salvamento automático a cada 5 minutos
    this.startAutoSave();
  }

  // Salvar dados completos do grupo
  async updateGroupActivity(groupId) {
    try {
      const groupData = this.getGroupData(groupId);
      if (!groupData) return null;

      const timestamp = Date.now();
      const live = this._getLive(groupId, groupData);

      // Estatísticas vêm da memória (antes: lia todos os arquivos de mensagens do grupo a cada mensagem).
      groupData.stats = {
        totalMessages: live.total,
        lastActivity: timestamp,
        activeMembers: live.active.size
      };
      groupData.lastUpdate = timestamp;
      groupData.eventType = 'message_activity';

      this.cache.set(groupId, groupData);
      this._scheduleDiskWrite(groupId);

      return groupData;
    } catch (error) {
      console.log(chalk.red(`❌ Erro ao atualizar atividade do grupo: ${error.message}`));
      return null;
    }
  }

  // Salvar dados completos do grupo
  async saveGroupData(sock, groupId, eventType = 'update') {
    try {
      const metadata = await sock.groupMetadata(groupId);
      const timestamp = Date.now();
      
      const groupData = {
        id: groupId,
        name: metadata.subject,
        description: metadata.desc || '',
        owner: metadata.owner,
        creation: metadata.creation,
        size: metadata.size,
        participants: metadata.participants.map(p => ({
          id: p.id,
          admin: p.admin,
          superAdmin: p.admin === 'superadmin',
          isAdmin: p.admin !== null,
          joinedAt: timestamp
        })),
        admins: metadata.participants.filter(p => p.admin !== null).map(p => p.id),
        memberCount: metadata.participants.length,
        adminCount: metadata.participants.filter(p => p.admin !== null).length,
        settings: {
          announce: metadata.announce,
          restrict: metadata.restrict,
          ephemeralDuration: metadata.ephemeralDuration
        },
        lastUpdate: timestamp,
        eventType,
        stats: {
          totalMessages: this._knownTotal(groupId),
          lastActivity: timestamp,
          activeMembers: this._knownActive(groupId)
        }
      };
      await statsTracker.registerGroup({ groupId, name: metadata.subject, memberCount: metadata.participants.length });
      
      // NOTA: A função saveGroupData é para ser chamada apenas em eventos de mudança de metadados (subject, admins, etc.)
      // Para atividade de mensagem, use updateGroupActivity para evitar rate-limit.
      
      // Salvar no cache
      this.cache.set(groupId, groupData);
      
      // Salvar no arquivo
      const filePath = path.join(this.dataPath, `${this.sanitizeFilename(groupId)}.json`);
      fs.writeFileSync(filePath, JSON.stringify(groupData, null, 2));
      
      // Log da atividade
      console.log(chalk.hex('#DDA0DD').bold(`💾 [${formatBrasiliaTime()}] Dados salvos`));
      console.log(chalk.hex('#DDA0DD')(`   └─ Grupo: ${metadata.subject}`));
      console.log(chalk.hex('#DDA0DD')(`   └─ Membros: ${metadata.participants.length}`));
      console.log(chalk.hex('#DDA0DD')(`   └─ Evento: ${eventType}`));
      
      return groupData;
    } catch (error) {
      console.log(chalk.red(`❌ Erro ao salvar dados do grupo: ${error.message}`));
      return null;
    }
  }

  // Salvar mensagem individual
  saveMessage(groupId, messageData) {
    const timestamp = Date.now();
    const messageEntry = {
      id: messageData.key.id,
      from: messageData.key.remoteJid,
      participant: messageData.key.participant,
      timestamp,
      type: this.getMessageType(messageData),
      content: this.extractMessageContent(messageData),
      quoted: messageData.message?.extendedTextMessage?.contextInfo?.quotedMessage ? true : false,
      mentions: messageData.message?.extendedTextMessage?.contextInfo?.mentionedJid || [],
      isFromMe: messageData.key.fromMe
    };
    
    // Adicionar ao buffer
    if (!this.messageBuffer.has(groupId)) {
      this.messageBuffer.set(groupId, []);
    }
    this.messageBuffer.get(groupId).push(messageEntry);

    const live = this._live.get(groupId);
    if (live) {
      live.total += 1;
      if (messageEntry.participant) live.active.add(messageEntry.participant);
    }
    
    // Se buffer ficar muito grande, salvar imediatamente
    if (this.messageBuffer.get(groupId).length >= 50) {
      this.flushMessageBuffer(groupId);
    }
  }

  // Extrair conteúdo da mensagem
  extractMessageContent(messageData) {
    const Info = messageData.message;
    
    if (Info.conversation) return Info.conversation;
    if (Info.extendedTextMessage?.text) return Info.extendedTextMessage.text;
    if (Info.imageMessage?.caption) return Info.imageMessage.caption;
    if (Info.videoMessage?.caption) return Info.videoMessage.caption;
    if (Info.documentMessage?.caption) return Info.documentMessage.caption;
    if (Info.stickerMessage) return '[Figurinha]';
    if (Info.imageMessage) return '[Imagem]';
    if (Info.videoMessage) return '[Vídeo]';
    if (Info.audioMessage) return '[Áudio]';
    if (Info.documentMessage) return '[Documento]';
    if (Info.locationMessage) return '[Localização]';
    if (Info.contactMessage) return '[Contato]';
    
    return '[Mensagem não suportada]';
  }

  // Determinar tipo da mensagem
  getMessageType(messageData) {
    const Info = messageData.message;
    
    if (Info.conversation || Info.extendedTextMessage) return 'text';
    if (Info.imageMessage) return 'image';
    if (Info.videoMessage) return 'video';
    if (Info.audioMessage) return 'audio';
    if (Info.documentMessage) return 'document';
    if (Info.stickerMessage) return 'sticker';
    if (Info.locationMessage) return 'location';
    if (Info.contactMessage) return 'contact';
    
    return 'unknown';
  }

  // Salvar buffer de mensagens no arquivo
  flushMessageBuffer(groupId) {
    const messages = this.messageBuffer.get(groupId);
    if (!messages || messages.length === 0) return Promise.resolve();

    // Troca o buffer na hora: mensagens novas entram no buffer novo enquanto o disco trabalha.
    this.messageBuffer.set(groupId, []);
    const filePath = this._messagesFile(groupId);

    const previous = this._flushChain.get(groupId) || Promise.resolve();
    const next = previous.then(async () => {
      let existing = [];
      try {
        const parsed = JSON.parse(await fsp.readFile(filePath, 'utf8'));
        if (Array.isArray(parsed)) existing = parsed;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.log(chalk.yellow(`⚠️ Erro ao ler mensagens existentes: ${error.message}`));
          await fsp.rename(filePath, `${filePath}.corrompido-${Date.now()}`).catch(() => {});
        }
      }
      for (const m of messages) existing.push(m);
      const tmp = `${filePath}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(existing));
      await fsp.rename(tmp, filePath);
    }).catch((error) => {
      console.log(chalk.red(`❌ Erro ao salvar buffer de mensagens: ${error.message}`));
      // devolve as mensagens ao buffer para tentar de novo
      this.messageBuffer.set(groupId, messages.concat(this.messageBuffer.get(groupId) || []));
    }).finally(() => {
      if (this._flushChain.get(groupId) === next) this._flushChain.delete(groupId);
    });
    this._flushChain.set(groupId, next);
    return next;
  }

  _messagesFile(groupId) {
    return path.join(this.messagesPath, `${this.sanitizeFilename(groupId)}_${getBrasiliaDateKey()}.json`);
  }

  _groupFile(groupId) {
    return path.join(this.dataPath, `${this.sanitizeFilename(groupId)}.json`);
  }

  // Contadores do grupo em memória. Começa do total já salvo e conta daí pra frente.
  _getLive(groupId, groupData) {
    const today = getBrasiliaDateKey();
    let live = this._live.get(groupId);
    if (!live) {
      live = { total: Number(groupData?.stats?.totalMessages) || 0, active: new Set(), day: today };
      this._live.set(groupId, live);
      this._warmActive(groupId, live);
    } else if (live.day !== today) {
      live.day = today;
      live.active = new Set();
    }
    return live;
  }

  // Recupera, sem travar, quem já falou hoje (caso o bot tenha reiniciado).
  _warmActive(groupId, live) {
    const oneDayAgo = Date.now() - (24 * 60 * 60 * 1000);
    fsp.readFile(this._messagesFile(groupId), 'utf8').then((raw) => {
      for (const m of JSON.parse(raw)) {
        if (m.timestamp > oneDayAgo && m.participant) live.active.add(m.participant);
      }
    }).catch(() => {});
  }

  _knownTotal(groupId) {
    const live = this._live.get(groupId);
    if (live) return live.total;
    const saved = this.cache.get(groupId)?.stats?.totalMessages;
    return Number.isFinite(saved) ? saved : this.getMessageCount(groupId);
  }

  _knownActive(groupId) {
    const live = this._live.get(groupId);
    return live ? live.active.size : this.getActiveMembers(groupId);
  }

  // Grava os dados do grupo no máximo a cada 15s (antes: a cada mensagem, de forma bloqueante).
  _scheduleDiskWrite(groupId) {
    this._dirty.add(groupId);
    if (this._writeTimer) return;
    this._writeTimer = setTimeout(() => {
      this._writeTimer = null;
      this._flushDirty();
    }, 15000);
    if (this._writeTimer.unref) this._writeTimer.unref();
  }

  async _flushDirty() {
    const ids = [...this._dirty];
    this._dirty.clear();
    for (const id of ids) {
      const data = this.cache.get(id);
      if (!data) continue;
      try {
        const filePath = this._groupFile(id);
        await fsp.writeFile(`${filePath}.tmp`, JSON.stringify(data));
        await fsp.rename(`${filePath}.tmp`, filePath);
      } catch (error) {
        console.log(chalk.red(`❌ Erro ao gravar dados do grupo: ${error.message}`));
      }
      await new Promise((resolve) => setImmediate(resolve)); // deixa o bot responder entre uma gravação e outra
    }
  }

  // Usado ao desligar: grava tudo que ainda está só na memória.
  flushAllSync() {
    for (const id of this._dirty) {
      try {
        const data = this.cache.get(id);
        if (data) fs.writeFileSync(this._groupFile(id), JSON.stringify(data));
      } catch (_) { /* melhor esforço */ }
    }
    this._dirty.clear();
    for (const [id, buffer] of this.messageBuffer) {
      if (!buffer.length) continue;
      try {
        const filePath = this._messagesFile(id);
        let existing = [];
        if (fs.existsSync(filePath)) {
          try { existing = JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (_) { existing = []; }
        }
        if (!Array.isArray(existing)) existing = [];
        for (const m of buffer) existing.push(m);
        fs.writeFileSync(filePath, JSON.stringify(existing));
        this.messageBuffer.set(id, []);
      } catch (_) { /* melhor esforço */ }
    }
  }

  // Obter dados do grupo
  getGroupData(groupId) {
    if (this.cache.has(groupId)) {
      return this.cache.get(groupId);
    }
    
    const filePath = path.join(this.dataPath, `${this.sanitizeFilename(groupId)}.json`);
    if (fs.existsSync(filePath)) {
      try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        this.cache.set(groupId, data);
        return data;
      } catch (error) {
        console.log(chalk.red(`❌ Erro ao ler dados do grupo: ${error.message}`));
      }
    }
    
    return null;
  }

  // Obter contagem de mensagens
  getMessageCount(groupId) {
    const messagesDir = this.messagesPath;
    const files = fs.readdirSync(messagesDir).filter(file => 
      file.startsWith(this.sanitizeFilename(groupId)) && file.endsWith('.json')
    );
    
    let totalMessages = 0;
    files.forEach(file => {
      try {
        const messages = JSON.parse(fs.readFileSync(path.join(messagesDir, file), 'utf8'));
        totalMessages += messages.length;
      } catch (error) {
        // Ignorar arquivos corrompidos
      }
    });
    
    return totalMessages;
  }

  // Obter membros ativos (que enviaram mensagens recentemente)
  getActiveMembers(groupId) {
    const oneDayAgo = Date.now() - (24 * 60 * 60 * 1000);
    const today = getBrasiliaDateKey();
    const filePath = path.join(this.messagesPath, `${this.sanitizeFilename(groupId)}_${today}.json`);
    
    if (!fs.existsSync(filePath)) return 0;
    
    try {
      const messages = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const activeUsers = new Set();
      
      messages.forEach(Info => {
        if (Info.timestamp > oneDayAgo && Info.participant) {
          activeUsers.add(Info.participant);
        }
      });
      
      return activeUsers.size;
    } catch (error) {
      return 0;
    }
  }

  // Criar backup dos dados
  createBackup() {
    try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(this.backupPath, `backup_${timestamp}`);
    
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    
    // Copiar dados dos grupos
    const groupFiles = fs.readdirSync(this.dataPath);
    groupFiles.forEach(file => {
      fs.copyFileSync(
        path.join(this.dataPath, file),
        path.join(backupDir, file)
      );
    });
    
    // Copiar mensagens do dia atual
    const today = getBrasiliaDateKey();
    const messageFiles = fs.readdirSync(this.messagesPath).filter(file => 
      file.includes(today)
    );
    
    messageFiles.forEach(file => {
      fs.copyFileSync(
        path.join(this.messagesPath, file),
        path.join(backupDir, file)
      );
    });
    
    console.log(chalk.hex('#4ECDC4')(`💾 Backup criado: ${backupDir}`));
    return backupDir;
    } catch (error) {
      console.error(chalk.red(`❌ Erro ao criar backup:`), error);
      return null;
    }
  }

  // Iniciar salvamento automático
  startAutoSave() {
    this.saveInterval = setInterval(() => {
      // Salvar todos os buffers de mensagens
      for (const groupId of this.messageBuffer.keys()) {
        this.flushMessageBuffer(groupId);
      }
      
      // Backup automático desligado: backup só quando o dono pede (.backup)
    }, 5 * 60 * 1000); // 5 minutos
  }

  // Parar salvamento automático
  stopAutoSave() {
    if (this.saveInterval) {
      clearInterval(this.saveInterval);
      this.saveInterval = null;
    }
  }

  // Sanitizar nome do arquivo
  sanitizeFilename(filename) {
    return filename.replace(/[^a-zA-Z0-9-_]/g, '_');
  }

  // Obter estatísticas gerais
  getGeneralStats() {
    const groupFiles = fs.readdirSync(this.dataPath);
    let totalGroups = groupFiles.length;
    let totalMembers = 0;
    let totalMessages = 0;
    
    groupFiles.forEach(file => {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(this.dataPath, file), 'utf8'));
        totalMembers += data.memberCount || 0;
        totalMessages += data.stats?.totalMessages || 0;
      } catch (error) {
        // Ignorar arquivos corrompidos
      }
    });
    
    return {
      totalGroups,
      totalMembers,
      totalMessages,
      cacheSize: this.cache.size,
      bufferSize: Array.from(this.messageBuffer.values()).reduce((sum, arr) => sum + arr.length, 0)
    };
  }

  // Limpar dados antigos (mais de 30 dias)
  cleanOldData() {
    const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
    const messageFiles = fs.readdirSync(this.messagesPath);
    let deletedFiles = 0;
    
    messageFiles.forEach(file => {
      const filePath = path.join(this.messagesPath, file);
      const stats = fs.statSync(filePath);
      
      if (stats.mtime.getTime() < thirtyDaysAgo) {
        fs.unlinkSync(filePath);
        deletedFiles++;
      }
    });
    
    if (deletedFiles > 0) {
      console.log(chalk.yellow(`🧹 Limpeza concluída: ${deletedFiles} arquivos antigos removidos`));
    }
  }
}

module.exports = GroupManager;
