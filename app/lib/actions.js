// Toutes les actions de l'appli, une seule table : la fenêtre du PC (IPC) et le téléphone les appellent pareil.
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const project = require('./project');
const media = require('./media');
const job = require('./job');
const send = require('./send');
const feedback = require('./feedback');
const iaPanel = require('./ia/panel');
const iaLib = require('./ia/library');
const iaChat = require('./ia/chat');
const iaMem = require('./ia/memoire');
const uploads = require('./remote/uploads');

const fileUrl = p => `montage://f/${encodeURIComponent(p)}`;

// pc = { userData, chooseFolder(), openPath(p), showItemInFolder(p) } ; emit(type, ...args) prévient la fenêtre et les téléphones.
function createActions({ userData, pc = {}, emit = () => {}, editsRoot = uploads.EDITS_ROOT }) {
  const stateFile = path.join(userData, 'state.json');
  const loadState = () => store.readJson(stateFile, {});
  const saveState = s => { fs.mkdirSync(path.dirname(stateFile), { recursive: true }); store.writeJson(stateFile, { ...loadState(), ...s }); };
  const ia = () => iaLib.defaultIaDir();

  function remember(dir) {
    const recents = [dir, ...(loadState().recents || []).filter(d => d !== dir)].slice(0, 15);
    saveState({ lastProject: dir, recents });
  }

  async function openProject(dir) {
    job.recoverStaleLock(dir);
    const scan = project.scanProject(dir);
    if (!project.listVersions(dir).length && scan.renders.length === 1 && !job.isRunning(dir)) {
      project.registerVersion(dir, scan.renders[0], []);
      project.setTrackedRender(dir, scan.renders[0]);
    }
    if (!job.isRunning(dir)) project.syncTracked(dir);
    remember(dir);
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

  const recents = () => {
    const st = loadState();
    const list = st.recents || (st.lastProject ? [st.lastProject] : []);
    return list.filter(d => fs.existsSync(d)).map(dir => ({ dir, name: path.basename(dir), running: job.isRunning(dir) }));
  };

  const changed = (dir, v) => { emit('notes-changed', dir); return v; };
  return {
    'choose-folder': () => pc.chooseFolder ? pc.chooseFolder() : null,
    // Nouveau montage depuis le PC : les vidéos choisies sont COPIÉES dans video-agent/edits/<nom> (originaux jamais touchés).
    'choose-videos': () => pc.chooseVideos ? pc.chooseVideos() : null,
    'new-project': async (nom, files) => {
      const list = (files || []).filter(f => uploads.VIDEO.has(path.extname(String(f)).toLowerCase()));
      if (!list.length || list.length !== (files || []).length) throw new Error('Choisis une ou plusieurs vidéos (.mp4, .mov, .m4v).');
      const dir = uploads.createProject(editsRoot, nom);
      try {
        for (const f of list) await fs.promises.copyFile(f, uploads.freePath(dir, uploads.cleanFilename(path.basename(f))), fs.constants.COPYFILE_EXCL);
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });   // dossier tout neuf, il ne contient que nos copies
        throw new Error(`La copie de tes vidéos n'a pas marché (${e.code || e.message}).`);
      }
      remember(dir);
      return dir;
    },
    // Exporter une version : copie du fichier où Tom veut (la version reste dans le projet).
    'export-version': async (dir, n) => {
      const v = project.listVersions(dir).find(x => x.n === Number(n));
      if (!v) throw new Error('Cette version n’existe pas.');
      const dest = pc.saveFile ? await pc.saveFile(`${path.basename(dir)} v${v.n}.mp4`) : null;
      if (!dest) return null;
      // Jamais dans un projet : on n'écrase ni un rush ni une version, même si on a confirmé « Remplacer ».
      const dans = (f, d) => { const r = path.relative(path.resolve(d).toLowerCase(), path.resolve(f).toLowerCase()); return r && !r.startsWith('..') && !path.isAbsolute(r); };
      if ([editsRoot, dir, ...recents().map(r => r.dir)].some(d => d && dans(dest, d))) throw new Error('Choisis un endroit hors des dossiers de projet (par exemple Vidéos ou le Bureau).');
      await fs.promises.copyFile(v.file, dest);
      if (pc.showItemInFolder) pc.showItemInFolder(dest);
      return dest;
    },
    'last-project': () => { const p = loadState().lastProject; return p && fs.existsSync(p) ? p : null; },
    'list-recents': recents,
    'open-project': dir => openProject(dir),
    'choose-render': (dir, file) => { project.registerVersion(dir, file, []); project.setTrackedRender(dir, file); return openProject(dir); },
    'get-media': async (dir, file) => {
      const info = await media.probe(file);
      const proxy = await media.ensureProxy(dir, file);
      const [thumbs, waveform] = await Promise.all([media.ensureThumbs(dir, file), media.ensureWaveform(dir, file)]);
      return { proxyUrl: fileUrl(proxy), probe: info, thumbs: { ...thumbs, url: fileUrl(thumbs.sprite) }, waveform };
    },
    'rush-thumb': async (dir, file) => {
      const info = await media.probe(file);
      const t = await media.ensureThumbs(dir, file, { every: Math.max(0.5, info.duration) });
      return { duration: info.duration, url: fileUrl(t.sprite), w: t.w, h: t.h };
    },
    'add-note': (dir, note) => changed(dir, store.addNote(dir, note)),
    'update-note': (dir, id, patch) => changed(dir, store.updateNote(dir, id, patch)),
    'delete-note': (dir, id) => changed(dir, store.deleteNote(dir, id)),
    'list-notes': dir => store.loadNotes(dir),
    'start-job': (dir, opts = {}) => {
      const { done } = send.startSend(dir, { rushes: opts.rushes || null, onLog: s => emit('job-log', dir, s) });
      done.then(r => emit('job-done', dir, r));
      emit('job-start', dir);
      return true;
    },
    'stop-job': dir => job.stopJob(dir),
    'note-verdict': (dir, id, v) => changed(dir, feedback.setVerdict(dir, id, v)),
    'ia-status': () => iaPanel.iaStatus(),
    'ia-settings-get': () => iaPanel.loadSettings(ia()),
    'ia-settings-set': patch => iaPanel.saveSettings(ia(), patch),
    'ia-tools': () => iaPanel.iaTools(),
    'ia-preferences': () => iaLib.listPreferences(ia()),
    'ia-delete-preference': id => iaLib.deletePreference(ia(), id),
    'ia-chat': async (projectDir, o) => { const r = await iaChat.chat({ projectDir, iaDir: ia(), settings: iaPanel.loadSettings(ia()), ...o }); if (r.notes && r.notes.length) emit('notes-changed', projectDir); return r; },
    'ia-chat-history': projectDir => iaChat.loadHistory(projectDir),
    'ia-chat-claude': (projectDir, o) => changed(projectDir, iaChat.versClaude(projectDir, o)),
    'ia-memoire-list': () => iaMem.listMemoire(ia()),
    'ia-memoire-save': m => iaMem.saveMemoire(ia(), m),
    'ia-memoire-delete': name => iaMem.deleteMemoire(ia(), name),
    'ia-pull-model': async () => {
      try { await iaPanel.pullModels(undefined, p => emit('ia-pull-progress', p)); return { ok: true }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    'open-log': p => pc.openPath && pc.openPath(p),
    'reveal': p => pc.showItemInFolder && pc.showItemInFolder(p),
    // Interne : pour le serveur du téléphone.
    _recentDirs: () => recents().map(r => r.dir),
    _remember: dir => remember(dir),
    _state: loadState, _saveState: saveState,
  };
}

module.exports = { createActions, fileUrl };
