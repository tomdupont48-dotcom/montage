const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { outToSrc, srcToOut } = require('../lib/ia/timemap');
const { projectKind } = require('../lib/ia/kind');

const tl = { speed: 1.15, duration: 6, keeps: [[7.8333, 10.2333, 0], [10.2667, 10.9, 2.086957], [138.8667, 144.6333, 2.637681]] };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} ≉ ${b}`);

test('outToSrc suit les morceaux gardés et la vitesse', () => {
  near(outToSrc(tl, 0), 7.8333);
  near(outToSrc(tl, 1), 8.9833);
  near(outToSrc(tl, 3), 138.8667 + (3 - 2.637681) * 1.15);
  assert.strictEqual(outToSrc(tl, 999), null);
  assert.strictEqual(outToSrc(tl, -1), null);
});

test('srcToOut est l’inverse, null dans une coupe', () => {
  near(srcToOut(tl, 138.8667 + (3 - 2.637681) * 1.15), 3);
  near(srcToOut(tl, 7.8333), 0);
  assert.strictEqual(srcToOut(tl, 50), null);
});

function dirWith(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kind-'));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), 'x'); }
  return d;
}

test('projectKind reconnaît les types de projet', () => {
  assert.strictEqual(projectKind(dirWith(['source/spec.js', 'output/a.mp4'])), 'short');
  assert.strictEqual(projectKind(dirWith(['rush.mov'])), 'short-vide');
  assert.strictEqual(projectKind(dirWith(['scene.blend', 'out/a.mp4'])), '3d');
  assert.strictEqual(projectKind(dirWith(['jeu/Histoires.uproject'])), '3d');
  assert.strictEqual(projectKind(dirWith(['notes.txt', 'output/a.mp4'])), 'autre');
});
