// Lance Claude Code en arrière-plan sur les notes « à faire » d'un projet,
// puis applique son retour (.montage/result.json).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const store = require('./store');
const project = require('./project');

const ROOT = 'C:\\Users\\FlowUP\\Desktop\\video tiktok';
const ALLOWED_TOOLS = [
  'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill', 'WebFetch', 'WebSearch',
  'Bash(node:*)', 'Bash(npx:*)', 'Bash(npm:*)', 'Bash(python:*)', 'Bash(py:*)',
  'Bash(ffmpeg:*)', 'Bash(ffprobe:*)', 'Bash(curl:*)',
  'Bash(cd:*)', 'Bash(ls:*)', 'Bash(mkdir:*)', 'Bash(cp:*)', 'Bash(mv:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)',
].join(',');

const running = new Map(); // projectDir -> { child, stopped }
const key = d => path.resolve(d).toLowerCase();
const lockFile = d => path.join(store.montageDir(d), 'job.lock');
const resultFile = d => path.join(store.montageDir(d), 'result.json');

const RUNNABLE = /\.(exe|cmd|bat)$/i;
// Premier candidat qui existe et qui peut être lancé tel quel sous Windows.
function pickClaude(candidates) {
  return candidates.find(c => c && RUNNABLE.test(c) && fs.existsSync(c)) || null;
}

function findClaude() {
  const candidates = [process.env.MONTAGE_CLAUDE, path.join(os.homedir(), '.local', 'bin', 'claude.exe')];
  const w = spawnSync('where', ['claude'], { encoding: 'utf8', windowsHide: true });
  if (w.status === 0) candidates.push(...w.stdout.split(/\r?\n/).filter(Boolean));
  candidates.push(path.join(process.env.APPDATA || '', 'npm', 'claude.cmd'));
  return pickClaude(candidates);
}

// cmd.exe ne sait pas recevoir un tableau d'arguments : on met chacun entre guillemets.
const cmdQuote = a => `"${String(a).replace(/"/g, '""')}"`;

const fmt = t => t.toFixed(2).replace('.', ',') + ' s';

function noteLine(n) {
  const where = n.start == null ? 'note générale' : n.end == null ? `à ${fmt(n.start)}` : `${fmt(n.start)} → ${fmt(n.end)}`;
  let s = n.start == null ? `- [${n.id}] note générale : ${n.text}` : `- [${n.id}] ${where} : ${n.text}`;
  if (n.question) s += `\n    Ta question précédente : ${n.question}`;
  if (n.answer) s += `\n    Réponse de Tom : ${n.answer}`;
  if (n.correction) s += `\n    Tom n'est pas content du résultat précédent : « ${n.correction} ». Ce n'était pas précisément ce qu'il voulait : ajuste (ce n'est pas une interdiction de ce qui avait été fait).`;
  return s;
}

function buildPrompt({ projectDir, mode, version, notes, rushes }) {
  const L = [];
  L.push('Tu es lancé par l\'appli « Montage » de Tom, sans personne pour te répondre pendant ce travail.');
  L.push(`Projet : ${projectDir}`);
  if (mode === 'premier') {
    L.push('', 'MODE : premier montage. Il n\'y a encore aucune vidéo montée dans ce projet.');
    L.push('Rushes que Tom a choisis :');
    for (const r of rushes) L.push(`- ${r}`);
    L.push('', 'Sa demande :');
    for (const n of notes) L.push(noteLine(n));
    L.push('', 'Utilise le skill `editing` pour choisir la bonne façon de monter, et range le projet selon les habitudes (mémoire, CLAUDE.md). Respecte tous ses goûts enregistrés en mémoire.');
  } else {
    L.push('', `MODE : corrections. Version actuelle : v${version.n}, fichier ${version.file} (copie figée).`);
    L.push(`Elle a été rendue depuis : ${version.source}. Retrouve le projet de montage qui fabrique ce fichier, applique les notes, et rends une nouvelle version.`);
    L.push('Les instants sont en secondes dans la vidéo montée :');
    for (const n of notes) L.push(noteLine(n));
  }
  L.push('', 'Règles :');
  L.push('- Ne modifie jamais les rushes d\'origine ni les fichiers de .montage/versions/.');
  L.push('- Si une note est ambiguë, ne devine pas : mets-la en "question" avec une question courte et concrète, en français, et ne la fais pas. Fais quand même les notes claires.');
  L.push('- Si au moins une note est faite, rends la vidéo complète (même chemin que d\'habitude, l\'appli fait elle-même la copie de version).');
  L.push('- Vérifie le rendu (quelques images) avant de finir.');
  L.push('', `Avant de finir, écris le fichier ${resultFile(projectDir)} avec exactement ce format :`);
  L.push('{"render": "<chemin absolu du mp4 rendu, ou null si rien n\'a été rendu>", "notes": [{"id": "...", "state": "fait"|"question", "question": "texte ou null"}]}');
  L.push('Une entrée par note listée ci-dessus, avec son id entre crochets.');
  return L.join('\n');
}

