const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const media = require('../lib/media');
const { makeFixture } = require('./fixtures');

test('probe donne durée ≈3 et fps 30', async () => {
  const { file } = makeFixture();
  const p = await media.probe(file);
  assert.ok(Math.abs(p.duration - 3) < 0.1, `durée ${p.duration}`);
  assert.equal(p.fps, 30);
  assert.equal(p.width, 320); assert.equal(p.height, 180);
});

test('probe vidéo tournée donne 180x320', async () => {
  const { file } = makeFixture({ rotate: 90 });
  const p = await media.probe(file);
  assert.equal(p.width, 180); assert.equal(p.height, 320);
});

test('ensureProxy marche dans un chemin avec espaces et accents, à l\'endroit', async () => {
  const { projectDir, file } = makeFixture({ rotate: 90 });
  const proxy = await media.ensureProxy(projectDir, file);
  assert.ok(fs.existsSync(proxy));
  const p = await media.probe(proxy);
  assert.ok(p.height > p.width, `${p.width}x${p.height}`);
  assert.ok(Math.abs(p.duration - 3) < 0.15);
});

test('ensureProxy deuxième appel réutilise le cache', async () => {
  const { projectDir, file } = makeFixture();
  const a = await media.ensureProxy(projectDir, file);
  const m1 = fs.statSync(a).mtimeMs;
  const b = await media.ensureProxy(projectDir, file);
  assert.equal(a, b);
  assert.equal(fs.statSync(b).mtimeMs, m1);
});

test('ensureWaveform renvoie ≈300 valeurs entre 0 et 1', async () => {
  const { projectDir, file } = makeFixture();
  const w = await media.ensureWaveform(projectDir, file);
  assert.ok(Math.abs(w.length - 300) <= 3, `longueur ${w.length}`);
  assert.ok(w.every(v => v >= 0 && v <= 1));
  assert.ok(Math.max(...w) > 0.1);
});

test('ensureThumbs count = 6', async () => {
  const { projectDir, file } = makeFixture();
  const t = await media.ensureThumbs(projectDir, file, { every: 0.5 });
  assert.equal(t.count, 6);
  assert.ok(fs.existsSync(t.sprite));
  assert.equal(t.h, 96);
});
