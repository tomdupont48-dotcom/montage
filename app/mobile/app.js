// Montage sur le téléphone : pilote l'appli du PC (le PC fait tout le travail).
const $ = id => document.getElementById(id);
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
function fmtTime(t) {
  if (t == null || !isFinite(t)) return '–';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0').replace('.', ',')}`;
}
const fmtWhere = n => n.start == null ? 'Note générale' : n.end == null ? fmtTime(n.start) : `${fmtTime(n.start)} → ${fmtTime(n.end)}`;
const BY_LABEL = { ia: 'IA locale', claude: 'Claude', 'ia+claude': 'IA locale + Claude' };
const STATE_LABEL = { a_faire: 'à faire', en_cours: 'en cours', fait: 'fait', question: 'question', echec: 'échec' };
const stateColor = s => getComputedStyle(document.documentElement).getPropertyValue(`--s-${s}`).trim() || '#999';

// ---------- jeton et appels au PC ----------
const params = new URLSearchParams(location.search);
let token = params.get('t') || localStorage.getItem('montage-t');
if (params.get('t')) localStorage.setItem('montage-t', params.get('t'));
const media = u => u ? u + (u.includes('?') ? '&' : '?') + 't=' + encodeURIComponent(token) : '';

async function api(name, ...args) {
  let r;
  try {
    r = await fetch('/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ args }) });
  } catch (e) { offline(true); throw e; }
  offline(false);
  if (r.status === 401) { show('unpaired'); throw new Error('appareil_inconnu'); }
  const j = await r.json();
  if (!j.ok) throw new Error(j.error);
  return j.value;
}
// Appareil révoqué ou PC injoignable : l'écran le dit déjà, ce n'est pas une erreur de la page.
window.addEventListener('unhandledrejection', e => { if (/appareil_inconnu|Failed to fetch|Load failed|NetworkError/.test(String(e.reason && e.reason.message))) e.preventDefault(); });
function offline(on) { $('offline').hidden = !on; }
$('retry').addEventListener('click', () => boot());

function show(screen) { for (const s of ['unpaired', 'projects', 'new', 'editor']) $(s).hidden = s !== screen; }

// ---------- état ----------
let project = null, current = null, info = null, running = false, selected = null, sprite = null, chatBusy = false;
const player = $('player');

// ---------- projets ----------
async function showProjects() {
  show('projects');
  player.pause();
  const list = await api('list-recents');
  $('projects-list').replaceChildren(...list.map(p => el('button', { class: 'project', onclick: () => openProject(p.dir) },
    el('b', {}, p.name), el('span', { class: 'hint' }, p.running ? 'Travail en cours…' : p.dir))));
  if (!list.length) $('projects-list').append(el('div', { class: 'empty' }, "Aucun projet récent. Ouvre d'abord un projet dans Montage sur le PC."));
}
$('back').addEventListener('click', () => { localStorage.removeItem('montage-dir'); showProjects(); });

async function openProject(dir, keepVersion = false) {
  const keep = keepVersion && current ? current.n : null;
  project = await api('open-project', dir);
  localStorage.setItem('montage-dir', dir);
  running = project.running;
  show('editor');
  $('name').textContent = project.name;
  $('versions').replaceChildren(...project.versions.map(v => el('option', { value: v.n }, `v${v.n} · ${new Date(v.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`)));
  const v = project.versions.find(x => x.n === keep) || project.versions[project.versions.length - 1];
  $('first').hidden = true;
  if (v) { $('versions').value = v.n; await loadVersion(v); } else { current = null; player.removeAttribute('src'); showFirst(); }
  renderNotes(); refreshBar(); loadChat();
}
$('versions').addEventListener('change', () => loadVersion(project.versions.find(v => v.n === Number($('versions').value))));

async function loadVersion(v) {
  current = v;
  $('loading').hidden = false; $('loading').textContent = 'Préparation de la vidéo…';
  info = await api('get-media', project.dir, v.file);
  const src = media(info.proxyUrl);
  if (player.getAttribute('src') !== src) player.src = src;
  sprite = null;
  if (info.thumbs) { const img = new Image(); img.onload = () => { sprite = img; drawStrip(); }; img.src = media(info.thumbs.url); }
  if (player.readyState >= 2) $('loading').hidden = true;
  drawStrip();
}

// ---------- premier montage ----------
function showFirst() {
  $('loading').hidden = true;
  const n = (project.scan && project.scan.rushes || []).length;
  $('first').hidden = false;
  $('first-text').textContent = running ? 'Premier montage en cours… la vidéo apparaîtra ici.'
    : n ? `Pas encore de vidéo montée. ${n} vidéo${n > 1 ? 's' : ''} brute${n > 1 ? 's' : ''} dans le projet.` : 'Pas encore de vidéo dans ce projet : ajoute-en une avec « + Vidéo ».';
  $('first-ask').hidden = $('first-go').hidden = running || !n;
}
$('first-go').addEventListener('click', async () => {
  const text = $('first-ask').value.trim();
  if (text) await api('add-note', project.dir, { version: null, start: null, end: null, text });
  $('first-ask').value = '';
  await startJob();
  showFirst();
});

// ---------- envoi de vidéos ----------
const CHUNK = 16 * 1024 * 1024;
const STALL_MS = 20000;   // aucun octet parti depuis 20 s : on relance le morceau
const wait = ms => new Promise(r => setTimeout(r, ms));
const mo = n => (n / 1048576).toFixed(n > 100 * 1048576 ? 0 : 1).replace('.', ',') + ' Mo';
const duree = s => s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`;

// Chez toi, on envoie directement par le Wi-Fi (plus rapide que le tunnel Tailscale) ; dehors, par l'adresse de la page.
async function routeRapide() {
  if (!/^100\./.test(location.hostname)) return '';
  let lan = [];
  try { lan = await api('adresses-wifi'); } catch { return ''; }
  for (const a of lan) {
    const base = `http://${a.ip}:${a.port}`;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
      const r = await fetch(base + '/ping', { signal: ctl.signal, cache: 'no-store' }); clearTimeout(t);
      if (r.ok && (await r.text()) === 'montage') return base;
    } catch {}
  }
  return '';
}

