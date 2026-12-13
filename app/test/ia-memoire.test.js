const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const m = require('../lib/ia/memoire');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));

test('retenir un fait : un fichier par souvenir, et un sommaire', () => {
  const d = tmp();
  const name = m.saveMemoire(d, { description: 'Le pop toujours discret', type: 'gout', pourquoi: 'Tom trouve le pop trop fort', comment: 'gain -16 dB environ' });
  assert.ok(fs.existsSync(path.join(d, 'memoire', name + '.md')));
  const idx = fs.readFileSync(path.join(d, 'memoire', 'MEMOIRE.md'), 'utf8');
  assert.match(idx, /Le pop toujours discret/);
  const l = m.listMemoire(d);
  assert.strictEqual(l.length, 1);
  assert.deepStrictEqual([l[0].type, l[0].pourquoi, l[0].comment], ['gout', 'Tom trouve le pop trop fort', 'gain -16 dB environ']);
});

test('même nom = mise à jour, pas de doublon ; effacer', () => {
  const d = tmp();
  const n = m.saveMemoire(d, { name: 'pop-discret', description: 'pop discret', type: 'gout' });
  m.saveMemoire(d, { name: 'pop-discret', description: 'pop très discret', type: 'gout' });
  assert.strictEqual(m.listMemoire(d).length, 1);
  assert.strictEqual(m.listMemoire(d)[0].description, 'pop très discret');
  assert.strictEqual(m.deleteMemoire(d, n), true);
  assert.strictEqual(m.listMemoire(d).length, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(d, 'memoire', 'MEMOIRE.md'), 'utf8'), /pop/);
  assert.strictEqual(m.deleteMemoire(d, 'inconnu'), false);
});

test('un nom dangereux ne sort jamais du dossier memoire', () => {
  const d = tmp();
  const n = m.saveMemoire(d, { name: '../../x', description: 'test', type: 'consigne' });
  assert.match(n, /^[a-z0-9-]+$/);
  assert.ok(fs.existsSync(path.join(d, 'memoire', n + '.md')));
  assert.strictEqual(m.deleteMemoire(d, '../MEMOIRE'), false);
  assert.throws(() => m.saveMemoire(d, { description: '   ' }), /description/);
});

test('le texte pour le modèle liste les souvenirs ; type inconnu → consigne', () => {
  const d = tmp();
  m.saveMemoire(d, { description: 'Accroche en 2 lignes', type: 'bizarre', comment: 'toujours au début' });
  const t = m.memoireText(d);
  assert.match(t, /Accroche en 2 lignes/); assert.match(t, /toujours au début/);
  assert.strictEqual(m.listMemoire(d)[0].type, 'consigne');
  assert.strictEqual(m.memoireText(tmp()), '');
});

test('goûts lus dans la mémoire de Claude (feedback seulement), dossier absent → []', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'a.md'), '---\nname: a\ndescription: textes doux, pas de jaune vif\nmetadata:\n  type: feedback\n---\n\ncorps');
  fs.writeFileSync(path.join(d, 'b.md'), '---\nname: b\ndescription: projet X\nmetadata:\n  type: project\n---\n');
  fs.writeFileSync(path.join(d, 'MEMORY.md'), '- index');
  assert.deepStrictEqual(m.claudeGouts(d), ['textes doux, pas de jaune vif']);
  assert.deepStrictEqual(m.claudeGouts(path.join(d, 'nope')), []);
});

test('un souvenir nommé « mémoire » ne disparaît pas dans le sommaire', () => {
  const d = tmp();
  const n = m.saveMemoire(d, { name: 'MEMOIRE', description: 'Mémoire visuelle', type: 'gout' });
  assert.notStrictEqual(n.toLowerCase(), 'memoire');
  assert.strictEqual(m.listMemoire(d).length, 1);
});
