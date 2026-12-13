const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../lib/store');
const project = require('../lib/project');
const lib = require('../lib/ia/library');
const { startSend } = require('../lib/send');
const { readBlock } = require('../lib/ia/patch');
const { startFake } = require('./fake-ollama');

const FAKE_CLAUDE = path.join(__dirname, 'fake-claude.js');

function setup() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'send é '));
  fs.mkdirSync(path.join(d, 'source')); fs.mkdirSync(path.join(d, 'assets/images'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'data/spec-louvre.txt'), path.join(d, 'source/spec.js'));
  fs.copyFileSync(path.join(__dirname, 'data/timeline-louvre.json'), path.join(d, 'assets/timeline.json'));
  const v1 = path.join(d, 'output', 'short.mp4');
  fs.mkdirSync(path.dirname(v1), { recursive: true }); fs.writeFileSync(v1, 'V1');
  project.registerVersion(d, v1, []); project.setTrackedRender(d, v1);
  return { d, iaDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')) };
}

// Le faux Ollama fait les notes qui contiennent « LOCAL », passe celles qui contiennent « CLAUDE ».
const reply = req => {
  const u = req.messages[1].content;
  if (/LOCAL/.test(u)) return { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.25 }], confiance: 0.9 };
  if (/MOITIE/.test(u)) return { etat: 'partiel', ops: [{ outil: 'zoom', t: 5, force: 1.2 }], reste: 'une carte animée', confiance: 0.9 };
  return { etat: 'inconnu', ops: [], raison: 'pas d’outil pour ça', confiance: 0.9 };
};

async function send(d, iaDir, f, { claude = 'recette', recetteMode, short = 'ok', settings = {} } = {}) {
  const { done } = startSend(d, {
    iaDir, claudePath: process.execPath, prefixArgs: [FAKE_CLAUDE], cwd: os.tmpdir(),
    env: { FAKE_MODE: claude, ...(recetteMode ? { FAKE_RECETTE: recetteMode } : {}) },
    engineOpts: { engine: __dirname, engineFile: 'fake-short.mjs', cwd: os.tmpdir(), env: { FAKE_SHORT: short }, timeoutMs: 5000 },
    settings: { base: f ? f.base : 'http://127.0.0.1:9', modele: 'qwen3:8b', embed: null, ...settings },
  });
  return done;
}
const notesById = d => Object.fromEntries(store.loadNotes(d).map(n => [n.id, n]));
const claudeRan = d => fs.existsSync(path.join(d, '.montage', 'argv.json'));

test('tout local : une version, Claude jamais lancé, exemple en mémoire', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const r = await send(d, iaDir, f);
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.version.n, 2);
    assert.ok(!claudeRan(d));
    const n = notesById(d)[a.id];
    assert.strictEqual(n.state, 'fait'); assert.strictEqual(n.by, 'ia'); assert.ok(n.exampleId);
    assert.strictEqual(lib.loadExamples(iaDir)[0].auteur, 'ia');
    assert.strictEqual(readBlock(fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8')).length, 1);
    assert.ok(!fs.existsSync(path.join(d, '.montage', 'job.lock')));
  } finally { await f.close(); }
});

test('mélange : Claude ne reçoit que ses notes, une seule version avec les deux, recette vérifiée', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const b = store.addNote(d, { version: 1, start: 8, text: 'CLAUDE fais une carte' });
    const r = await send(d, iaDir, f);
    assert.ok(r.ok, r.error);
    assert.strictEqual(project.listVersions(d).length, 2);
    assert.deepStrictEqual(project.listVersions(d)[1].noteIds.sort(), [a.id, b.id].sort());
    const prompt = fs.readFileSync(path.join(d, '.montage', 'prompt.txt'), 'utf8');
    const head = prompt.split("L'IA LOCALE DE L'APPLI")[0];
    assert.ok(head.includes(b.id) && !head.includes(a.id));
    assert.match(prompt, /recette/); assert.match(prompt, /- zoom \{/);
    const n = notesById(d);
    assert.strictEqual(n[a.id].by, 'ia'); assert.strictEqual(n[b.id].by, 'claude');
    assert.strictEqual(n[b.id].state, 'fait'); assert.match(n[b.id].iaRaison, /pas d’outil/);
    const cl = lib.loadExamples(iaDir).find(e => e.auteur === 'claude');
    assert.ok(cl); assert.strictEqual(cl.verifie, true);
  } finally { await f.close(); }
});

