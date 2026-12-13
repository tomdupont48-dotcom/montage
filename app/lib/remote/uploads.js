// Vidéos envoyées depuis le téléphone : par morceaux, avec reprise, rangées seulement à la fin.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VIDEO = new Set(['.mp4', '.mov', '.m4v']);   // ce que le projet reconnaît comme rush
const MAX = 50 * 1024 ** 3;
const MAX_CHUNK = 64 * 1024 ** 2;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

function cleanFilename(name) {
  let base = path.basename(String(name || '').replace(/\\/g, '/'));
  base = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  const ext = path.extname(base);
  let stem = base.slice(0, base.length - ext.length).slice(0, 80) || 'video';
  if (RESERVED.test(stem)) stem = 'video-' + stem;
  return stem + ext;
}

function freePath(dir, filename) {
  const ext = path.extname(filename), stem = filename.slice(0, filename.length - ext.length);
  let p = path.join(dir, filename), i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${stem}-${i++}${ext}`);
  return p;
}

function slugProject(nom) {
  return String(nom || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'montage';
}

function createProject(root, nom) {
  fs.mkdirSync(root, { recursive: true });
  const base = slugProject(nom);
  let dir = path.join(root, base), i = 2;
  while (fs.existsSync(dir)) dir = path.join(root, `${base}-${i++}`);
  fs.mkdirSync(dir);
  return dir;
}

function createUploads(staging) {
  fs.mkdirSync(staging, { recursive: true });
  const meta = id => {
    if (!/^[a-f0-9]{32}$/.test(String(id))) return null;
    try { return JSON.parse(fs.readFileSync(path.join(staging, id + '.json'), 'utf8')); } catch { return null; }
  };
  const part = id => path.join(staging, id + '.part');
  const size = id => { try { return fs.statSync(part(id)).size; } catch { return 0; } };
  const err = (msg, code, extra = {}) => Object.assign(new Error(msg), { code }, extra);

  function begin({ filename, size: total, dest }) {
    menage();
    const name = cleanFilename(filename);
    if (!VIDEO.has(path.extname(name).toLowerCase())) throw err("Ce n'est pas une vidéo.", 400);
    if (!(Number(total) > 0 && Number(total) <= MAX)) throw err('Taille de fichier invalide.', 400);
    const id = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(path.join(staging, id + '.json'), JSON.stringify({ filename: name, size: Number(total), dest, createdAt: new Date().toISOString() }));
    fs.writeFileSync(part(id), '');
    return { id, offset: 0 };
  }

  function status(id) {
    const m = meta(id);
    if (!m) throw err('Envoi inconnu.', 404);
    return { offset: size(id), size: m.size };
  }

  // Un seul envoi à la fois par fichier : un nouveau morceau (le téléphone a changé de réseau) coupe l'ancien,
  // qui est d'abord remis à sa position de départ, puis seulement on vérifie la position.
  const active = new Map();
  async function append(id, offset, readable) {
    while (active.has(id)) { const a = active.get(id); a.abort(); await a.done; }
    let release;
    const slot = { abort: () => {}, done: new Promise(r => { release = r; }) };
    active.set(id, slot);
    try { return await appendOne(id, offset, readable, slot); }
    finally { if (active.get(id) === slot) active.delete(id); release(); }
  }
  function appendOne(id, offset, readable, slot) {
    return new Promise((resolve, reject) => {
      const m = meta(id);
      if (!m) { readable.resume(); return reject(err('Envoi inconnu.', 404)); }
      const cur = size(id);
      if (Number(offset) !== cur) { readable.resume(); return reject(err('Mauvaise position.', 409, { offset: cur })); }
      let written = 0, failed = false;
      const out = fs.createWriteStream(part(id), { flags: 'a' });
      const fail = e => {
        if (failed) return; failed = true;
        readable.unpipe(out); readable.resume(); if (readable.destroy) readable.destroy();
        // On coupe ce qui a été écrit à moitié, une fois le fichier vraiment fermé.
        out.once('close', () => { try { fs.truncateSync(part(id), cur); } catch {} reject(e); });
        out.destroy();
      };
      slot.abort = () => fail(err('Remplacé par un envoi plus récent.', 409, { offset: cur }));
      readable.on('data', c => {
        written += c.length;
        if (cur + written > m.size) fail(err('Envoi trop long : plus d’octets que prévu.', 400));
        else if (written > MAX_CHUNK) fail(err('Morceau trop gros.', 400));
      });
      readable.on('error', () => fail(err('Envoi coupé.', 499)));
      readable.on('aborted', () => fail(err('Envoi coupé.', 499)));
      out.on('error', fail);
      out.on('finish', () => { if (!failed) resolve(size(id)); });
      readable.pipe(out);
    });
  }

  function finish(id) {
    const m = meta(id);
    if (!m) throw err('Envoi inconnu.', 404);
    if (active.has(id)) throw err('Envoi encore en cours.', 409, { offset: size(id) });
    if (size(id) !== m.size) throw err('Envoi incomplet.', 409, { offset: size(id) });
    fs.mkdirSync(m.dest, { recursive: true });
    const target = freePath(m.dest, m.filename);
    try { fs.renameSync(part(id), target); }
    catch (e) { if (e.code !== 'EXDEV') throw e; fs.copyFileSync(part(id), target); fs.rmSync(part(id)); }
    fs.rmSync(path.join(staging, id + '.json'), { force: true });
    return target;
  }

  // Envois abandonnés depuis plus de 3 jours : on fait le ménage.
  function menage() {
    try {
      for (const f of fs.readdirSync(staging)) {
        const p = path.join(staging, f);
        if (!active.has(f.split('.')[0]) && Date.now() - fs.statSync(p).mtimeMs > 3 * 86400000) fs.rmSync(p, { force: true });
      }
    } catch {}
  }
  menage();

  return { begin, status, append, finish };
}

const EDITS_ROOT = process.env.MONTAGE_EDITS_ROOT || 'C:\\Users\\FlowUP\\Desktop\\video tiktok\\video-agent\\edits';

module.exports = { createUploads, createProject, cleanFilename, freePath, VIDEO, EDITS_ROOT };
