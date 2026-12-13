// Chef d'orchestre de l'interface.
const api = window.montage;
const player = $('player');
const timeline = createTimeline($('timeline'));
let project = null, current = null, running = false, media = null, logBuf = '', chatPending = null;

const iaPanel = createIaPanel({ onChange: () => refreshUi() });
const telPanel = createTelPanel();

const chat = createChat({
  getProject: () => project,
  getVersion: () => current ? current.n : null,
  getTime: () => current ? player.currentTime : null,
  getDuration: () => media ? media.probe.duration : null,
  onNotes: async () => {
    await refreshNotes();
    if (running) { chatPending = project.dir; return 'attente'; }
    if (project.notes.some(n => n.state === 'a_faire')) await startJob({});
    return 'lance';
  },
  onMemoire: () => iaPanel.refresh(),
});
function showTab(name) {
  $('tab-notes').classList.toggle('on', name === 'notes'); $('tab-chat').classList.toggle('on', name === 'chat');
  $('pane-notes').hidden = name !== 'notes'; $('pane-chat').hidden = name !== 'chat';
  if (name === 'chat') { chat.where(); $('chat-text').focus(); }
}
$('tab-notes').addEventListener('click', () => showTab('notes'));
$('tab-chat').addEventListener('click', () => showTab('chat'));

const notesPanel = createNotesPanel({
  onChange: async (reload = true) => { timeline.setSelection(null); if (reload) await refreshNotes(); },
  onSeekNote: n => { if (n.start != null && current) seek(n.start); timeline.setNotes(project.notes, n.id); },
});

// ---------- projet ----------
async function openDir(dir) {
  if (!dir) return;
  project = await api.openProject(dir);
  running = project.running;
  $('welcome').hidden = true; $('workspace').hidden = false;
  $('project-name').textContent = project.name;
  $('claude-missing').hidden = project.claudeFound;
  renderFiles();
  renderVersions();
  await showMain();
  refreshUi();
  await chat.load();
}

async function reopen(selectLast = false) {
  const keep = current && current.n;
  project = await api.openProject(project.dir);
  running = project.running;
  renderVersions();
  const v = selectLast ? project.versions[project.versions.length - 1] : project.versions.find(x => x.n === keep);
  await showMain(v);
  refreshUi();
}

async function showMain(version) {
  $('chooser').hidden = true; $('first-edit').hidden = true; $('editor').hidden = true;
  if (!project.versions.length) {
    current = null;
    if (project.scan.renders.length > 1) {
      showChooser(project, async file => { project = await api.chooseRender(project.dir, file); renderVersions(); await showMain(); refreshUi(); });
    } else {
      showFirstEdit(project, { running, onSend: sendFirst });
    }
    return;
  }
  $('editor').hidden = false;
  await loadVersion(version || project.versions[project.versions.length - 1]);
}

async function loadVersion(v) {
  const keepTime = current ? player.currentTime : 0;
  current = v;
  $('version-select').value = String(v.n);
  $('player-loading').hidden = false;
  try {
    media = await api.getMedia(project.dir, v.file);
  } catch (e) {
    $('player-loading').textContent = 'Impossible de lire cette vidéo : ' + e.message;
    return;
  }
  $('player-loading').hidden = true;
  player.src = media.proxyUrl;
  player.addEventListener('loadedmetadata', () => { player.currentTime = Math.min(keepTime, player.duration || 0); }, { once: true });
  timeline.setMedia({ duration: media.probe.duration, fps: media.probe.fps, thumbs: media.thumbs, waveform: media.waveform, words: project.words });
  timeline.setNotes(project.notes, notesPanel.selected);
  updateTime();
}

function renderVersions() {
  const sel = $('version-select');
  sel.replaceChildren(...project.versions.slice().reverse().map(v =>
    el('option', { value: v.n }, `v${v.n} · ${new Date(v.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`)));
  sel.hidden = !project.versions.length;
  $('btn-export').hidden = !project.versions.length;
  if (current) sel.value = String(current.n);
}

