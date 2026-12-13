// Outils ajoutés par Claude dans ia-locale/outils/ : actifs seulement si leur test passe.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadToolFile } = require('./registry');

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
  const out = [], inactifs = [], nextEtat = {}, taken = new Set(startNames);
  const files = fs.readdirSync(od).filter(f => f.endsWith('.js') && !f.endsWith('.test.js')).sort();
  // Le code d'un outil n'est chargé dans l'appli qu'après que son test a réussi dans un processus à part.
  for (const file of files) {
    const base = file.replace(/\.js$/, '');
    const testFile = path.join(od, base + '.test.js');
    if (!fs.existsSync(testFile)) { inactifs.push({ name: base, file, raison: 'pas de test' }); continue; }
    const hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(od, file))).update(fs.readFileSync(testFile)).digest('hex');
    let res = etat[file] && etat[file].hash === hash ? etat[file] : null;
    if (!res) res = { hash, ...runTest(testFile) };
    nextEtat[file] = res;
    if (!res.ok) { inactifs.push({ name: base, file, raison: res.raison || 'son test échoue' }); continue; }
    const r = loadToolFile(path.join(od, file));
    if (!r.tool) { inactifs.push({ name: r.name || base, file, raison: r.raison }); continue; }
    if (taken.has(r.tool.name)) { inactifs.push({ name: r.tool.name, file, raison: startNames.includes(r.tool.name) ? 'nom déjà pris par un outil de départ' : 'nom déjà pris par un autre outil' }); continue; }
    taken.add(r.tool.name);
    out.push(r.tool);
  }
  try { fs.writeFileSync(etatFile, JSON.stringify(nextEtat, null, 2)); } catch {}
  return { tools: out, actifs: out.map(t => t.name), inactifs };
}

module.exports = { refreshLearnedTools };
