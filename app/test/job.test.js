const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../lib/store');
const project = require('../lib/project');
const job = require('../lib/job');

const FAKE = path.join(__dirname, 'fake-claude.js');
function setup({ withVersion = true } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'montage job é '));
  if (withVersion) {
    const src = path.join(d, 'output', 'rendu.mp4');
    fs.mkdirSync(path.dirname(src), { recursive: true });
    fs.writeFileSync(src, 'V1');
    project.registerVersion(d, src, []);
    project.setTrackedRender(d, src);
  }
  return d;
}
const opts = (mode, extra = {}) => ({ claudePath: process.execPath, prefixArgs: [FAKE], cwd: os.tmpdir(), env: { FAKE_MODE: mode }, ...extra });

test('ok : note fait, note question avec texte, version v2 créée', async () => {
  const d = setup();
  const a = store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const b = store.addNote(d, { version: 1, start: 3, end: null, text: 'change ça' });
  const { done } = job.startJob(d, opts('ok'));
  const r = await done;
  assert.equal(r.ok, true, r.error);
  assert.equal(r.version.n, 2);
  const notes = Object.fromEntries(store.loadNotes(d).map(n => [n.id, n]));
  assert.equal(notes[a.id].state, 'fait');
  assert.equal(notes[b.id].state, 'question');
  assert.match(notes[b.id].question, /visage/);
  assert.deepEqual(project.listVersions(d)[1].noteIds, [a.id]);
  assert.ok(!fs.existsSync(path.join(d, '.montage', 'job.lock')));
  assert.ok(!fs.existsSync(path.join(d, '.montage', 'result.json')));
});

test('crash : notes en echec, verrou supprimé, journal présent', async () => {
  const d = setup();
  const a = store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const r = await job.startJob(d, opts('crash')).done;
  assert.equal(r.ok, false);
  assert.match(r.error, /boum/);
  const n = store.loadNotes(d).find(x => x.id === a.id);
  assert.equal(n.state, 'echec');
  assert.ok(n.error);
  assert.ok(!fs.existsSync(path.join(d, '.montage', 'job.lock')));
  assert.equal(fs.readdirSync(path.join(d, '.montage', 'logs')).length, 1);
});

test('silent : notes en echec', async () => {
  const d = setup();
  store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const r = await job.startJob(d, opts('silent')).done;
  assert.equal(r.ok, false);
  assert.equal(store.loadNotes(d)[0].state, 'echec');
});

test('deuxième startJob pendant slow lève deja_en_cours, stopJob remet a_faire', async () => {
  const d = setup();
  store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const { done } = job.startJob(d, opts('slow'));
  assert.throws(() => job.startJob(d, opts('slow')), /deja_en_cours/);
  assert.equal(job.isRunning(d), true);
  job.stopJob(d);
  const r = await done;
  assert.equal(r.ok, false);
  assert.equal(r.stopped, true);
  assert.equal(store.loadNotes(d)[0].state, 'a_faire');
  assert.equal(job.isRunning(d), false);
});

test('rien à faire : startJob lève rien_a_faire', () => {
  const d = setup();
  assert.throws(() => job.startJob(d, opts('ok')), /rien_a_faire/);
});

test('recoverStaleLock avec pid inexistant : notes en echec', () => {
  const d = setup();
  const a = store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  store.updateNote(d, a.id, { state: 'en_cours' });
  fs.writeFileSync(path.join(d, '.montage', 'job.lock'), JSON.stringify({ pid: 999999, startedAt: 'x', noteIds: [a.id] }));
  assert.equal(job.recoverStaleLock(d), true);
  assert.equal(store.loadNotes(d)[0].state, 'echec');
  assert.ok(!fs.existsSync(path.join(d, '.montage', 'job.lock')));
});

test('buildPrompt contient les instants au format 12,40 s et la ligne result.json', () => {
  const d = setup();
  const notes = [
    { id: 'n1', start: 12.4, end: 13.8, text: 'zoom plus fort', question: null, answer: null },
    { id: 'n2', start: null, end: null, text: 'musique trop forte', question: 'Partout ?', answer: 'oui partout' },
  ];
  const p = job.buildPrompt({ projectDir: d, mode: 'corrections', version: project.listVersions(d)[0], notes, rushes: [] });
  assert.match(p, /\[n1\] 12,40 s → 13,80 s : zoom plus fort/);
  assert.match(p, /\[n2\] note générale : musique trop forte/);
  assert.match(p, /oui partout/);
  assert.ok(p.includes(path.join(d, '.montage', 'result.json')));
  assert.match(p, /"state": "fait"\|"question"/);
});

test('premier montage : setTrackedRender appelé, v1 créée', async () => {
  const d = setup({ withVersion: false });
  fs.writeFileSync(path.join(d, 'rush.MOV'), 'R');
  store.addNote(d, { version: null, start: null, end: null, text: 'fais-moi un short' });
  const r = await job.startJob(d, opts('ok', { rushes: [path.join(d, 'rush.MOV')] })).done;
  assert.equal(r.ok, true, r.error);
  assert.equal(r.version.n, 1);
  assert.equal(project.trackedRender(d), path.join(d, 'output', 'rendu.mp4'));
  assert.equal(fs.readFileSync(path.join(d, 'rush.MOV'), 'utf8'), 'R');
});

test('corrections : un rendu à un autre chemin devient la vidéo suivie', async () => {
  const d = setup();
  const other = path.join(d, 'output', 'autre.mp4');
  fs.writeFileSync(other, 'OLD');
  project.setTrackedRender(d, other);
  store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const r = await job.startJob(d, opts('ok')).done;
  assert.equal(r.ok, true, r.error);
  assert.equal(project.trackedRender(d), path.join(d, 'output', 'rendu.mp4'));
});

test('.cmd : un chemin de projet avec espaces arrive entier à --add-dir', async () => {
  const d = setup();
  store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  const cmd = path.join(__dirname, '..', 'test-ui', 'fake-claude.cmd');
  const r = await job.startJob(d, { claudePath: cmd, cwd: os.tmpdir(), env: { FAKE_MODE: 'ok' } }).done;
  assert.equal(r.ok, true, r.error);
  const argv = JSON.parse(fs.readFileSync(path.join(d, '.montage', 'argv.json'), 'utf8'));
  assert.equal(argv[argv.indexOf('--add-dir') + 1], d);
  assert.equal(argv[argv.indexOf('--allowedTools') + 1], job.ALLOWED_TOOLS);
});

test("pickClaude ignore les fichiers sans extension exécutable", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-'));
  const sh = path.join(d, 'claude'); fs.writeFileSync(sh, '');
  const cmd = path.join(d, 'claude.cmd'); fs.writeFileSync(cmd, '');
  assert.equal(job.pickClaude([sh, cmd]), cmd);
  assert.equal(job.pickClaude([sh]), null);
});

test("verrou d'une autre session de l'appli (pid vivant réutilisé) : considéré orphelin", () => {
  const d = setup();
  const a = store.addNote(d, { version: 1, start: 1, end: 2, text: 'zoom' });
  store.updateNote(d, a.id, { state: 'en_cours' });
  fs.writeFileSync(path.join(d, '.montage', 'job.lock'), JSON.stringify({ pid: process.pid, owner: -1, startedAt: 'x', noteIds: [a.id] }));
  assert.equal(job.isRunning(d), false);
  assert.equal(job.recoverStaleLock(d), true);
  assert.equal(store.loadNotes(d)[0].state, 'echec');
});