function renderFiles() {
  const box = $('files-list');
  const rel = f => f.slice(project.dir.length + 1);
  const groups = [['Vidéos montées', project.scan.renders], ['Rushes', project.scan.rushes], ['Images', project.scan.images], ['Sons', project.scan.sounds]];
  box.replaceChildren(...groups.filter(([, l]) => l.length).flatMap(([title, l]) => [
    el('div', { class: 'file-group' }, `${title} (${l.length})`),
    ...l.map(f => el('div', { class: 'file', title: f + '\n(clic : montrer dans l\'Explorateur)', onclick: () => api.reveal(f) }, rel(f))),
  ]));
  if (!box.children.length) box.append(el('div', { class: 'empty' }, 'Dossier vide.'));
}

async function refreshNotes() {
  project.notes = await api.listNotes(project.dir);
  refreshUi();
}

function refreshUi() {
  const todo = project ? project.notes.filter(n => n.state === 'a_faire').length : 0;
  const questions = project ? project.notes.filter(n => n.state === 'question').length : 0;
  notesPanel.set(project && project.dir, project ? project.notes : [], running);
  if (current) timeline.setNotes(project.notes, notesPanel.selected);
  const send = $('btn-send');
  send.textContent = todo ? `Envoyer (${todo})` : 'Envoyer';
  send.title = iaPanel.ready ? "L'IA locale passe d'abord, Claude fait le reste" : 'Tout part chez Claude';
  send.disabled = running || !todo || (!project.claudeFound && !iaPanel.ready);
  send.hidden = !current; // en mode « premier montage », le bouton est dans la page
  $('btn-stop').hidden = !running;
  $('job-banner').hidden = !running;
  $('status').textContent = running ? '' : questions ? `${questions} question${questions > 1 ? 's' : ''} de Claude` : '';
  if (project && !current && !$('first-edit').hidden) showFirstEdit(project, { running, onSend: sendFirst });
}

// ---------- envoi à Claude ----------
async function startJob(opts) {
  logBuf = ''; $('job-log').textContent = ''; $('job-text').textContent = 'Travail en cours…';
  running = true;   // avant l'appel : l'événement « travail lancé » ne doit pas se croire venu du téléphone
  try {
    await api.startJob(project.dir, opts);
  } catch (e) {
    running = false;
    alert('Impossible de lancer le travail : ' + e.message.replace(/^.*Error: /, ''));
  }
  await refreshNotes();
}

async function sendFirst({ text, rushes }) {
  if (text) await api.addNote(project.dir, { version: null, start: null, end: null, text });
  await startJob({ rushes });
}

$('btn-send').addEventListener('click', () => startJob({}));
$('btn-stop').addEventListener('click', async () => {
  if (!confirm('Arrêter le travail en cours ? Les notes repasseront en « à faire ».')) return;
  await api.stopJob(project.dir);
});
$('btn-log').addEventListener('click', () => { $('job-log').hidden = !$('job-log').hidden; });

// Traduit la sortie « stream-json » de Claude en lignes lisibles.
function readable(line) {
  try {
    const j = JSON.parse(line);
    if (j.type === 'assistant' && j.message) {
      return j.message.content.map(c => c.type === 'text' ? c.text : c.type === 'tool_use'
        ? `→ ${c.name}${c.input && (c.input.description || c.input.command || c.input.file_path) ? ' : ' + (c.input.description || c.input.command || c.input.file_path) : ''}`
        : null).filter(Boolean).join('\n');
    }
    if (j.type === 'result') return `Terminé (${Math.round((j.duration_ms || 0) / 1000)} s).`;
    return null;
  } catch { return line.trim() || null; }
}

api.onJobLog((dir, s) => {
  if (!project || dir !== project.dir) return;
  logBuf += s;
  const lines = logBuf.split('\n'); logBuf = lines.pop();
  for (const l of lines) {
    const r = readable(l);
    if (!r) continue;
    const pre = $('job-log');
    pre.textContent = (pre.textContent + r + '\n').slice(-20000);
    pre.scrollTop = pre.scrollHeight;
    const last = r.split('\n').filter(Boolean).pop();
    if (last) $('job-text').textContent = 'En cours… ' + (last.length > 110 ? last.slice(0, 110) + '…' : last);
  }
});

// Le téléphone (ou la conversation) a changé les notes / lancé un travail : on suit.
api.onNotesChanged(async dir => { if (project && dir === project.dir && !notesPanel.composing) await refreshNotes(); });
api.onJobStart(async dir => { if (project && dir === project.dir && !running) { running = true; $('job-log').textContent = ''; $('job-text').textContent = 'Travail en cours (lancé depuis le téléphone)…'; await refreshNotes(); } });

