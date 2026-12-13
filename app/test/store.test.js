const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../lib/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'montage-store-'));

test('addNote crée une note a_faire avec id unique', () => {
  const d = tmp();
  const a = store.addNote(d, { version: 1, start: 1.2, end: 2.5, text: 'zoom' });
  const b = store.addNote(d, { version: 1, start: 3, end: null, text: 'texte' });
  assert.equal(a.state, 'a_faire');
  assert.notEqual(a.id, b.id);
  assert.equal(a.question, null);
  assert.equal(a.answer, null);
});

test('loadNotes relit ce qui a été écrit', () => {
  const d = tmp();
  assert.deepEqual(store.loadNotes(d), []);
  const a = store.addNote(d, { version: 1, start: 1.2, end: 2.5, text: 'zoom' });
  const notes = store.loadNotes(d);
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0], a);
});

test('updateNote change state et question', () => {
  const d = tmp();
  const a = store.addNote(d, { version: 1, start: 1, end: null, text: 'x' });
  const u = store.updateNote(d, a.id, { state: 'question', question: 'Lequel ?' });
  assert.equal(u.state, 'question');
  assert.equal(store.loadNotes(d)[0].question, 'Lequel ?');
});

test("updateNote id inconnu lève une erreur", () => {
  const d = tmp();
  assert.throws(() => store.updateNote(d, 'nope', { state: 'fait' }));
});

test('note générale : start et end null acceptés', () => {
  const d = tmp();
  const a = store.addNote(d, { version: null, start: null, end: null, text: 'musique trop forte' });
  assert.equal(a.start, null);
  assert.equal(a.end, null);
});

test("rien d'autre que .montage n'est écrit dans le projet", () => {
  const d = tmp();
  store.addNote(d, { version: 1, start: 1, end: null, text: 'x' });
  assert.deepEqual(fs.readdirSync(d), ['.montage']);
  for (const sub of ['cache', 'versions', 'logs']) assert.ok(fs.existsSync(path.join(d, '.montage', sub)));
});