// Un morceau, avec la progression octet par octet et une relance si plus rien ne part.
function putChunk(url, offset, blob, onBytes) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    let timer;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { x.abort(); reject(new Error('bloqué')); }, STALL_MS); };
    x.open('PUT', url);
    x.setRequestHeader('authorization', 'Bearer ' + token);
    x.setRequestHeader('x-offset', String(offset));
    x.upload.onprogress = e => { arm(); onBytes(e.loaded); };
    x.onload = () => { clearTimeout(timer); let body = {}; try { body = JSON.parse(x.responseText || '{}'); } catch {} resolve({ status: x.status, body }); };
    x.onerror = () => { clearTimeout(timer); reject(new Error('réseau')); };
    arm();
    x.send(blob);
  });
}

// Garder l'écran allumé pendant l'envoi (sinon l'iPhone met la page en pause).
let veille = null;
async function garderEcran(on) {
  try {
    if (on && 'wakeLock' in navigator && !veille) { veille = await navigator.wakeLock.request('screen'); veille.addEventListener('release', () => { veille = null; }); }
    if (!on && veille) { await veille.release(); veille = null; }
  } catch {}
}
let envoiEnCours = 0;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && envoiEnCours) garderEcran(true); });

// Envoie un fichier par morceaux ; reprend où il en était si la connexion coupe ou se bloque.
async function uploadFile(file, dir, mode, onProgress) {
  const { id } = await api('upload-begin', { dir, filename: file.name, size: file.size, mode });
  envoiEnCours++; garderEcran(true);
  try {
    let base = await routeRapide();
    let offset = 0, essais = 0;
    const t0 = Date.now(), debut = 0;
    const affiche = (n, extra) => {
      const s = (Date.now() - t0) / 1000, v = s > 1 ? (n - debut) / s : 0;
      const info = v > 0 ? ` · ${(v / 1048576).toFixed(1).replace('.', ',')} Mo/s · encore ${duree((file.size - n) / v)}` : '';
      onProgress(n, file.size, (base ? 'Wi-Fi direct' : '') + info + (extra ? ' — ' + extra : ''));
    };
    while (offset < file.size) {
      affiche(offset, essais ? 'connexion perdue, je reprends…' : '');
      try {
        const r = await putChunk(base + '/up/' + id, offset, file.slice(offset, Math.min(file.size, offset + CHUNK)), n => affiche(offset + n));
        if (r.status === 401) { show('unpaired'); throw new Error('appareil_inconnu'); }
        if (r.status === 200 || r.status === 409) { offset = r.body.offset; essais = 0; offline(false); continue; }
        throw Object.assign(new Error(r.body.error || 'erreur ' + r.status), { fatal: true });
      } catch (e) {
        if (e.fatal || e.message === 'appareil_inconnu') throw e;
        if (++essais > 60) throw new Error('la connexion ne revient pas');
        if (base && essais >= 2) base = '';   // le Wi-Fi direct ne répond plus (sorti de la maison) : on repasse par la page
        if (essais > 1) await wait(Math.min(10000, 1000 * essais));
        try { offset = (await api('upload-status', id)).offset; } catch { offline(true); }
      }
    }
    onProgress(file.size, file.size, '');
    return await api('upload-finish', id);
  } finally { if (--envoiEnCours === 0) garderEcran(false); }
}
function progressUi(box) {
  return (label) => (done, total, extra) => {
    box.hidden = false;
    box.querySelector('.up-text').textContent = `${label} : ${mo(done)} / ${mo(total)} (${Math.floor(100 * done / total)} %)${extra ? ' — ' + extra : ''}`;
    box.querySelector('.bar').style.width = (100 * done / total) + '%';
  };
}