// Une tâche n'existe que dans cette session de l'appli (les enfants meurent avec elle) :
// un verrou qui n'est pas dans « running » vient d'une session précédente, il est orphelin.
function isRunning(projectDir) {
  return running.has(key(projectDir));
}

function recoverStaleLock(projectDir) {
  const lock = store.readJson(lockFile(projectDir), null);
  if (!lock || running.has(key(projectDir))) return false;
  for (const n of store.loadNotes(projectDir)) {
    if (n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'echec', error: 'L\'appli a été fermée pendant que Claude travaillait.' });
  }
  fs.rmSync(lockFile(projectDir), { force: true });
  return true;
}

// Réserve le projet (une seule tâche à la fois) : l'envoi complet (IA locale puis Claude) le garde du début à la fin.
function claim(projectDir, noteIds = []) {
  recoverStaleLock(projectDir);
  if (isRunning(projectDir)) throw new Error('deja_en_cours');
  const state = { child: null, stopped: false };
  running.set(key(projectDir), state);
  store.writeJson(lockFile(projectDir), { pid: null, owner: process.pid, startedAt: new Date().toISOString(), noteIds });
  return state;
}

function release(projectDir) {
  running.delete(key(projectDir));
  fs.rmSync(lockFile(projectDir), { force: true });
}

