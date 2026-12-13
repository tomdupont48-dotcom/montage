// Panneau « Téléphone » côté PC : allumer le serveur, QR code de jumelage, appareils.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createUploads, createProject } = require('./uploads');
const appareils = require('./appareils');
const { startRemote } = require('./server');

const PORT = Number(process.env.MONTAGE_TEL_PORT) || 47800;

// Adresses du PC : Tailscale (100.64.0.0/10) d'abord — marche chez Tom et dehors —, puis le Wi-Fi.
function addresses() {
  const out = [];
  for (const [nom, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const [x, y] = a.address.split('.').map(Number);
      if (x === 100 && y >= 64 && y <= 127) out.push({ ip: a.address, type: 'tailscale', nom });
      else if (x === 192 && y === 168 || x === 10 || x === 172 && y >= 16 && y <= 31) out.push({ ip: a.address, type: 'wifi', nom });
    }
  }
  return out.sort((a, b) => (a.type === 'tailscale' ? 0 : 1) - (b.type === 'tailscale' ? 0 : 1));
}

function inside(file, dirs) {
  if (/^[\\/]{2}/.test(String(file))) return false;   // chemin réseau (\\machine\…) : jamais (fuite de l'identifiant Windows)
  let real;
  try { real = fs.realpathSync(file); } catch { return false; }
  return dirs.some(d => { try { const r = path.relative(fs.realpathSync(d), real); return r && !r.startsWith('..') && !path.isAbsolute(r); } catch { return false; } });
}

// Ce que le téléphone a le droit de faire : une liste fermée, toujours sur un projet récent.
const EDITS_ROOT = process.env.MONTAGE_EDITS_ROOT || 'C:\\Users\\FlowUP\\Desktop\\video tiktok\\video-agent\\edits';

function phoneActions(actions, { editsRoot, uploads, lan = () => [] } = {}) {
  const recent = dir => { if (!actions._recentDirs().some(d => path.resolve(d) === path.resolve(String(dir)))) throw new Error("Ce projet n'est pas dans les projets récents du PC."); return dir; };
  const fichier = (dir, f) => { if (!inside(f, [dir])) throw new Error('Ce fichier ne fait pas partie du projet.'); return f; };
  const d = name => (dir, ...a) => actions[name](recent(dir), ...a);
  return {
    'list-recents': () => actions['list-recents'](),
    'open-project': d('open-project'),
    'choose-render': (dir, f) => actions['choose-render'](recent(dir), fichier(dir, f)),
    'get-media': (dir, f) => actions['get-media'](recent(dir), fichier(dir, f)),
    'add-note': d('add-note'), 'update-note': d('update-note'), 'delete-note': d('delete-note'), 'list-notes': d('list-notes'),
    'start-job': dir => actions['start-job'](recent(dir), {}),
    'stop-job': d('stop-job'),
    'note-verdict': d('note-verdict'),
    'ia-status': () => actions['ia-status'](),
    'ia-chat': (dir, o = {}) => actions['ia-chat'](recent(dir), { message: o.message, tVideo: o.tVideo, version: o.version, duration: o.duration }),
    'ia-chat-history': d('ia-chat-history'),
    'ia-chat-claude': d('ia-chat-claude'),
    'ia-memoire-list': () => actions['ia-memoire-list'](),
    // Vidéos envoyées depuis le téléphone
    'create-project': nom => { const dir = createProject(editsRoot, nom); actions._remember(dir); return dir; },
    'upload-begin': ({ dir, filename, size, mode } = {}) => {
      recent(dir);
      return uploads.begin({ filename, size, dest: mode === 'ajout' ? path.join(dir, 'rushes') : dir });
    },
    'upload-status': id => uploads.status(id),
    'adresses-wifi': () => lan(),
    'upload-finish': id => uploads.finish(id),
  };
}

function register({ ipcMain, actions, userData, setRemote }) {
  const file = path.join(userData, 'telephone.json');
  const uploads = createUploads(path.join(userData, 'envois'));
  let remote = null, error = null;
  const settings = () => ({ actif: false, ...(actions._state().telephone || {}) });

  async function start() {
    if (remote) return;
    try {
      remote = await startRemote({ port: PORT, actions: phoneActions(actions, { editsRoot: EDITS_ROOT, uploads, lan: () => addresses().filter(a => a.type === 'wifi').map(a => ({ ip: a.ip, port: PORT })) }), uploads, appareilsFile: file, allowFile: p => inside(p, actions._recentDirs()), staticDir: path.join(__dirname, '..', '..', 'mobile') });
      error = null;
    } catch (e) { remote = null; error = e.message; }
    setRemote(remote, error);
  }
  async function stop() { if (remote) await remote.close(); remote = null; setRemote(null, null); }

  async function status() {
    const s = settings();
    return { actif: s.actif, enMarche: !!remote, erreur: error, port: PORT, adresses: addresses(), appareils: appareils.list(file) };
  }

  ipcMain.handle('tel-status', status);
  ipcMain.handle('tel-set', async (_e, actif) => {
    actions._saveState({ telephone: { ...settings(), actif: !!actif } });
    if (actif) await start(); else await stop();
    return status();
  });
  ipcMain.handle('tel-new-code', async (_e, ip) => {
    if (!remote) await start();
    if (!remote) return { erreur: error };
    const a = addresses();
    const host = ip || (a[0] && a[0].ip) || '127.0.0.1';
    const url = `http://${host}:${PORT}/p/${appareils.newCode(file)}`;
    const qr = await require('qrcode').toDataURL(url, { margin: 1, width: 280, color: { dark: '#2d2b28', light: '#fffdf9' } });
    return { url, qr, expireDans: appareils.CODE_MS / 60000 };
  });
  ipcMain.handle('tel-revoke', (_e, id) => { appareils.revoke(file, id); if (remote) remote.kick(); return status(); });

  if (settings().actif) start();
}

module.exports = { register, addresses, inside, phoneActions };
