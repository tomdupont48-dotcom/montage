const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const project = require('../lib/project');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'montage-proj-'));
const touch = (d, rel, content = '') => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); return f; };

test('scanProject range rushes/images/sons/renders', () => {
  const d = tmp();
  touch(d, 'rush 1.MOV'); touch(d, 'source/b.mp4'); touch(d, 'assets/images/a.png'); touch(d, 'voix.wav');
  touch(d, 'output/final.mp4'); touch(d, 'out/film.mp4'); touch(d, '.montage/cache/x.mp4'); touch(d, 'node_modules/z.mp4');
  const s = project.scanProject(d);
  assert.deepEqual(s.rushes.map(f => path.relative(d, f)).sort(), ['rush 1.MOV', path.join('source', 'b.mp4')].sort());
  assert.deepEqual(s.images.map(f => path.basename(f)), ['a.png']);
  assert.deepEqual(s.sounds.map(f => path.basename(f)), ['voix.wav']);
  assert.deepEqual(s.renders.map(f => path.basename(f)).sort(), ['film.mp4', 'final.mp4']);
});

test('registerVersion copie en v1 puis v2', () => {
  const d = tmp();
  const src = touch(d, 'output/final.mp4', 'A');
  const v1 = project.registerVersion(d, src, []);
  const v2 = project.registerVersion(d, src, ['n1']);
  assert.equal(v1.n, 1); assert.equal(v2.n, 2);
  assert.equal(path.basename(v2.file), 'v2.mp4');
  assert.deepEqual(project.listVersions(d).map(v => v.n), [1, 2]);
  assert.deepEqual(v2.noteIds, ['n1']);
});

test('réécrire le mp4 source ne touche pas v1', () => {
  const d = tmp();
  const src = touch(d, 'output/final.mp4', 'A');
  const v1 = project.registerVersion(d, src, []);
  fs.writeFileSync(src, 'B');
  const v2 = project.registerVersion(d, src, []);
  assert.equal(fs.readFileSync(v1.file, 'utf8'), 'A');
  assert.equal(fs.readFileSync(v2.file, 'utf8'), 'B');
});

test('trackedRender mémorise le mp4 suivi', () => {
  const d = tmp();
  assert.equal(project.trackedRender(d), null);
  project.setTrackedRender(d, path.join(d, 'output', 'final.mp4'));
  assert.equal(project.trackedRender(d), path.join(d, 'output', 'final.mp4'));
});

test('loadWords lit timeline.json', () => {
  const d = tmp();
  touch(d, 'assets/timeline.json', JSON.stringify({ fps: 30, words: [{ text: 'Les', start: 0, end: 0.058, s0: 7.8, e0: 7.9 }] }));
  assert.deepEqual(project.loadWords(d), [{ text: 'Les', start: 0, end: 0.058 }]);
});

test('loadWords sans fichier renvoie []', () => {
  assert.deepEqual(project.loadWords(tmp()), []);
});

test('syncTracked : vidéo suivie changée → nouvelle version ; copie disparue → pas de plantage', () => {
  const d = tmp();
  const src = touch(d, 'output/final.mp4', 'A');
  project.registerVersion(d, src, []);
  project.setTrackedRender(d, src);
  assert.equal(project.syncTracked(d), null);
  fs.writeFileSync(src, 'BBBB');
  assert.equal(project.syncTracked(d).n, 2);
  fs.unlinkSync(path.join(d, '.montage', 'versions', 'v2.mp4'));
  assert.doesNotThrow(() => project.syncTracked(d));
});

test('la copie préparée (assets/) n’est pas une vidéo brute', () => {
  const fs2 = require('node:fs'), os2 = require('node:os'), p2 = require('node:path');
  const d = fs2.mkdtempSync(p2.join(os2.tmpdir(), 'scan-'));
  fs2.mkdirSync(p2.join(d, 'assets', 'images'), { recursive: true }); fs2.mkdirSync(p2.join(d, 'rushes'));
  for (const f of ['IMG_1.mov', 'assets/source.mp4', 'assets/images/a.jpg', 'rushes/b.mp4']) fs2.writeFileSync(p2.join(d, f), 'x');
  const s = require('../lib/project').scanProject(d);
  assert.deepStrictEqual(s.rushes.map(f => p2.relative(d, f).replace(/\\/g, '/')), ['IMG_1.mov', 'rushes/b.mp4']);
  assert.ok(s.images.some(f => f.endsWith('a.jpg')));
});
