const fs = require('fs');
const path = require('path');
const { readJson } = require('../utils/jsonCache');

const filePath = path.join(__dirname, 'autofigu.json');

function loadAutoFigu() {
    return readJson(filePath, {});
}

function saveAutoFigu(data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
        console.error("Erro ao salvar autofigu.json:", err);
    }
}

function isAutoFiguActive(groupId) {
    const data = loadAutoFigu();
    return !!data[groupId];
}

function toggleAutoFigu(groupId, status) {
    const data = loadAutoFigu();
    data[groupId] = status;
    saveAutoFigu(data);
}

module.exports = {
    isAutoFiguActive,
    toggleAutoFigu
};
