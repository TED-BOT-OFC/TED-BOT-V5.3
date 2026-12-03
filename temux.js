#!/usr/bin/env node

// 🧱 Barreira: precisa ser a PRIMEIRA coisa carregada (antes da Baileys)
// 1) garante o gancho dentro da biblioteca baixada pelo npm install
try {
    const aplicarBarreira = require('./database/sistema/aplicarBarreira.js');
    aplicarBarreira.relatar(aplicarBarreira.aplicar());
} catch (e) {
    console.log('⚠️ Barreira: erro ao conferir o gancho da biblioteca:', e.message);
}
// 2) liga a barreira (internet + canais e grupos)
require('./database/sistema/barreiraRede.js');

// Todos os horários do bot seguem o horário oficial de Brasília.
process.env.TZ = 'America/Sao_Paulo';

// ===============================
// 🛡️ TEMUX - VERSÃO ROBUSTA
// ===============================

process.removeAllListeners('warning');

// Evita que um erro não tratado derrube o bot inteiro (registra e segue rodando)
process.on('unhandledRejection', (reason) => {
    console.error('⚠️ Promessa rejeitada sem tratamento:', reason?.stack || reason);
});
process.on('uncaughtException', (error) => {
    console.error('⚠️ Erro não tratado:', error?.stack || error);
});

console.log('🛡️ Temux Robusto - Iniciando...');

// Função para carregar ESM e converter para CommonJS
async function loadAndConvertESM() {
    try {
        console.log('📦 Convertendo Baileys ESM → CommonJS...');
        
        const baileysESM = await import('@systemzero/baileys');
        
        // Cria um objeto compatível com CommonJS
        const baileysCommonJS = {
            // Propriedades que o connect.js usa
            default: baileysESM.default,
            DisconnectReason: baileysESM.DisconnectReason,
            useMultiFileAuthState: baileysESM.useMultiFileAuthState,
            fetchLatestBaileysVersion: baileysESM.fetchLatestBaileysVersion,
            
            // Para garantir compatibilidade
            ...baileysESM
        };
        
        console.log('✅ Baileys convertido com sucesso');
        return baileysCommonJS;
        
    } catch (error) {
        console.error('❌ Falha na conversão:', error);
        throw error;
    }
}

// INICIALIZAÇÃO ROBUSTA
async function initialize() {
    try {
        // 1. Converte Baileys
        const baileysCommonJS = await loadAndConvertESM();
        
        // 2. Injeta no sistema de módulos
        require.cache[require.resolve('@systemzero/baileys')] = {
            exports: baileysCommonJS
        };
        
        // 2.5 Primeira configuração (só em bot novo, sem número de dono)
        try { await require('./database/sistema/primeiraConfig.js').primeiraConfig(); }
        catch (e) { console.log('⚠️ Primeira configuração:', e.message); }

        // 3. Inicia aplicação
        console.log('🚀 Iniciando connect.js...');
        require('./connect.js');
        
        console.log('🎉 Sistema operacional!');
        
    } catch (error) {
        console.error('💥 Falha na inicialização:', error);
        process.exit(1);
    }
}

// EXECUTA
initialize();