api.onJobDone(async (dir, r) => {
  if (!project || dir !== project.dir) return;
  running = false;
  await iaPanel.refresh();
  await reopen(!!r.version);
  if (r.version) $('status').textContent = `Nouvelle version : v${r.version.n}`;
  else if (r.stopped) $('status').textContent = 'Arrêté.';
  else if (!r.ok) $('status').textContent = 'Échec : voir les notes en rouge.';
  // Des notes posées par la conversation pendant ce travail : elles partent maintenant (pas après un « Arrêter »).
  if (chatPending === dir && !r.stopped && project.notes.some(n => n.state === 'a_faire')) { chatPending = null; await startJob({}); }
  else if (chatPending === dir) chatPending = null;
});

// ---------- lecture ----------
function seek(t) { player.currentTime = t; timeline.setTime(t); updateTime(); }
function updateTime() {
  const d = media ? media.probe.duration : 0;
  $('time').textContent = `${fmtTime(player.currentTime || 0)} / ${fmtTime(d)}`;
  $('btn-play').textContent = player.paused ? '▶' : '❚❚';
}
function tick() {
  if (!player.paused) { timeline.setTime(player.currentTime); updateTime(); }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
player.addEventListener('play', updateTime);
player.addEventListener('pause', updateTime);
player.addEventListener('seeked', () => { timeline.setTime(player.currentTime, false); updateTime(); chat.where(); });
player.addEventListener('pause', () => chat.where());
player.addEventListener('click', () => (player.paused ? player.play() : player.pause()));
$('btn-play').addEventListener('click', () => (player.paused ? player.play() : player.pause()));

timeline.on('seek', t => { player.currentTime = t; updateTime(); });
timeline.on('select', s => { player.pause(); notesPanel.openComposer({ version: current.n, start: s.start, end: s.end }); });
timeline.on('noteclick', n => { notesPanel.select(n.id); seek(n.start); timeline.setNotes(project.notes, n.id); });

$('btn-zoom-in').addEventListener('click', () => timeline.zoom(1.6));
$('btn-zoom-out').addEventListener('click', () => timeline.zoom(1 / 1.6));
$('btn-zoom-fit').addEventListener('click', () => timeline.fit());
$('version-select').addEventListener('change', e => loadVersion(project.versions.find(v => v.n === Number(e.target.value))));
$('btn-general').addEventListener('click', () => { if (project) notesPanel.openComposer({ version: current ? current.n : null, start: null, end: null }); });
$('btn-files-toggle').addEventListener('click', () => {
  const f = $('files'); f.classList.toggle('collapsed');
  $('btn-files-toggle').textContent = f.classList.contains('collapsed') ? '›' : '‹';
});

document.addEventListener('keydown', e => {
  if (!current || ['TEXTAREA', 'INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
  const fr = 1 / (media && media.probe.fps || 30);
  if (e.code === 'Space') { e.preventDefault(); player.paused ? player.play() : player.pause(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); player.pause(); seek(Math.min(player.duration, player.currentTime + (e.shiftKey ? 1 : fr))); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); player.pause(); seek(Math.max(0, player.currentTime - (e.shiftKey ? 1 : fr))); }
});

iaPanel.refresh().then(refreshUi);

// ---------- accueil ----------
const choose = async () => openDir(await api.chooseFolder());
createNouveau({ openDir, onCreated: async (dir, text) => { if (text) await api.addNote(dir, { version: null, start: null, end: null, text }); await startJob({}); } });
$('btn-export').addEventListener('click', async () => {
  if (!current) return;
  const b = $('btn-export'); b.disabled = true; b.textContent = 'Export…';
  try { const r = await api.exportVersion(project.dir, current.n); b.textContent = r ? 'Exporté ✓' : 'Exporter'; }
  catch (e) { alert("L'export n'a pas marché : " + e.message); b.textContent = 'Exporter'; }
  finally { b.disabled = false; setTimeout(() => { b.textContent = 'Exporter'; }, 2500); }
});
$('btn-open').addEventListener('click', choose);
$('btn-open-big').addEventListener('click', choose);
(async () => {
  const last = await api.lastProject();
  if (last) {
    const b = $('btn-last');
    b.hidden = false;
    b.textContent = 'Rouvrir « ' + last.split(/[\\/]/).pop() + ' »';
    b.addEventListener('click', () => openDir(last));
    openDir(last);
  }
})();
