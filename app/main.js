// Process principal de l'appli Montage.
const { app, BrowserWindow, ipcMain, dialog, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const store = require('./lib/store');
const project = require('./lib/project');
const media = require('./lib/media');
const job = require('./lib/job');
const send = require('./lib/send');
const feedback = require('./lib/feedback');
const iaPanel = require('./lib/ia/panel');
const iaLib = require('./lib/ia/library');

protocol.registerSchemesAsPrivileged([
  { scheme: 'montage', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true } },
]);

const MIME = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };
const fileUrl = p => `montage://f/${encodeURIComponent(p)}`;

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

const stateFile = () => path.join(app.getPath('userData'), 'state.json');
const loadState = () => store.readJson(stateFile(), {});
const saveState = s => { fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); store.writeJson(stateFile(), { ...loadState(), ...s }); };

let win;

async function openProject(dir) {
  job.recoverStaleLock(dir);
  const scan = project.scanProject(dir);
  if (!project.listVersions(dir).length && scan.renders.length === 1 && !job.isRunning(dir)) {
    project.registerVersion(dir, scan.renders[0], []);
    project.setTrackedRender(dir, scan.renders[0]);
  }
  if (!job.isRunning(dir)) project.syncTracked(dir);
  saveState({ lastProject: dir });
  return {
    dir, name: path.basename(dir), scan,
    versions: project.listVersions(dir).map(v => ({ ...v, url: fileUrl(v.file) })),
    tracked: project.trackedRender(dir),
    notes: store.loadNotes(dir),
    words: project.loadWords(dir),
    claudeFound: !!job.findClaude(),
    running: job.isRunning(dir),
  };
}

function registerIpc() {
  ipcMain.handle('choose-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choisir le dossier du projet', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('last-project', () => {
    const p = loadState().lastProject;
    return p && fs.existsSync(p) ? p : null;
  });
  ipcMain.handle('open-project', (_e, dir) => openProject(dir));
  ipcMain.handle('choose-render', (_e, dir, file) => {
    project.registerVersion(dir, file, []);
    project.setTrackedRender(dir, file);
    return openProject(dir);
  });
  ipcMain.handle('get-media', async (_e, dir, file) => {
    const info = await media.probe(file);
    const proxy = await media.ensureProxy(dir, file);
    const [thumbs, waveform] = await Promise.all([media.ensureThumbs(dir, file), media.ensureWaveform(dir, file)]);
    return { proxyUrl: fileUrl(proxy), probe: info, thumbs: { ...thumbs, url: fileUrl(thumbs.sprite) }, waveform };
  });
  ipcMain.handle('rush-thumb', async (_e, dir, file) => {
    const info = await media.probe(file);
    const t = await media.ensureThumbs(dir, file, { every: Math.max(0.5, info.duration) });
    return { duration: info.duration, url: fileUrl(t.sprite), w: t.w, h: t.h };
  });
  ipcMain.handle('add-note', (_e, dir, note) => store.addNote(dir, note));
  ipcMain.handle('update-note', (_e, dir, id, patch) => store.updateNote(dir, id, patch));
  ipcMain.handle('delete-note', (_e, dir, id) => store.deleteNote(dir, id));
  ipcMain.handle('list-notes', (_e, dir) => store.loadNotes(dir));
  ipcMain.handle('start-job', (_e, dir, opts = {}) => {
    const { done } = send.startSend(dir, { rushes: opts.rushes || null, onLog: s => win && win.webContents.send('job-log', dir, s) });
    done.then(r => win && win.webContents.send('job-done', dir, r));
    return true;
  });
  ipcMain.handle('stop-job', (_e, dir) => job.stopJob(dir));
  ipcMain.handle('note-verdict', (_e, dir, id, v) => feedback.setVerdict(dir, id, v));
  ipcMain.handle('ia-status', () => iaPanel.iaStatus());
  ipcMain.handle('ia-settings-get', () => iaPanel.loadSettings(iaLib.defaultIaDir()));
  ipcMain.handle('ia-settings-set', (_e, patch) => iaPanel.saveSettings(iaLib.defaultIaDir(), patch));
  ipcMain.handle('ia-tools', () => iaPanel.iaTools());
  ipcMain.handle('ia-preferences', () => iaLib.listPreferences(iaLib.defaultIaDir()));
  ipcMain.handle('ia-delete-preference', (_e, id) => iaLib.deletePreference(iaLib.defaultIaDir(), id));
  const iaChat = require('./lib/ia/chat');
  const iaMem = require('./lib/ia/memoire');
  ipcMain.handle('ia-chat', (_e, projectDir, o) => iaChat.chat({ projectDir, iaDir: iaLib.defaultIaDir(), settings: iaPanel.loadSettings(iaLib.defaultIaDir()), ...o }));
  ipcMain.handle('ia-chat-history', (_e, projectDir) => iaChat.loadHistory(projectDir));
  ipcMain.handle('ia-chat-claude', (_e, projectDir, o) => iaChat.versClaude(projectDir, o));
  ipcMain.handle('ia-memoire-list', () => iaMem.listMemoire(iaLib.defaultIaDir()));
  ipcMain.handle('ia-memoire-save', (_e, m) => iaMem.saveMemoire(iaLib.defaultIaDir(), m));
  ipcMain.handle('ia-memoire-delete', (_e, name) => iaMem.deleteMemoire(iaLib.defaultIaDir(), name));
  ipcMain.handle('ia-pull-model', async () => {
    try { await iaPanel.pullModels(undefined, p => win && win.webContents.send('ia-pull-progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('open-log', (_e, p) => shell.openPath(p));
  ipcMain.handle('reveal', (_e, p) => shell.showItemInFolder(p));
}

if (process.env.MONTAGE_USERDATA) app.setPath('userData', process.env.MONTAGE_USERDATA);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => job.stopAll());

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