test('recette fausse → exemple gardé mais non vérifié ; sans recette → pas d’exemple Claude', async () => {
  for (const [mode, expect] of [['faux', false], ['aucune', null]]) {
    const { d, iaDir } = setup();
    const f = await startFake({ reply });
    try {
      store.addNote(d, { version: 1, start: 8, text: 'CLAUDE fais une carte' });
      const r = await send(d, iaDir, f, { recetteMode: mode });
      assert.ok(r.ok, r.error);
      const cl = lib.loadExamples(iaDir).find(e => e.auteur === 'claude');
      if (expect === null) assert.strictEqual(cl, undefined);
      else assert.strictEqual(cl.verifie, false);
    } finally { await f.close(); }
  }
});

test('note partielle : l’IA en fait une partie, Claude finit, by = ia+claude', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 5, text: 'MOITIE zoom et carte' });
    const r = await send(d, iaDir, f);
    assert.ok(r.ok, r.error);
    const n = notesById(d)[a.id];
    assert.strictEqual(n.by, 'ia+claude'); assert.strictEqual(n.state, 'fait');
    assert.match(fs.readFileSync(path.join(d, '.montage', 'prompt.txt'), 'utf8'), /il reste : une carte animée/);
  } finally { await f.close(); }
});

test('Ollama absent, ou IA coupée : tout chez Claude comme avant, sans requête', async () => {
  const { d, iaDir } = setup();
  const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
  const r = await send(d, iaDir, null);
  assert.ok(r.ok, r.error);
  assert.ok(claudeRan(d));
  assert.strictEqual(notesById(d)[a.id].by, 'claude');
  const s2 = setup();
  const f = await startFake({ reply });
  try {
    store.addNote(s2.d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const r2 = await send(s2.d, s2.iaDir, f, { settings: { actif: false } });
    assert.ok(r2.ok, r2.error);
    assert.strictEqual(f.requests.length, 0);
  } finally { await f.close(); }
});

test('Claude plante après un passage local réussi : version avec les notes locales, les autres en échec', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const b = store.addNote(d, { version: 1, start: 8, text: 'CLAUDE carte' });
    const r = await send(d, iaDir, f, { claude: 'crash' });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(project.listVersions(d)[1].noteIds, [a.id]);
    const n = notesById(d);
    assert.strictEqual(n[a.id].state, 'fait'); assert.strictEqual(n[b.id].state, 'echec');
  } finally { await f.close(); }
});

test('Claude ne répond que des questions : les notes locales sont quand même rendues', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const b = store.addNote(d, { version: 1, start: 8, text: 'CLAUDE carte' });
    const r = await send(d, iaDir, f, { claude: 'questions' });
    assert.ok(r.ok, r.error);
    const n = notesById(d);
    assert.strictEqual(n[a.id].state, 'fait'); assert.strictEqual(n[b.id].state, 'question');
    assert.strictEqual(project.listVersions(d).length, 2);
  } finally { await f.close(); }
});

test('rendu local qui plante : spec.js restauré, la note repart chez Claude dans le même envoi', async () => {
  const { d, iaDir } = setup();
  const before = fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const r = await send(d, iaDir, f, { short: 'crash' });
    assert.ok(r.ok, r.error);
    assert.ok(claudeRan(d));
    const n = notesById(d)[a.id];
    assert.strictEqual(n.by, 'claude'); assert.match(n.iaRaison, /rendu a échoué/);
    const after = fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');
    assert.ok(after.startsWith(before.replace(/\s*$/, '')));
    assert.strictEqual(readBlock(after).length, 0);
  } finally { await f.close(); }
});