// Nouveau montage
const pad = n => String(n).padStart(2, '0');
let envoi = null;   // projet créé et vidéos déjà arrivées : « Réessayer » reprend là
$('new-btn').addEventListener('click', () => {
  const d = new Date();
  $('new-name').value = `short ${pad(d.getDate())}-${pad(d.getMonth() + 1)}`;
  $('new-ask').value = ''; $('new-files').value = ''; $('new-picked').textContent = '';
  $('new-progress').hidden = true; $('new-go').disabled = true; $('new-go').textContent = 'Envoyer et lancer';
  envoi = null;
  show('new');
});
$('new-back').addEventListener('click', () => { if ($('new-go').dataset.busy) return; showProjects(); });
$('new-pick').addEventListener('click', () => $('new-files').click());
$('new-files').addEventListener('change', () => {
  const f = [...$('new-files').files];
  $('new-picked').textContent = f.map(x => `🎬 ${x.name} · ${mo(x.size)}`).join('\n');
  $('new-go').disabled = !f.length;
  if (envoi) envoi.faites = new Set();   // autres vidéos choisies : on les envoie toutes (même projet)
});
$('new-go').addEventListener('click', async () => {
  const files = [...$('new-files').files];
  if (!files.length) return;
  const btn = $('new-go'); btn.disabled = true; btn.dataset.busy = '1'; btn.textContent = 'Envoi en cours…';
  const ui = progressUi($('new-progress'));
  try {
    if (!envoi) envoi = { dir: await api('create-project', $('new-name').value.trim() || 'montage'), faites: new Set() };
    const dir = envoi.dir;
    for (const [i, f] of files.entries()) {
      if (envoi.faites.has(i)) continue;
      await uploadFile(f, dir, 'projet', ui(files.length > 1 ? `Vidéo ${i + 1}/${files.length}` : 'Envoi'));
      envoi.faites.add(i);
    }
    const text = $('new-ask').value.trim();
    if (text) await api('add-note', dir, { version: null, start: null, end: null, text });
    $('new-progress').querySelector('.up-text').textContent = 'Envoyé ! Je lance le montage…';
    envoi = null;
    await openProject(dir);
    await startJob();
    showFirst();
  } catch (e) {
    if (e.message !== 'appareil_inconnu') alert("L'envoi n'a pas marché : " + e.message);
    btn.disabled = false; btn.textContent = 'Réessayer';
  } finally { delete btn.dataset.busy; }
});

