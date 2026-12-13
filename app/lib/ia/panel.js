// Ce que le panneau « IA locale » de l'interface affiche et règle.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ollama = require('./ollama');
const lib = require('./library');
const { loadSettings, saveSettings } = require('./settings');
const { allTools } = require('./toolbox');

function ollamaInstalled() {
  const local = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
  if (fs.existsSync(local)) return true;
  const w = spawnSync('where', ['ollama'], { encoding: 'utf8', windowsHide: true });
  return w.status === 0;
}

// etat : prete | coupee | pas_installee | eteinte | modele_manquant
async function iaStatus(iaDir = lib.defaultIaDir()) {
  const s = loadSettings(iaDir);
  const st = s.actif ? await ollama.status(s.base) : { ok: false, models: [] }; // coupée : on ne lui parle pas du tout
  let etat;
  if (!s.actif) etat = 'coupee';
  else if (!st.ok) etat = ollamaInstalled() ? 'eteinte' : 'pas_installee';
  else if (!ollama.hasModel(st.models, s.modele)) etat = 'modele_manquant';
  else etat = 'prete';
  return { etat, reglages: s, ollamaOk: st.ok, modeles: st.models || [], stats: lib.stats(iaDir) };
}

function iaTools(iaDir = lib.defaultIaDir()) {
  const { tools, inactive } = allTools(iaDir);
  const learned = new Set();
  try { for (const f of fs.readdirSync(path.join(iaDir, 'outils'))) if (f.endsWith('.js')) learned.add(f.replace(/\.js$/, '')); } catch {}
  return {
    actifs: [...tools.values()].map(t => ({ name: t.name, description: t.description, kinds: t.kinds, appris: learned.has(t.name) })),
    inactifs: inactive.map(x => ({ name: x.name || x.file, raison: x.raison })),
  };
}

async function pullModels(iaDir = lib.defaultIaDir(), onProgress = () => {}) {
  const s = loadSettings(iaDir);
  const names = [s.modele, s.embed].filter(Boolean);
  for (const [i, m] of names.entries()) await ollama.pull(s.base, m, p => onProgress({ ...p, modele: m, etape: i + 1, etapes: names.length }));
  return true;
}

module.exports = { iaStatus, iaTools, pullModels, saveSettings, loadSettings, ollamaInstalled };