test('projet 3D avec outils appris (run + final) : version sans Claude', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'trois-d-'));
  fs.writeFileSync(path.join(d, 'scene.blend'), 'x');
  const v1 = path.join(d, 'out', 'a.mp4'); fs.mkdirSync(path.dirname(v1)); fs.writeFileSync(v1, 'V1');
  project.registerVersion(d, v1, []); project.setTrackedRender(d, v1);
  const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  const od = path.join(iaDir, 'outils'); fs.mkdirSync(od);
  fs.writeFileSync(path.join(od, 'camera_3d.js'), "module.exports = { name: 'camera_3d', description: 'bouge la caméra', kinds: ['3d'], params: { x: { type: 'number', required: true } }, async run(ctx, p) { require('fs').writeFileSync(require('path').join(ctx.projectDir, 'cam.txt'), String(p.x)); } };");
  fs.writeFileSync(path.join(od, 'camera_3d.test.js'), "require('node:test')('ok', () => {});");
  fs.writeFileSync(path.join(od, 'rendu_3d.js'), "module.exports = { name: 'rendu_3d', description: 'rend', kinds: ['3d'], final: true, params: {}, async run(ctx) { const f = require('path').join(ctx.projectDir, 'out', 'b.mp4'); require('fs').writeFileSync(f, 'V2'); ctx.render = f; } };");
  fs.writeFileSync(path.join(od, 'rendu_3d.test.js'), "require('node:test')('ok', () => {});");
  const f = await startFake({ reply: { etat: 'fait', ops: [{ outil: 'camera_3d', x: 2 }], confiance: 0.9 } });
  try {
    store.addNote(d, { version: 1, start: null, text: 'recule la caméra' });
    const r = await send(d, iaDir, f);
    assert.ok(r.ok, r.error);
    assert.ok(!claudeRan(d));
    assert.strictEqual(fs.readFileSync(path.join(d, 'cam.txt'), 'utf8'), '2');
    assert.strictEqual(project.listVersions(d).length, 2);
  } finally { await f.close(); }
});

test('👎 sur une note de l’IA : renvoi chez Claude, sa recette devient la correction de l’exemple de l’IA', async () => {
  const { setVerdict } = require('../lib/feedback');
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    assert.ok((await send(d, iaDir, f)).ok);
    const exId = notesById(d)[a.id].exampleId;
    setVerdict(d, a.id, { verdict: 'pas_bon', raison: 'trop fort' }, iaDir);
    const r = await send(d, iaDir, f);
    assert.ok(r.ok, r.error);
    assert.ok(claudeRan(d));
    assert.match(fs.readFileSync(path.join(d, '.montage', 'prompt.txt'), 'utf8'), /trop fort/);
    const n = notesById(d)[a.id];
    assert.strictEqual(n.state, 'fait'); assert.strictEqual(n.by, 'claude'); assert.strictEqual(n.forceClaude, false);
    const e = lib.loadExamples(iaDir).find(x => x.id === exId);
    assert.strictEqual(e.verdict, 'pas_bon');
    assert.strictEqual(e.correction.auteur, 'claude');
    assert.strictEqual(e.correction.ops[0].force, 1.2);
  } finally { await f.close(); }
});

// ---------- relecture finale ----------
const job = require('../lib/job');
const waitFor = async (cond, ms = 10000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('délai'); await new Promise(r => setTimeout(r, 50)); } };
const specOf = d => fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');

test('une erreur inattendue ne laisse aucune note « en cours » et remet spec.js', async () => {
  const { d, iaDir } = setup();
  const before = specOf(d);
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const { done } = startSend(d, { iaDir, settings: { base: f.base, modele: 'qwen3:8b', embed: null },
      localPass: async () => { throw new Error('panne imprévue'); } });
    const r = await done;
    assert.strictEqual(r.ok, false);
    const n = notesById(d)[a.id];
    assert.strictEqual(n.state, 'echec'); assert.match(n.error, /panne imprévue/);
    assert.strictEqual(specOf(d), before);
    assert.ok(!job.isRunning(d));
  } finally { await f.close(); }
});

test('Arrêter pendant que Claude travaille : spec.js remis comme avant (pas de doublon au renvoi)', async () => {
  const { d, iaDir } = setup();
  const before = specOf(d);
  const f = await startFake({ reply });
  try {
    store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    store.addNote(d, { version: 1, start: 8, text: 'CLAUDE carte' });
    const p = send(d, iaDir, f, { claude: 'slow' });
    await waitFor(() => claudeRan(d));
    job.stopJob(d);
    const r = await p;
    assert.ok(r.stopped);
    assert.strictEqual(specOf(d), before);
    assert.ok(store.loadNotes(d).every(n => n.state === 'a_faire'));
  } finally { await f.close(); }
});