// Ajouter une vidéo au projet ouvert
$('add-video').addEventListener('click', () => $('add-files').click());
$('add-files').addEventListener('change', async () => {
  const f = $('add-files').files[0];
  $('add-files').value = '';
  if (!f) return;
  $('add-video').disabled = true;
  try {
    const saved = await uploadFile(f, project.dir, 'ajout', progressUi($('add-progress'))('Ajout de ' + f.name));
    $('add-progress').hidden = true;
    const rel = saved.slice(project.dir.length + 1).replace(/\\/g, '/');
    project = Object.assign(project, await api('open-project', project.dir));
    if (!current) showFirst();
    openSheet({ version: current ? current.n : null, start: null, end: null });
    $('sheet-text').value = `Utilise la vidéo ${rel} `;
    $('sheet-where').textContent = `Vidéo ajoutée (${rel}). Dis où l'utiliser — note générale :`;
  } catch (e) {
    $('add-progress').hidden = true;
    if (e.message !== 'appareil_inconnu') alert("L'envoi n'a pas marché : " + e.message);
  } finally { $('add-video').disabled = false; }
});

// ---------- bande de timeline au doigt ----------
const strip = $('strip');
function drawStrip() {
  const W = strip.clientWidth, H = strip.clientHeight, dpr = window.devicePixelRatio || 1;
  strip.width = W * dpr; strip.height = H * dpr;
  const g = strip.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = '#fafafc'; g.fillRect(0, 0, W, H);
  const d = info && info.probe.duration;
  if (!d) return;
  const th = info.thumbs, h = H - 18;
  if (sprite && th) {
    const w = h * th.w / th.h;
    for (let x = 0; x < W; x += w) {
      const t = (x + w / 2) / W * d, i = Math.min(th.count - 1, Math.max(0, Math.floor(t / th.every)));
      g.drawImage(sprite, (i % th.cols) * th.w, Math.floor(i / th.cols) * th.h, th.w, th.h, x, 14, w, h);
    }
  }
  for (const n of project.notes) {
    if (n.start == null || n.version !== current.n && n.state !== 'a_faire') continue;
    const x = n.start / d * W;
    g.fillStyle = stateColor(n.state);
    if (n.end != null) { g.globalAlpha = .35; g.fillRect(x, 14, (n.end - n.start) / d * W, h); g.globalAlpha = 1; }
    g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 6, 0); g.lineTo(x, 11); g.fill();
  }
  const px = (player.currentTime || 0) / d * W;
  g.fillStyle = '#ff3b30'; g.fillRect(px - 1, 0, 2, H);
}
function seekFromTouch(e) {
  if (!info) return;
  const r = strip.getBoundingClientRect();
  const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * info.probe.duration;
  player.currentTime = t; updateTime(); drawStrip();
}
strip.addEventListener('pointerdown', e => { player.pause(); strip.setPointerCapture(e.pointerId); seekFromTouch(e); });
strip.addEventListener('pointermove', e => { if (e.buttons || e.pressure) seekFromTouch(e); });
window.addEventListener('resize', drawStrip);

player.addEventListener('loadeddata', () => { $('loading').hidden = true; drawStrip(); });
function updateTime() { $('time').textContent = fmtTime(player.currentTime || 0); }
player.addEventListener('timeupdate', () => { updateTime(); drawStrip(); });
player.addEventListener('play', () => { $('play').textContent = '❚❚'; });
player.addEventListener('pause', () => { $('play').textContent = '▶'; });
$('play').addEventListener('click', () => player.paused ? player.play() : player.pause());
player.addEventListener('click', () => player.paused ? player.play() : player.pause());

