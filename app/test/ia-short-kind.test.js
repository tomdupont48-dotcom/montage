const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sk = require('../lib/ia/short-kind');
const { loadTools } = require('../lib/ia/registry');
const { readBlock } = require('../lib/ia/patch');

const engine = __dirname; // contient fake-short.mjs
const ENGINE_FILE = 'fake-short.mjs';
const { tools } = loadTools([path.join(__dirname, '../lib/ia/tools/short')]);
const opts = (o = {}) => ({ engine, engineFile: ENGINE_FILE, cwd: os.tmpdir(), timeoutMs: 3000, ...o });

function project() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-'));
  fs.mkdirSync(path.join(d, 'source')); fs.mkdirSync(path.join(d, 'assets/images'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'data/spec-louvre.txt'), path.join(d, 'source/spec.js'));
  fs.copyFileSync(path.join(__dirname, 'data/timeline-louvre.json'), path.join(d, 'assets/timeline.json'));
  fs.writeFileSync(path.join(d, 'assets/images/couronne.jpg'), 'x');
  return d;
}

test('buildCtx lit la timeline, le spec et les fichiers du projet', () => {
  const d = project();
  const ctx = sk.buildCtx(d, { engine });
  assert.strictEqual(ctx.kind, 'short');
  assert.ok(ctx.duration > 30);
  assert.ok(ctx.spec.zoom.keys.length > 3);
  assert.ok(ctx.assets.includes('assets/images/couronne.jpg'));
});

test('applyOps garde une copie, ajoute au bloc, et cumule les passages', () => {
  const d = project();
  const before = fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');
  const ctx = sk.buildCtx(d, { engine });
  const r = sk.applyOps(d, [{ outil: 'zoom', t: 3, force: 1.3 }], tools, ctx);
  assert.strictEqual(fs.readFileSync(r.backup, 'utf8'), before);
  sk.applyOps(d, [{ outil: 'couper', t: 20, a: 21 }], tools, sk.buildCtx(d, { engine }));
  const ops = readBlock(fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8'));
  assert.deepStrictEqual(ops.map(o => o.outil), ['zoom', 'couper']);
});

test('applyOps : une op qui plante remet le fichier intact', () => {
  const d = project();
  const before = fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');
  assert.throws(() => sk.applyOps(d, [{ outil: 'scene_retirer', t: 33 }], tools, sk.buildCtx(d, { engine })), /ia_spec_invalide/);
  assert.strictEqual(fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8'), before);
});

test('render rend le mp4 (pas le poster), prépare si demandé', async () => {
  const d = project();
  const mp4 = await sk.render(d, opts({ prepare: true }));
  assert.strictEqual(path.basename(mp4), 'essai.mp4');
  assert.deepStrictEqual(fs.readFileSync(path.join(d, 'moteur.log'), 'utf8').trim().split('\n'), ['prepare', 'all']);
});

test('rendu planté, sans mp4 ou trop long → erreur, puis restore remet le spec octet pour octet', async () => {
  const d = project();
  const before = fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8');
  const { backup } = sk.applyOps(d, [{ outil: 'zoom', t: 3, force: 1.3 }], tools, sk.buildCtx(d, { engine }));
  await assert.rejects(sk.render(d, opts({ env: { FAKE_SHORT: 'crash' } })), /rendu_echec/);
  await assert.rejects(sk.render(d, opts({ env: { FAKE_SHORT: 'nomp4' } })), /rendu_echec/);
  await assert.rejects(sk.render(d, opts({ env: { FAKE_SHORT: 'slow' }, timeoutMs: 300 })), /rendu_echec/);
  sk.restore(d, backup);
  assert.strictEqual(fs.readFileSync(path.join(d, 'source/spec.js'), 'utf8'), before);
});

test('initShort enchaîne init, words, prepare', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vide-'));
  fs.writeFileSync(path.join(d, 'rush.mov'), 'x');
  await sk.initShort(d, path.join(d, 'rush.mov'), opts());
  assert.deepStrictEqual(fs.readFileSync(path.join(d, 'moteur.log'), 'utf8').trim().split('\n'), ['init', 'words', 'prepare']);
  assert.strictEqual(sk.buildCtx(d, { engine }).kind, 'short');
});
