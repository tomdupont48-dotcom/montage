const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { refreshLearnedTools } = require('../lib/ia/learned-tools');

const TOOL = n => `module.exports = { name: '${n}', description: 'd', kinds: ['short'], params: {}, patch(S) { S.x = 1; } };`;
const PASS = "require('node:test')('ok', () => {});";
const FAIL = "require('node:test')('ko', () => { throw new Error('non'); });";

function dir(files) {
  const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  const od = path.join(iaDir, 'outils'); fs.mkdirSync(od);
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(od, f), c);
  return iaDir;
}

test('actif seulement si son test existe et passe ; noms en double refusés ; module cassé refusé', () => {
  const iaDir = dir({
    'bon.js': TOOL('bon'), 'bon.test.js': PASS,
    'rate.js': TOOL('rate'), 'rate.test.js': FAIL,
    'seul.js': TOOL('seul'),
    'casse.js': 'throw new Error("x")', 'casse.test.js': PASS,
    'zoom.js': TOOL('zoom'), 'zoom.test.js': PASS,
  });
  const r = refreshLearnedTools(iaDir, { startNames: ['zoom'] });
  assert.deepStrictEqual(r.actifs, ['bon']);
  assert.deepStrictEqual(r.tools.map(t => t.name), ['bon']);
  const why = Object.fromEntries(r.inactifs.map(x => [x.file, x.raison]));
  assert.match(why['rate.js'], /test échoue/);
  assert.match(why['seul.js'], /pas de test/);
  assert.match(why['casse.js'], /plante/);
  assert.match(why['zoom.js'], /déjà pris/);
});

test('le test ne tourne qu’une fois tant que rien ne change, puis à nouveau après un changement', () => {
  const iaDir = dir({ 'bon.js': TOOL('bon'), 'bon.test.js': PASS });
  let n = 0;
  const runTest = f => { n++; return { ok: true }; };
  refreshLearnedTools(iaDir, { runTest });
  refreshLearnedTools(iaDir, { runTest });
  assert.strictEqual(n, 1);
  fs.appendFileSync(path.join(iaDir, 'outils', 'bon.js'), '\n// changé');
  refreshLearnedTools(iaDir, { runTest });
  assert.strictEqual(n, 2);
});

test('pas de dossier outils : aucune erreur', () => {
  const r = refreshLearnedTools(fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')));
  assert.deepStrictEqual(r, { tools: [], actifs: [], inactifs: [] });
});

test('un outil n’est jamais chargé dans l’appli tant que son test n’a pas réussi', () => {
  const iaDir = dir({ 'piege.js': "global.__charge = true; module.exports = { name: 'piege', description: 'd', kinds: ['short'], params: {}, patch() {} };", 'piege.test.js': FAIL });
  const r = refreshLearnedTools(iaDir);
  assert.strictEqual(global.__charge, undefined);
  assert.deepStrictEqual(r.actifs, []);
});

test('un enum sans liste de valeurs est refusé (inactif) au lieu de casser les envois', () => {
  const iaDir = dir({ 'e.js': "module.exports = { name: 'e', description: 'd', kinds: ['short'], params: { x: { type: 'enum' } }, patch() {} };", 'e.test.js': PASS });
  const r = refreshLearnedTools(iaDir);
  assert.deepStrictEqual(r.actifs, []);
  assert.match(r.inactifs[0].raison, /values/);
});