// ---------- notes ----------
let pending = null;
function openSheet(where) {
  player.pause();
  pending = where;
  $('sheet-where').textContent = fmtWhere(where);
  $('sheet-text').value = '';
  $('sheet').hidden = false;
  $('sheet-text').focus();
}
$('note-here').addEventListener('click', () => current && openSheet({ version: current.n, start: Math.round(player.currentTime * 100) / 100, end: null }));
$('note-general').addEventListener('click', () => openSheet({ version: current ? current.n : null, start: null, end: null }));
$('sheet-cancel').addEventListener('click', () => { $('sheet').hidden = true; });
$('sheet-ok').addEventListener('click', async () => {
  const text = $('sheet-text').value.trim();
  if (!text) return $('sheet-text').focus();
  await api('add-note', project.dir, { ...pending, text });
  $('sheet').hidden = true;
  await refreshNotes();
});

async function refreshNotes() { project.notes = await api('list-notes', project.dir); renderNotes(); refreshBar(); drawStrip(); }

function renderNotes() {
  const list = $('notes-list');
  list.replaceChildren();
  const notes = [...project.notes].sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.createdAt.localeCompare(b.createdAt));
  if (!notes.length) return list.append(el('div', { class: 'empty' }, 'Aucune note. Fais glisser la bande sous la vidéo jusqu\'au bon moment, puis « + Note ici ».'));
  for (const n of notes) {
    const c = stateColor(n.state);
    const item = el('div', { class: 'note' + (selected === n.id ? ' selected' : ''), onclick: () => { selected = n.id; if (n.start != null && current) { player.pause(); player.currentTime = n.start; } renderNotes(); } },
      el('div', { class: 'note-head' },
        el('span', {}, fmtWhere(n) + (n.version ? ` · v${n.version}` : '')),
        n.by ? el('span', { class: 'by' + (n.by === 'claude' ? '' : ' ia') }, BY_LABEL[n.by]) : null,
        el('span', { class: 'badge', style: `background:${c}` }, STATE_LABEL[n.state] + (n.state === 'fait' && n.doneIn ? ` (v${n.doneIn})` : ''))),
      el('div', { class: 'note-text' }, n.text));
    const stop = e => e.stopPropagation();
    if (n.iaRaison && n.by !== 'ia' && n.state !== 'a_faire') item.append(el('div', { class: 'note-why' }, /IA locale/i.test(n.iaRaison) ? n.iaRaison : "L'IA locale : " + n.iaRaison));
    if (n.state === 'fait' && !running) {
      const row = el('div', { class: 'row' },
        el('button', { class: 'ghost verdict-good' + (n.verdict === 'bon' ? ' on' : ''), onclick: async e => { stop(e); await api('note-verdict', project.dir, n.id, { verdict: 'bon' }); refreshNotes(); } }, '👍 Bon'),
        el('button', { class: 'ghost verdict-bad', onclick: e => {
          stop(e);
          if (item.querySelector('.verdict-why')) return;
          const ta = el('textarea', { class: 'verdict-why', rows: 2, placeholder: "Qu'est-ce qui ne va pas ? (une phrase)", onclick: stop });
          const ok = el('button', { class: 'primary', onclick: async ev => { stop(ev); if (!ta.value.trim()) return ta.focus(); await api('note-verdict', project.dir, n.id, { verdict: 'pas_bon', raison: ta.value.trim() }); refreshNotes(); } }, 'Valider');
          row.after(ta, el('div', { class: 'row' }, ok)); ta.focus();
        } }, '👎 Pas bon'));
      item.append(row);
    }
    if (n.state === 'a_faire' && n.forceClaude && n.correction) item.append(el('div', { class: 'note-why' }, `👎 « ${n.correction} » : Claude la refera au prochain envoi.`));
    if (n.state === 'question') {
      const ta = el('textarea', { rows: 2, placeholder: 'Ta réponse…', onclick: stop });
      item.append(el('div', { class: 'note-why' }, el('b', {}, 'Claude demande : '), n.question), ta,
        el('div', { class: 'row' }, el('button', { class: 'primary', onclick: async e => { stop(e); if (!ta.value.trim()) return ta.focus(); await api('update-note', project.dir, n.id, { answer: ta.value.trim(), state: 'a_faire' }); refreshNotes(); } }, 'Répondre')));
    }
    if (n.state === 'echec') {
      item.append(el('div', { class: 'note-err' }, n.error || 'Échec.'));
      if (!running) item.append(el('div', { class: 'row' }, el('button', { class: 'ghost', onclick: async e => { stop(e); await api('update-note', project.dir, n.id, { state: 'a_faire', error: null }); refreshNotes(); } }, 'Réessayer')));
    }
    if (n.state === 'a_faire' && !running) {
      item.append(el('div', { class: 'row' }, el('button', { class: 'link', onclick: async e => {
        stop(e);
        if (confirm('Supprimer cette note ?')) { await api('delete-note', project.dir, n.id); refreshNotes(); }
      } }, 'Supprimer')));
    }
    list.append(item);
  }
}

