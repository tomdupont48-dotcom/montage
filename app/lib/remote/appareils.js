// Appareils jumelés (téléphones) : code de jumelage à usage unique, jetons, révocation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CODE_MS = 10 * 60000;
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const load = file => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return { code: j.code || null, appareils: Array.isArray(j.appareils) ? j.appareils : [] }; } catch { return { code: null, appareils: [] }; } };
const save = (file, s) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(s, null, 2)); };

function newCode(file, { now = Date.now() } = {}) {
  const s = load(file);
  const code = crypto.randomBytes(12).toString('base64url');
  s.code = { hash: hash(code), expires: now + CODE_MS };
  save(file, s);
  return code;
}

function pair(file, code, nom = 'Téléphone') {
  const s = load(file);
  if (!s.code || s.code.hash !== hash(code) || Date.now() > s.code.expires) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  s.code = null;
  s.appareils.push({ id: crypto.randomUUID(), nom: String(nom).slice(0, 60), hash: hash(token), createdAt: new Date().toISOString(), lastSeen: null });
  save(file, s);
  return token;
}

const lastSeenWrite = new Map();
function check(file, token) {
  if (!token) return null;
  const s = load(file);
  const a = s.appareils.find(x => x.hash === hash(token));
  if (!a) return null;
  if (Date.now() - (lastSeenWrite.get(a.id) || 0) > 60000) { lastSeenWrite.set(a.id, Date.now()); a.lastSeen = new Date().toISOString(); save(file, s); }
  return a;
}

const list = file => load(file).appareils.map(({ hash: _h, ...a }) => a);
function revoke(file, id) {
  const s = load(file);
  const n = s.appareils.length;
  s.appareils = s.appareils.filter(a => a.id !== id);
  save(file, s);
  return s.appareils.length < n;
}

module.exports = { newCode, pair, check, list, revoke, CODE_MS };