// noteIds : seulement ces notes (« à faire » ou déjà « en cours » par l'envoi) ; claimed : le projet est déjà réservé
// par l'appelant, qui le libère lui-même ; alsoDoneIds : notes faites par l'IA locale, rangées dans la même version ;
// extraPrompt : ajouté à la fin du message ; onResult(result) : lecture du result.json avant qu'il soit effacé.
function startJob(projectDir, { claudePath = findClaude(), prefixArgs = [], cwd = ROOT, env = {}, rushes = null, onLog = () => {},
  noteIds = null, claimed = false, alsoDoneIds = [], extraPrompt = '', onResult = null } = {}) {
  if (!claimed) { recoverStaleLock(projectDir); if (isRunning(projectDir)) throw new Error('deja_en_cours'); }
  if (!claudePath) throw new Error('claude_introuvable');
  const todo = store.loadNotes(projectDir).filter(n => noteIds ? noteIds.includes(n.id) && (n.state === 'a_faire' || n.state === 'en_cours') : n.state === 'a_faire');
  if (!todo.length) throw new Error('rien_a_faire');

  const versions = project.listVersions(projectDir);
  const mode = versions.length ? 'corrections' : 'premier';
  const version = versions[versions.length - 1] || null;
  const rushList = rushes || project.scanProject(projectDir).rushes;
  const prompt = buildPrompt({ projectDir, mode, version, notes: todo, rushes: rushList }) + (extraPrompt ? '\n\n' + extraPrompt : '');

  for (const n of todo) store.updateNote(projectDir, n.id, { state: 'en_cours', error: null });
  fs.rmSync(resultFile(projectDir), { force: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const logPath = path.join(store.montageDir(projectDir), 'logs', `${stamp}.log`);
  const log = fs.createWriteStream(logPath);
  log.write(`# prompt\n${prompt}\n\n# sortie\n`);

  const args = [...prefixArgs, '-p', '--output-format', 'stream-json', '--verbose',
    '--allowedTools', ALLOWED_TOOLS, '--add-dir', projectDir];
  const isCmd = /\.(cmd|bat)$/i.test(claudePath);
  const spawnEnv = { ...process.env, ...env, MONTAGE_PROJECT: projectDir };
  const child = isCmd
    ? spawn([claudePath, ...args].map(cmdQuote).join(' '), { cwd, windowsHide: true, shell: true, env: spawnEnv })
    : spawn(claudePath, args, { cwd, windowsHide: true, env: spawnEnv });
  const state = claimed ? running.get(key(projectDir)) || { stopped: false } : { child: null, stopped: false };
  state.child = child;
  running.set(key(projectDir), state);
  store.writeJson(lockFile(projectDir), { pid: child.pid, owner: process.pid, startedAt: new Date().toISOString(), noteIds: todo.map(n => n.id), logPath });

  let tail = '';
  const onData = d => {
    const s = d.toString();
    log.write(s);
    tail = (tail + s).slice(-4000);
    onLog(s);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);

  const done = new Promise(resolve => {
    let finished = false;
    const finish = (code, spawnErr) => {
      if (finished) return; finished = true;
      log.end();
      if (!claimed) running.delete(key(projectDir));
      else state.child = null;
      const ids = new Set(todo.map(n => n.id));
      const fail = msg => {
        for (const n of store.loadNotes(projectDir)) if (ids.has(n.id) && n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'echec', error: msg });
        return { ok: false, version: null, error: msg, logPath };
      };
      let res;
      try {
        if (state.stopped) {
          for (const n of store.loadNotes(projectDir)) if (ids.has(n.id) && n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'a_faire' });
          res = { ok: false, stopped: true, version: null, error: null, logPath };
        } else if (spawnErr || code !== 0) {
          res = fail(`Claude s'est arrêté avec une erreur (${spawnErr ? spawnErr.message : 'code ' + code}).\n${tail.slice(-1500)}`);
        } else {
          const result = store.readJson(resultFile(projectDir), null);
          if (result && onResult) { try { onResult(result); } catch (e) { onLog(`\n(lecture des recettes : ${e.message})\n`); } }
          if (!result || !Array.isArray(result.notes)) {
            res = fail(`Claude a fini sans dire ce qu'il a fait (pas de result.json).\n${tail.slice(-1500)}`);
          } else {
            const byId = new Map(result.notes.map(r => [r.id, r]));
            const doneIds = todo.filter(n => byId.get(n.id) && byId.get(n.id).state === 'fait').map(n => n.id);
            let version = null;
            if (result.render) {
              if (!fs.existsSync(result.render)) {
                res = fail(`Claude annonce un rendu introuvable : ${result.render}`);
              } else {
                version = project.registerVersion(projectDir, result.render, [...alsoDoneIds, ...doneIds]);
                project.setTrackedRender(projectDir, result.render);
              }
            }
            if (!res) {
              for (const n of todo) {
                const r = byId.get(n.id);
                if (r && r.state === 'fait' && version) store.updateNote(projectDir, n.id, { state: 'fait', doneIn: version.n });
                else if (r && r.state === 'question') store.updateNote(projectDir, n.id, { state: 'question', question: r.question || 'Peux-tu préciser ?', answer: null });
                else store.updateNote(projectDir, n.id, { state: 'echec', error: 'Claude n\'a rien rendu pour cette note.' });
              }
              res = { ok: true, version, error: null, logPath };
            }
          }
        }
      } catch (e) {
        res = fail(`Erreur en lisant le retour de Claude : ${e.message}`);
      }
      fs.rmSync(resultFile(projectDir), { force: true });
      if (!claimed) fs.rmSync(lockFile(projectDir), { force: true });
      resolve(res);
    };
    child.on('error', e => finish(null, e));
    child.on('close', code => finish(code));
  });
  return { pid: child.pid, done };
}

function stopJob(projectDir) {
  const st = running.get(key(projectDir));
  if (st) {
    st.stopped = true;
    if (st.child) spawnSync('taskkill', ['/PID', String(st.child.pid), '/T', '/F'], { windowsHide: true });
    return;
  }
  // Pas de tâche dans cette session : on ne tue rien (le pid a pu être réutilisé), on remet les notes.
  for (const n of store.loadNotes(projectDir)) if (n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'a_faire' });
  fs.rmSync(lockFile(projectDir), { force: true });
}

function stopAll() {
  for (const st of running.values()) {
    st.stopped = true;
    if (st.child) spawnSync('taskkill', ['/PID', String(st.child.pid), '/T', '/F'], { windowsHide: true });
  }
}

// Un processus lancé pendant l'envoi (moteur de rendu) : « Arrêter » doit pouvoir le tuer.
function setChild(projectDir, child) {
  const st = running.get(key(projectDir));
  if (!st) return;
  st.child = child;
  if (st.stopped) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  child.on('close', () => { if (st.child === child) st.child = null; });
}

function isStopped(projectDir) { const st = running.get(key(projectDir)); return !!(st && st.stopped); }

module.exports = { pickClaude, stopAll, findClaude, buildPrompt, startJob, stopJob, isRunning, isStopped, setChild, recoverStaleLock, claim, release, noteLine, resultFile, ALLOWED_TOOLS, ROOT };