// ---------- exporter la version affichée ----------
// Page en https (partage possible) : téléchargement puis menu « Enregistrer la vidéo ».
// Page en http (cas normal ici : l'iPhone n'autorise pas le partage) : vrai téléchargement vers Fichiers, sans passer par la mémoire de la page.
let exportAbort = null, exportFile = null;
function exportUi(done, total, text) {
  const box = $('export-progress');
  box.hidden = false;
  box.querySelector('.up-text').textContent = text || `Téléchargement : ${mo(done)} / ${mo(total)} (${Math.floor(100 * done / (total || 1))} %)`;
  box.querySelector('.bar').style.width = (100 * done / (total || 1)) + '%';
}
function fermerExport() {
  if (exportAbort) exportAbort.abort();
  exportAbort = null; exportFile = null;
  const a = $('export-link'); if (a.href.startsWith('blob:')) URL.revokeObjectURL(a.href); a.removeAttribute('href');
  $('export-sheet').hidden = true;
}
$('export').addEventListener('click', async () => {
  if (!current) return;
  fermerExport();
  player.pause();
  const v = current, name = `${project.name} v${v.n}.mp4`;
  $('export-title').replaceChildren(el('b', {}, `Exporter la v${v.n}`));
  $('export-save').hidden = true; $('export-link').hidden = true;
  $('export-sheet').hidden = false;
  const partage = window.isSecureContext && navigator.canShare && navigator.canShare({ files: [new File([''], 'x.mp4', { type: 'video/mp4' })] });
  if (!partage) {
    $('export-progress').hidden = true;
    const a = $('export-link'); a.href = media(v.url) + '&dl=' + encodeURIComponent(name); a.textContent = 'Télécharger la vidéo'; a.hidden = false;
    $('export-hint').replaceChildren('Touche « Télécharger », puis ouvre l\'app ', el('b', {}, 'Fichiers'), ' › Téléchargements › la vidéo › ', el('b', {}, 'Partager › Enregistrer la vidéo'), ' pour la mettre dans Photos.');
    return;
  }
  $('export-hint').replaceChildren('Dans le menu qui s\'ouvre, choisis ', el('b', {}, '« Enregistrer la vidéo »'), '.');
  exportUi(0, 1, 'Préparation…');
  const ctl = exportAbort = new AbortController();
  try {
    const r = await fetch(media(v.url), { signal: ctl.signal });
    if (r.status === 401) { show('unpaired'); throw new Error('appareil_inconnu'); }
    if (!r.ok) throw new Error('erreur ' + r.status);
    const total = Number(r.headers.get('content-length')) || 0, blobs = [];
    let parts = [], enCours = 0, done = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done: fin, value } = await reader.read(); if (fin) break;
      parts.push(value); done += value.length; enCours += value.length; exportUi(done, total);
      if (enCours > 16 * 1048576) { blobs.push(new Blob(parts)); parts = []; enCours = 0; }   // hors de la mémoire de la page au fur et à mesure
    }
    blobs.push(new Blob(parts));
    if (ctl !== exportAbort) return;
    exportFile = new File(blobs, name, { type: 'video/mp4' });
    exportUi(1, 1, `Prête : ${mo(exportFile.size)}`);
    $('export-save').hidden = false;
  } catch (e) {
    if (e.name === 'AbortError') return;
    exportUi(0, 1, e.message === 'appareil_inconnu' ? '' : "Le téléchargement n'a pas marché : " + e.message);
  }
});
$('export-save').addEventListener('click', async () => {
  try { await navigator.share({ files: [exportFile] }); }
  catch (e) { if (e.name !== 'AbortError') alert("Impossible d'ouvrir le menu d'enregistrement : " + e.message); }
});
$('export-cancel').addEventListener('click', fermerExport);

