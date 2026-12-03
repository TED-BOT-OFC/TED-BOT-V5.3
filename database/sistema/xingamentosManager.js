const fs = require('fs');
const path = require('path');
const { readJson } = require('../utils/jsonCache');

const dbPath = path.join(__dirname, 'xingamentos.json');

function loadDB() {
    const db = readJson(dbPath, () => ({ grupos: {}, advertencias: {}, palavras: [] }));
    if (!db.grupos) db.grupos = {};
    if (!db.advertencias) db.advertencias = {};
    if (!Array.isArray(db.palavras)) db.palavras = [];
    return db;
}

function saveDB(db) {
    try {
        fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
    } catch (e) {
        console.error("Erro ao salvar xingamentos.json:", e);
    }
}

let normPalavrasRef = null;
let normPalavrasLen = -1;
let normPalavras = [];

const xingamentosManager = {
    isAtivo: (groupId) => {
        const db = loadDB();
        return db.grupos[groupId] === true;
    },
    setAtivo: (groupId, status) => {
        const db = loadDB();
        db.grupos[groupId] = status;
        saveDB(db);
    },
    getAdvertencias: (groupId, userId) => {
        const db = loadDB();
        if (!db.advertencias[groupId]) return 0;
        return db.advertencias[groupId][userId] || 0;
    },
    addAdvertencia: (groupId, userId) => {
        const db = loadDB();
        if (!db.advertencias[groupId]) db.advertencias[groupId] = {};
        db.advertencias[groupId][userId] = (db.advertencias[groupId][userId] || 0) + 1;
        const count = db.advertencias[groupId][userId];
        saveDB(db);
        return count;
    },
	resetAdvertencias: (groupId, userId) => {
	    const db = loadDB();
	    if (db.advertencias[groupId] && db.advertencias[groupId][userId]) {
	        delete db.advertencias[groupId][userId];
	        saveDB(db);
	    }
	},
	removeAdvertencia: (groupId, userId) => {
	    const db = loadDB();
	    const current = Number(db.advertencias[groupId]?.[userId] || 0);
	    if (current <= 0) return 0;
	    const next = current - 1;
	    if (next === 0) delete db.advertencias[groupId][userId];
	    else db.advertencias[groupId][userId] = next;
	    saveDB(db);
	    return next;
	},
    checkPalavrao: (text) => {
        if (!text) return false;
        const db = loadDB();
        const normalized = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        // Lista normalizada uma vez só (antes: 200+ normalizações e RegExp novas a cada mensagem).
        if (normPalavrasRef !== db.palavras || normPalavrasLen !== db.palavras.length) {
            normPalavrasRef = db.palavras;
            normPalavrasLen = db.palavras.length;
            normPalavras = db.palavras
                .map(p => String(p).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))
                .filter(Boolean);
        }
        return normPalavras.some(p => normalized.includes(p));
    },
    addPalavra: (palavra) => {
        const db = loadDB();
        const p = palavra.toLowerCase().trim();
        if (!db.palavras.includes(p)) {
            db.palavras.push(p);
            saveDB(db);
            return true;
        }
        return false;
    },
    removePalavra: (palavra) => {
        const db = loadDB();
        const p = palavra.toLowerCase().trim();
        if (db.palavras.includes(p)) {
            db.palavras = db.palavras.filter(item => item !== p);
            saveDB(db);
            return true;
        }
        return false;
    },
    clearPalavras: () => {
        const db = loadDB();
        db.palavras = [];
        saveDB(db);
    },
    getPalavras: () => {
        const db = loadDB();
        return db.palavras || [];
    }
};

module.exports = xingamentosManager;
