// Réglages de l'IA locale (ia-locale/reglages.json), communs à tous les projets.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = { actif: true, modele: 'qwen3:8b', embed: 'nomic-embed-text', seuil: 0.6, delaiNoteMs: 120000, base: 'http://127.0.0.1:11434' };
const file = d => path.join(d, 'reglages.json');

function loadSettings(iaDir) {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(iaDir), 'utf8')) }; } catch { return { ...DEFAULTS }; }
}

function saveSettings(iaDir, patch) {
  const next = { ...loadSettings(iaDir), ...patch };
  fs.mkdirSync(iaDir, { recursive: true });
  fs.writeFileSync(file(iaDir), JSON.stringify(next, null, 2));
  return next;
}

module.exports = { DEFAULTS, loadSettings, saveSettings };