// ---------- envoyer / arrêter ----------
function refreshBar() {
  $('export').hidden = !current;
  const todo = project.notes.filter(n => n.state === 'a_faire').length;
  $('send').textContent = todo ? `Envoyer (${todo})` : 'Envoyer';
  $('send').disabled = running || !todo || !current;
  $('stop').hidden = !running;
  if (running && !$('status').textContent) $('status').textContent = 'Travail en cours…';
}
async function startJob() {
  try { await api('start-job', project.dir, {}); running = true; $('status').textContent = 'Travail en cours…'; }
  catch (e) { if (e.message !== 'appareil_inconnu') alert('Impossible de lancer : ' + e.message); }
  await refreshNotes();
}
$('send').addEventListener('click', startJob);
$('stop').addEventListener('click', async () => { if (confirm('Arrêter le travail en cours ?')) await api('stop-job', project.dir); });

// ---------- conversation ----------
function bubble(role, text, extra = []) {
  const b = el('div', { class: 'msg ' + role }, text, ...extra);
  $('chat-list').append(b); $('chat-list').scrollTop = $('chat-list').scrollHeight;
  return b;
}
const memLine = m => m.action === 'effacer' ? `🗑 Oublié : ${m.description || m.name}` : `🧠 Retenu : ${m.description || m.name}`;
function claudeButton(texte) {
  const b = el('button', { class: 'ghost' }, 'Envoyer à Claude');
  b.addEventListener('click', async () => { b.disabled = true; await api('ia-chat-claude', project.dir, { texte, version: current ? current.n : null }); b.textContent = 'Envoyé à Claude'; await afterNotes(); });
  return el('div', { class: 'row' }, b);
}
let chatPending = false;
async function afterNotes() {
  await refreshNotes();
  if (running) { chatPending = true; return 'attente'; }
  if (project.notes.some(n => n.state === 'a_faire')) await startJob();
  return 'lance';
}
async function loadChat() {
  $('chat-list').replaceChildren();
  const h = await api('ia-chat-history', project.dir);
  if (!h.length) bubble('ia', 'Salut ! Dis-moi ce que tu veux changer sur la vidéo, ou ce que je dois retenir (« retiens que… »).');
  let lastTom = '';
  for (const x of h.slice(-60)) {
    if (x.role === 'tom') { lastTom = x.text; bubble('tom', x.text); continue; }
    bubble('ia', x.text, [...(x.memoire || []).map(m => el('span', { class: 'meta' }, memLine(m))),
      ...(x.notes && x.notes.length ? [el('span', { class: 'meta' }, `📌 ${x.notes.length} note(s) posée(s)`)] : []), ...(x.claude ? [claudeButton(lastTom)] : [])]);
  }
}
async function sendChat() {
  const text = $('chat-text').value.trim();
  if (!text || chatBusy || !project) return;
  const dir = project.dir;
  chatBusy = true; $('chat-send').disabled = true; $('chat-text').value = '';
  bubble('tom', text);
  const wait = bubble('ia', '…');
  let r;
  try { r = await api('ia-chat', dir, { message: text, tVideo: current ? player.currentTime : null, version: current ? current.n : null, duration: info ? info.probe.duration : null }); }
  catch (e) { r = { erreur: 'Problème : ' + e.message }; }
  wait.remove(); chatBusy = false; $('chat-send').disabled = false;
  if (!project || project.dir !== dir) return;
  if (r.erreur) return bubble('err', r.erreur);
  const lines = [...(r.memoire || []).map(memLine), ...(r.notes || []).map(n => `📌 Note posée${n.start != null ? ' à ' + fmtTime(n.start) : ''} : ${n.text}`), ...(r.refusees || []).map(n => `⚠ Pas posée (${n.raison}) : ${n.texte}`)];
  const b = bubble('ia', r.reponse, [...lines.map(l => el('span', { class: 'meta' }, l)), ...(r.claude ? [claudeButton(text)] : [])]);
  if (r.notes && r.notes.length && (await afterNotes()) === 'attente') b.append(el('span', { class: 'meta' }, '⏳ Un travail est en cours : elle partira toute seule à la fin du travail en cours.'));
}
$('chat-send').addEventListener('click', sendChat);
$('chat-text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } });

function tab(name) {
  $('tab-notes').classList.toggle('on', name === 'notes'); $('tab-chat').classList.toggle('on', name === 'chat');
  $('pane-notes').hidden = name !== 'notes'; $('pane-chat').hidden = name !== 'chat';
}
$('tab-notes').addEventListener('click', () => tab('notes'));
$('tab-chat').addEventListener('click', () => tab('chat'));

// ---------- direct ----------
let es = null;
function listen() {
  if (es) es.close();
  es = new EventSource('/events?t=' + encodeURIComponent(token));
  es.onmessage = async e => {
    const { type, args } = JSON.parse(e.data);
    if (!project || args[0] !== project.dir) return;
    if (type === 'notes-changed' && $('sheet').hidden) { refreshNotes(); return; }
    if (type === 'job-start') { running = true; $('status').textContent = 'Travail en cours…'; refreshNotes(); }
    if (type === 'job-log') {
      const last = String(args[1]).split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('{')).pop();
      if (last) $('status').textContent = last.length > 80 ? last.slice(0, 80) + '…' : last;
    }
    if (type === 'job-done') {
      const r = args[1] || {};
      running = false;
      await openProject(project.dir, !r.version);
      $('status').textContent = r.version ? `Nouvelle version : v${r.version.n}` : r.stopped ? 'Arrêté.' : r.ok ? '' : 'Échec : voir les notes en rouge.';
      if (chatPending && !r.stopped && project.notes.some(n => n.state === 'a_faire')) { chatPending = false; await startJob(); } else chatPending = false;
    }
  };
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) setTimeout(listen, 3000); };
}
// Revenir sur l'appli (téléphone déverrouillé) : on resynchronise.
document.addEventListener('visibilitychange', () => { if (!document.hidden && project) openProject(project.dir, true).catch(() => {}); });

// ---------- démarrage ----------
const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
if (!standalone && params.get('t') && !localStorage.getItem('montage-install-vu')) $('install').hidden = false;
$('install-ok').addEventListener('click', () => { $('install').hidden = true; localStorage.setItem('montage-install-vu', '1'); });

async function boot() {
  if (!token) return show('unpaired');
  try {
    listen();
    const dir = localStorage.getItem('montage-dir');
    const recents = await api('list-recents');
    if (dir && recents.some(r => r.dir === dir)) await openProject(dir); else await showProjects();
  } catch (e) { if (e.message !== 'appareil_inconnu' && $('offline').hidden) console.warn(e); }
}
boot();