test('Arrêter pendant le passage de l’IA locale : elle s’arrête à la note suivante', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply, delayMs: 300 });
  try {
    for (const t of [2, 3, 4]) store.addNote(d, { version: 1, start: t, text: 'LOCAL zoom ' + t });
    const p = send(d, iaDir, f);
    await waitFor(() => f.requests.some(r => r.path === '/api/chat' || /chat/.test(r.url || '')) || f.requests.length >= 2);
    job.stopJob(d);
    const r = await p;
    assert.ok(r.stopped);
    assert.ok(f.requests.filter(q => JSON.stringify(q).includes('LOCAL')).length < 3);
    assert.strictEqual(project.listVersions(d).length, 1);
    assert.strictEqual(readBlock(specOf(d)).length, 0);
  } finally { await f.close(); }
});

test('Arrêter pendant le rendu local : le moteur est tué, aucune version', async () => {
  const { d, iaDir } = setup();
  const before = specOf(d);
  const f = await startFake({ reply });
  try {
    store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    const t0 = Date.now();
    const p = send(d, iaDir, f, { short: 'slow' });
    await waitFor(() => fs.existsSync(path.join(d, 'moteur.log')));
    job.stopJob(d);
    const r = await p;
    assert.ok(r.stopped);
    assert.ok(Date.now() - t0 < 4500, 'le moteur aurait dû être tué');
    assert.strictEqual(project.listVersions(d).length, 1);
    assert.strictEqual(specOf(d), before);
  } finally { await f.close(); }
});

test('Claude plante après avoir modifié spec.js : le rendu de secours ne garde que le travail de l’IA', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    store.addNote(d, { version: 1, start: 5, text: 'MOITIE zoom et carte' });
    store.addNote(d, { version: 1, start: 8, text: 'CLAUDE carte' });
    const r = await send(d, iaDir, f, { claude: 'editcrash' });
    assert.ok(r.ok, r.error);
    const txt = specOf(d);
    assert.ok(!txt.includes('CLAUDE-A-MOITIE'));
    assert.strictEqual(readBlock(txt).length, 1); // la note partielle n'est pas dans le rendu de secours
  } finally { await f.close(); }
});

test('👎 sur une note de l’IA : ses opérations quittent le bloc, Claude peut la refaire', async () => {
  const { setVerdict } = require('../lib/feedback');
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    const a = store.addNote(d, { version: 1, start: 3, text: 'LOCAL zoom ici' });
    assert.ok((await send(d, iaDir, f)).ok);
    assert.strictEqual(readBlock(specOf(d))[0]._note, a.id);
    setVerdict(d, a.id, { verdict: 'pas_bon', raison: 'trop fort' }, iaDir);
    assert.strictEqual(readBlock(specOf(d)).length, 0);
  } finally { await f.close(); }
});

test('deux notes faites par Claude dans le même envoi : les deux recettes justes sont vérifiées', async () => {
  const { d, iaDir } = setup();
  const f = await startFake({ reply });
  try {
    store.addNote(d, { version: 1, start: 4, text: 'CLAUDE une' });
    store.addNote(d, { version: 1, start: 9, text: 'CLAUDE deux' });
    assert.ok((await send(d, iaDir, f)).ok);
    const cl = lib.loadExamples(iaDir).filter(e => e.auteur === 'claude');
    assert.strictEqual(cl.length, 2);
    assert.ok(cl.every(e => e.verifie === true));
  } finally { await f.close(); }
});

test('Claude reçoit la mémoire de l’IA locale', async () => {
  const m = require('../lib/ia/memoire');
  const { d, iaDir } = setup();
  m.saveMemoire(iaDir, { description: 'Le pop toujours discret', type: 'gout' });
  const f = await startFake({ reply });
  try {
    store.addNote(d, { version: 1, start: 8, text: 'CLAUDE carte' });
    assert.ok((await send(d, iaDir, f)).ok);
    const prompt = fs.readFileSync(path.join(d, '.montage', 'prompt.txt'), 'utf8');
    assert.match(prompt, /Sa mémoire/); assert.match(prompt, /Le pop toujours discret/);
  } finally { await f.close(); }
});
