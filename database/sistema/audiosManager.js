const fs = require('fs');
const path = require('path');
const { readJson } = require('../utils/jsonCache');

const audiosConfigPath = path.join(__dirname, 'audiosConfig.json');

function loadAudiosConfig() {
    try {
        if (fs.existsSync(audiosConfigPath)) {
            return readJson(audiosConfigPath, { enabled: true });
        }
        const defaultConfig = { 
            enabled: true 
        };
        fs.writeFileSync(audiosConfigPath, JSON.stringify(defaultConfig, null, 2), 'utf8');
        return defaultConfig;
    } catch (error) {
        console.error(`Erro ao carregar audiosConfig.json: ${error.message}`);
        return { enabled: true };
    }
}

function saveAudiosConfig(enabled) {
    try {
        const config = { enabled };
        fs.writeFileSync(audiosConfigPath, JSON.stringify(config, null, 2), 'utf8');
    } catch (error) {
        console.error(`Erro ao salvar audiosConfig.json: ${error.message}`);
    }
}

function areAudiosEnabled() {
    return loadAudiosConfig().enabled;
}

module.exports = {
    loadAudiosConfig,
    saveAudiosConfig,
    areAudiosEnabled
};
