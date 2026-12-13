const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readBlock, writeBlock, evalSpec, START, END } = require('../lib/ia/patch');
const { validateOp, loadTools } = require('../lib/ia/registry');

const spec = fs.readFileSync(path.join(__dirname, 'data/spec-louvre.txt'), 'utf8');
const zoomTool = {
  name: 'zoom_test', description: 'x', kinds: ['short'],
  params: { t: { type: 'number', min: 0, max: 400, required: true }, force: { type: 'number', min: 1, max: 1.5 }, mode: { type: 'enum', values: ['a', 'b'] } },
  check: () => [],
  patch(S, p) { S.zoom = S.zoom || { keys: [] }; S.zoom.keys.push([p.t, p.force || 1.2, 400]); },
};
const boomTool = { name: 'boom', description: 'x', kinds: ['short'], params: {}, check: () => [], patch: () => { throw new Error('boum'); } };
const tools = new Map([[zoomTool.name, zoomTool], [boomTool.name, boomTool]]);

test('writeBlock ne touche à rien hors du bloc, et le remplace au lieu d’en ajouter', () => {
  const ops = [{ outil: 'zoom_test', t: 9, force: 1.3 }];
  const a = writeBlock(spec, ops, tools);
  assert.ok(a.startsWith(spec.replace(/\s*$/, '')));
  const b = writeBlock(a, [...ops, { outil: 'zoom_test', t: 10 }], tools);
  assert.strictEqual(b.split(START).length, 2);
  assert.ok(b.startsWith(spec.replace(/\s*$/, '')));
  assert.deepStrictEqual(readBlock(b), [...ops, { outil: 'zoom_test', t: 10 }]);
  assert.deepStrictEqual(readBlock(spec), []);
  assert.ok(b.includes(END));
});

test('evalSpec exécute le spec et le bloc', () => {
  const before = evalSpec(spec).SPEC.zoom.keys.length;
  const r = evalSpec(writeBlock(spec, [{ outil: 'zoom_test', t: 9.9, force: 1.3 }], tools));
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.SPEC.zoom.keys.length, before + 1);
  assert.deepStrictEqual(r.SPEC.zoom.keys.at(-1), [9.9, 1.3, 400]);
});

test('une op qui plante n’empêche pas les autres et est signalée', () => {
  const r = evalSpec(writeBlock(spec, [{ outil: 'boom' }, { outil: 'zoom_test', t: 9.9 }], tools));
  assert.strictEqual(r.errors.length, 1);
  assert.match(r.errors[0], /boom.*boum/);
  assert.deepStrictEqual(r.SPEC.zoom.keys.at(-1), [9.9, 1.2, 400]);
});

test('evalSpec sur un texte cassé renvoie une erreur, pas une exception', () => {
  const r = evalSpec('window.SPEC = {');
  assert.strictEqual(r.SPEC, null);
  assert.strictEqual(r.errors.length, 1);
});

test('validateOp refuse champ inconnu, borne, enum, manquant', () => {
  const ctx = {};
  assert.deepStrictEqual(validateOp(zoomTool, { outil: 'zoom_test', t: 3 }, ctx), []);
  assert.ok(validateOp(zoomTool, { outil: 'zoom_test', t: 3, couleur: 'x' }, ctx).length);
  assert.ok(validateOp(zoomTool, { outil: 'zoom_test', t: 3, force: 2 }, ctx).length);
  assert.ok(validateOp(zoomTool, { outil: 'zoom_test', t: 3, mode: 'c' }, ctx).length);
  assert.ok(validateOp(zoomTool, { outil: 'zoom_test', force: 1.2 }, ctx).length);
  assert.ok(validateOp(zoomTool, { outil: 'zoom_test', t: 'trois' }, ctx).length);
});

test('loadTools charge les bons modules et liste les cassés', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'outils-'));
  fs.writeFileSync(path.join(d, 'bon.js'), "module.exports = { name: 'bon', description: 'd', kinds: ['short'], params: {}, patch(S){} };");
  fs.writeFileSync(path.join(d, 'casse.js'), "throw new Error('raté');");
  fs.writeFileSync(path.join(d, 'mal.js'), "module.exports = { name: 'mal' };");
  fs.writeFileSync(path.join(d, 'bon.test.js'), "// test, pas un outil");
  const r = loadTools([d]);
  assert.deepStrictEqual([...r.tools.keys()], ['bon']);
  assert.deepStrictEqual(r.inactive.map(x => x.file).sort(), ['casse.js', 'mal.js']);
  assert.ok(r.inactive.every(x => x.raison));
});
