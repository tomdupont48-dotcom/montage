// Process principal de l'appli Montage.
const { app, BrowserWindow, ipcMain, dialog, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const job = require('./lib/job');
const { createActions } = require('./lib/actions');
const telephone = require('./lib/remote/telephone');

protocol.registerSchemesAsPrivileged([
  { scheme: 'montage', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true } },
]);

const MIME = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };

// Sert les fichiers locaux, avec les requêtes Range pour pouvoir parcourir la vidéo.
function serveFile(request) {
  const p = decodeURIComponent(new URL(request.url).pathname.slice(1));
  let st;
  try { st = fs.statSync(p); } catch { return new Response('introuvable', { status: 404 }); }
  const type = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m[1] ? Number(m[1]) : 0;
    let end = m[2] ? Number(m[2]) : st.size - 1;
    if (!m[1] && m[2]) { start = st.size - Number(m[2]); end = st.size - 1; }
    end = Math.min(end, st.size - 1);
    if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(p, { start, end })), {
      status: 206,
      headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes' },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(p)), { headers: { 'Content-Type': type, 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes' } });
}

let win, actions, remote = null, remoteError = null;
const emit = (type, ...args) => {
  if (win && !win.isDestroyed()) win.webContents.send(type, ...args);
  if (remote) remote.broadcast(type, ...args);
};

function registerIpc() {
  actions = createActions({
    userData: app.getPath('userData'), emit,
    pc: {
      chooseFolder: async () => { const r = await dialog.showOpenDialog(win, { title: 'Choisir le dossier du projet', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; },
      chooseVideos: async () => { const r = await dialog.showOpenDialog(win, { title: 'Choisir les vidéos du nouveau montage', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Vidéos', extensions: ['mp4', 'mov', 'm4v', 'MP4', 'MOV'] }] }); return r.canceled ? null : r.filePaths; },
      saveFile: async def => { const r = await dialog.showSaveDialog(win, { title: 'Exporter la vidéo', defaultPath: path.join(app.getPath('videos'), def), filters: [{ name: 'Vidéo MP4', extensions: ['mp4'] }] }); return r.canceled ? null : r.filePath; },
      openPath: p => shell.openPath(p), showItemInFolder: p => shell.showItemInFolder(p),
    },
  });
  for (const [name, fn] of Object.entries(actions)) if (!name.startsWith('_')) ipcMain.handle(name, (_e, ...a) => fn(...a));
  telephone.register({ ipcMain, actions, userData: app.getPath('userData'), setRemote: (r, e) => { remote = r; remoteError = e; } });
}

if (process.env.MONTAGE_USERDATA) app.setPath('userData', process.env.MONTAGE_USERDATA);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { job.stopAll(); if (remote) remote.close(); });

app.whenReady().then(() => {
  protocol.handle('montage', serveFile);
  registerIpc();
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1000, minHeight: 640,
    title: 'Montage', backgroundColor: '#f6f3ee', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
});

app.on('window-all-closed', () => app.quit());
