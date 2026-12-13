// Bibliothèque d'exemples de l'IA locale, commune à tous les projets, et préférences de Tom.
// Un 👎 n'est jamais une interdiction : il ajoute une comparaison, il n'efface rien.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = 'C:\\Users\\FlowUP\\Desktop\\video tiktok';
const defaultIaDir = () => process.env.MONTAGE_IA_DIR || path.join(ROOT, 'video-agent', 'tools', 'montage', 'ia-locale');
const exFile = d => path.join(d, 'exemples.jsonl');
const prefFile = d => path.join(d, 'preferences.json');
const NOT_VALUES = new Set(['t', 'a', 'vers', 'outil']);

function loadExamples(d) {
  let txt = '';
  try { txt = fs.readFileSync(exFile(d), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of txt.split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch {} }
  return out;
}

function saveAll(d, list) {
  fs.mkdirSync(d, { recursive: true });
  const tmp = exFile(d) + '.tmp';
  fs.writeFileSync(tmp, list.map(e => JSON.stringify(e)).join('\n') + (list.length ? '\n' : ''));
  fs.renameSync(tmp, exFile(d));
}

function addExample(d, ex) {
  fs.mkdirSync(d, { recursive: true });
  const id = 'ex_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const e = { id, date: new Date().toISOString(), verdict: null, raison: null, correction: null, verifie: true, ...ex };
  fs.appendFileSync(exFile(d), JSON.stringify(e) + '\n');
  return id;
}

function updateExample(d, id, patch) {
  const all = loadExamples(d);
  const e = all.find(x => x.id === id);
  if (!e) return null;
  Object.assign(e, patch);
  saveAll(d, all);
  return e;
}

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter(w => w.length >= 3);

function jaccard(a, b) {
  const A = new Set(norm(a)), B = new Set(norm(b));
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n);
}

function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}

const isCorrected = e => e.verdict === 'pas_bon' && e.correction;

function similar(d, { consigne, kind, vecteur }, n = 6) {
  const scored = loadExamples(d).map(e => {
    let s = cosine(vecteur, e.vecteur);
    if (s == null) s = jaccard(consigne, e.consigne);
    if (e.verifie === false) s *= 0.5;
    return { e, s, same: e.kind === kind };
  }).filter(x => x.s > 0);
  scored.sort((p, q) => (q.same - p.same) || (q.s - p.s));
  const pick = scored.slice(0, n).map(x => x.e);
  const corr = scored.filter(x => isCorrected(x.e)).slice(0, 2).map(x => x.e);
  for (const c of corr) {
    if (pick.includes(c)) continue;
    // remplace le dernier exemple non corrigé
    for (let i = pick.length - 1; i >= 0; i--) if (!isCorrected(pick[i])) { pick.splice(i, 1); break; }
    pick.push(c);
  }
  return pick;
}

function stats(d) {
  const all = loadExamples(d);
  const ia = all.filter(e => e.auteur === 'ia');
  const since = Date.now() - 30 * 86400e3;
  const recent = all.filter(e => Date.parse(e.date) >= since);
  const rIa = recent.filter(e => e.auteur === 'ia').length, rCl = recent.filter(e => e.auteur === 'claude').length;
  return {
    faites: ia.length, bons: ia.filter(e => e.verdict === 'bon').length, pasBons: ia.filter(e => e.verdict === 'pas_bon').length,
    autonomie: rIa + rCl ? Math.round(100 * rIa / (rIa + rCl)) : 0,
  };
}

function loadPrefs(d) {
  try { const j = JSON.parse(fs.readFileSync(prefFile(d), 'utf8')); return { preferences: j.preferences || [], effacees: j.effacees || [] }; }
  catch { return { preferences: [], effacees: [] }; }
}
function savePrefs(d, p) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(prefFile(d), JSON.stringify(p, null, 2)); }

const fmt = v => String(Math.round(v * 100) / 100).replace('.', ',');

function derivePreferences(d) {
  const groups = new Map();
  for (const e of loadExamples(d)) {
    if (!isCorrected(e) || e.auteur !== 'ia') continue;
    for (const op of e.ops || []) {
      const fix = (e.correction.ops || []).find(o => o.outil === op.outil);
      if (!fix) continue;
      for (const [k, v] of Object.entries(op)) {
        if (NOT_VALUES.has(k) || typeof v !== 'number' || typeof fix[k] !== 'number' || fix[k] === v) continue;
        const key = `${op.outil}.${k}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ id: e.id, ia: v, cl: fix[k], dir: Math.sign(fix[k] - v) });
      }
    }
  }
  const store = loadPrefs(d);
  const prefs = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    const dir = list[0].dir;
    if (!list.every(x => x.dir === dir)) continue;
    const id = `${key}.${dir > 0 ? 'plus' : 'moins'}`;
    if (store.effacees.includes(id)) continue;
    const [outil, param] = key.split('.');
    const ex = list[list.length - 1];
    prefs.push({ id, outil, param, texte: `Tom préfère plutôt un « ${param} » plus ${dir > 0 ? 'fort' : 'faible'} pour l'outil « ${outil} » (ex. ${fmt(ex.ia)} → ${fmt(ex.cl)}).`, appuis: list.map(x => x.id) });
  }
  savePrefs(d, { preferences: prefs, effacees: store.effacees });
  return prefs;
}

function listPreferences(d) { return loadPrefs(d).preferences; }

function deletePreference(d, id) {
  const p = loadPrefs(d);
  p.preferences = p.preferences.filter(x => x.id !== id);
  if (!p.effacees.includes(id)) p.effacees.push(id);
  savePrefs(d, p);
}

module.exports = { defaultIaDir, loadExamples, addExample, updateExample, similar, stats, derivePreferences, listPreferences, deletePreference, jaccard, cosine };
