// Outils ajoutés par Claude dans ia-locale/outils/ : actifs seulement si leur test passe.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadTools } = require('./registry');

function defaultRunTest(testFile) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // sinon, lancé depuis un test, l'enfant rend compte au parent et sort toujours en 0
  const r = spawnSync('node', ['--test', testFile], { cwd: path.dirname(testFile), env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (r.error) return { ok: false, raison: `son test n'a pas pu tourner (${r.error.code || r.error.message})` };
  return r.status === 0 ? { ok: true } : { ok: false, raison: 'son test échoue' };
}

function refreshLearnedTools(iaDir, { startNames = [], runTest = defaultRunTest } = {}) {
  const od = path.join(iaDir, 'outils');
  if (!fs.existsSync(od)) return { tools: [], actifs: [], inactifs: [] };
  const etatFile = path.join(od, '.etat.json');
  let etat = {}; try { etat = JSON.parse(fs.readFileSync(etatFile, 'utf8')); } catch {}
  const { tools, inactive } = loadTools([od]);
  const inactifs = inactive.map(x => ({ name: x.name || x.file.replace(/\.js$/, ''), file: x.file, raison: x.raison }));
  const out = [];
  const files = fs.readdirSync(od).filter(f => f.endsWith('.js') && !f.endsWith('.test.js'));
  const byName = new Map();
  for (const f of files) {
    try { const m = require(path.join(od, f)); if (m && m.name) byName.set(m.name, f); } catch {}
  }
  const nextEtat = {};
  for (const t of tools.values()) {
    const file = byName.get(t.name) || t.name + '.js';
    if (startNames.includes(t.name)) { inactifs.push({ name: t.name, file, raison: "nom déjà pris par un outil de départ" }); continue; }
    const testFile = path.join(od, file.replace(/\.js$/, '.test.js'));
    if (!fs.existsSync(testFile)) { inactifs.push({ name: t.name, file, raison: 'pas de test' }); continue; }
    const hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(od, file))).update(fs.readFileSync(testFile)).digest('hex');
    let res = etat[file] && etat[file].hash === hash ? etat[file] : null;
    if (!res) res = { hash, ...runTest(testFile) };
    nextEtat[file] = res;
    if (res.ok) out.push(t); else inactifs.push({ name: t.name, file, raison: res.raison || 'son test échoue' });
  }
  try { fs.writeFileSync(etatFile, JSON.stringify(nextEtat, null, 2)); } catch {}
  return { tools: out, actifs: out.map(t => t.name), inactifs };
}

module.exports = { refreshLearnedTools };
