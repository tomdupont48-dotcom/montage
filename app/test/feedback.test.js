const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../lib/store');
const lib = require('../lib/ia/library');
const { setVerdict } = require('../lib/feedback');
const { allTools } = require('../lib/ia/toolbox');

function setup(by = 'ia') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-'));
  const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  const good = lib.addExample(iaDir, { kind: 'short', consigne: 'zoom', ops: [{ outil: 'zoom', t: 1, force: 1.2 }], auteur: 'ia', verdict: 'bon' });
  const ex = lib.addExample(iaDir, { kind: 'short', consigne: 'zoom ici', ops: [{ outil: 'zoom', t: 3, force: 1.4 }], auteur: by === 'claude' ? 'claude' : 'ia' });
  const n = store.addNote(d, { version: 1, start: 3, text: 'zoom ici' });
  store.updateNote(d, n.id, { state: 'fait', doneIn: 2, by, exampleId: by === 'claude' ? null : ex, claudeExampleId: by === 'claude' ? ex : null });
  return { d, iaDir, id: n.id, ex, good };
}
const note = (d, id) => store.loadNotes(d).find(n => n.id === id);
const example = (iaDir, id) => lib.loadExamples(iaDir).find(e => e.id === id);

test('👍 marque la note et son exemple', () => {
  const { d, iaDir, id, ex } = setup();
  setVerdict(d, id, { verdict: 'bon' }, iaDir);
  assert.strictEqual(note(d, id).verdict, 'bon');
  assert.strictEqual(example(iaDir, ex).verdict, 'bon');
});

test('👎 sans phrase est refusé', () => {
  const { d, iaDir, id } = setup();
  assert.throws(() => setVerdict(d, id, { verdict: 'pas_bon', raison: '  ' }, iaDir), /raison_manquante/);
});

test('👎 renvoie la note chez Claude avec la phrase, sans rien interdire', () => {
  const { d, iaDir, id, ex, good } = setup();
  const before = allTools(iaDir).tools.size;
  setVerdict(d, id, { verdict: 'pas_bon', raison: 'trop fort' }, iaDir);
  const n = note(d, id);
  assert.strictEqual(n.state, 'a_faire'); assert.strictEqual(n.forceClaude, true); assert.strictEqual(n.correction, 'trop fort');
  assert.strictEqual(n.text, 'zoom ici');
  const e = example(iaDir, ex);
  assert.strictEqual(e.verdict, 'pas_bon'); assert.strictEqual(e.raison, 'trop fort');
  assert.strictEqual(example(iaDir, good).verdict, 'bon');
  assert.strictEqual(allTools(iaDir).tools.size, before);
  assert.ok(allTools(iaDir).tools.has('zoom'));
});

test('changer d’avis (👎 puis 👍) avant le renvoi remet la note faite', () => {
  const { d, iaDir, id, ex } = setup();
  setVerdict(d, id, { verdict: 'pas_bon', raison: 'trop fort' }, iaDir);
  setVerdict(d, id, { verdict: 'bon' }, iaDir);
  const n = note(d, id);
  assert.strictEqual(n.state, 'fait'); assert.strictEqual(n.forceClaude, false); assert.strictEqual(n.correction, null);
  assert.strictEqual(example(iaDir, ex).verdict, 'bon');
});

test('une note faite par Claude reçoit aussi 👍/👎 sur son exemple', () => {
  const { d, iaDir, id, ex } = setup('claude');
  setVerdict(d, id, { verdict: 'bon' }, iaDir);
  assert.strictEqual(example(iaDir, ex).verdict, 'bon');
});

test('une note pas encore faite ne peut pas être notée', () => {
  const { d, iaDir } = setup();
  const n = store.addNote(d, { version: 1, start: 1, text: 'x' });
  assert.throws(() => setVerdict(d, n.id, { verdict: 'bon' }, iaDir), /pas_faite/);
});

test('la phrase du 👎 arrive dans le message à Claude', () => {
  const { noteLine } = require('../lib/job');
  const line = noteLine({ id: 'x', start: 3, end: null, text: 'zoom ici', correction: 'trop fort' });
  assert.match(line, /trop fort/);
  assert.match(line, /pas précisément/);
});
