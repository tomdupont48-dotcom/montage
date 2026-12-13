const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createActions } = require('../lib/actions');
const project = require('../lib/project');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'exp-'));

test('nouveau montage sur le PC : dossier créé dans edits, vidéos COPIÉES (originaux intacts), projet récent', async () => {
  const src = tmp(), root = tmp();
  fs.writeFileSync(path.join(src, 'IMG_1.MOV'), 'video-1'); fs.writeFileSync(path.join(src, 'b.mp4'), 'video-2');
  const a = createActions({ userData: tmp(), editsRoot: root, pc: { chooseVideos: async () => [path.join(src, 'IMG_1.MOV'), path.join(src, 'b.mp4')] } });
  const files = await a['choose-videos']();
  const dir = await a['new-project'](' Short Louvre ', files);
  assert.strictEqual(path.dirname(dir), root); assert.strictEqual(path.basename(dir), 'short-louvre');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['IMG_1.MOV', 'b.mp4']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'IMG_1.MOV'), 'utf8'), 'video-1');
  assert.ok(fs.existsSync(path.join(src, 'IMG_1.MOV')), 'original gardé');
  assert.strictEqual(a._recentDirs()[0], dir);
  await assert.rejects(a['new-project']('x', []), /vidéo/);
  await assert.rejects(a['new-project']('x', [path.join(src, 'note.txt')]), /vidéo/);
});

test('exporter une version : copie à l’endroit choisi, nom proposé, version intacte', async () => {
  const dir = tmp(), out = tmp();
  fs.mkdirSync(path.join(dir, 'output')); fs.writeFileSync(path.join(dir, 'output', 'r.mp4'), 'RENDU');
  project.registerVersion(dir, path.join(dir, 'output', 'r.mp4'), []);
  let propose = null, montre = null;
  const a = createActions({ userData: tmp(), pc: {
    saveFile: async def => { propose = def; return path.join(out, 'mon export.mp4'); }, showItemInFolder: p => { montre = p; } } });
  const r = await a['export-version'](dir, 1);
  assert.match(path.basename(propose), new RegExp(`^${path.basename(dir)} v1\\.mp4$`));
  assert.strictEqual(r, path.join(out, 'mon export.mp4'));
  assert.strictEqual(fs.readFileSync(r, 'utf8'), 'RENDU');
  assert.strictEqual(montre, r);
  assert.ok(fs.existsSync(project.listVersions(dir)[0].file));
  const b = createActions({ userData: tmp(), pc: { saveFile: async () => null } });
  assert.strictEqual(await b['export-version'](dir, 1), null);
  await assert.rejects(a['export-version'](dir, 9), /version/);
});

test('ces deux actions restent réservées au PC', () => {
  const { phoneActions } = require('../lib/remote/telephone');
  const p = phoneActions({ _recentDirs: () => [] });
  for (const k of ['new-project', 'choose-videos', 'export-version']) assert.strictEqual(p[k], undefined);
});
