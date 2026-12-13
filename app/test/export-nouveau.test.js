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

test('export : jamais dans un projet (rush, version) même si on confirme « Remplacer »', async () => {
  const dir = tmp(), root = tmp();
  fs.mkdirSync(path.join(dir, 'output')); fs.writeFileSync(path.join(dir, 'output', 'r.mp4'), 'RENDU');
  fs.writeFileSync(path.join(dir, 'IMG_1.MOV'), 'RUSH');
  project.registerVersion(dir, path.join(dir, 'output', 'r.mp4'), []);
  const autre = path.join(root, 'autre'); fs.mkdirSync(autre, { recursive: true }); fs.writeFileSync(path.join(autre, 'x.mp4'), 'AUTRE');
  for (const cible of [path.join(dir, 'IMG_1.MOV'), path.join(dir, 'nouveau.mp4'), path.join(autre, 'x.mp4')]) {
    const a = createActions({ userData: tmp(), editsRoot: root, pc: { saveFile: async () => cible } });
    await assert.rejects(a['export-version'](dir, 1), /projet/);
  }
  assert.strictEqual(fs.readFileSync(path.join(dir, 'IMG_1.MOV'), 'utf8'), 'RUSH');
  assert.strictEqual(fs.readFileSync(path.join(autre, 'x.mp4'), 'utf8'), 'AUTRE');
});

test('nouveau montage : une copie ratée ne laisse pas de projet à moitié', async () => {
  const src = tmp(), root = tmp();
  fs.writeFileSync(path.join(src, 'a.mp4'), 'ok');
  const a = createActions({ userData: tmp(), editsRoot: root });
  await assert.rejects(a['new-project']('raté', [path.join(src, 'a.mp4'), path.join(src, 'absent.mp4')]));
  assert.deepStrictEqual(fs.readdirSync(root), []);
  assert.deepStrictEqual(a._recentDirs(), []);
});

test('téléphone : /f/?dl=1 propose le fichier en téléchargement (sans tout garder en mémoire)', async () => {
  const http = require('node:http');
  const { startRemote } = require('../lib/remote/server');
  const appareils = require('../lib/remote/appareils');
  const d = tmp(), file = path.join(d, 't.json'), vid = path.join(d, 'v1.mp4');
  fs.writeFileSync(vid, 'VIDEO');
  const srv = await startRemote({ port: 0, host: '127.0.0.1', actions: {}, appareilsFile: file, allowFile: p => p === vid, staticDir: d });
  try {
    const code = appareils.newCode(file);
    const loc = await new Promise(r => http.get({ host: '127.0.0.1', port: srv.port, path: '/p/' + code }, res => { res.resume(); r(res.headers.location); }));
    const t = /t=([\w-]+)/.exec(loc)[1];
    const get = q => new Promise(r => http.get({ host: '127.0.0.1', port: srv.port, path: '/f/' + encodeURIComponent(vid) + q }, res => { res.resume(); r(res.headers); }));
    assert.match((await get(`?t=${t}&dl=${encodeURIComponent('projet louvre v3.mp4')}`))['content-disposition'], /attachment; filename\*=UTF-8''projet%20louvre%20v3\.mp4/);
    assert.strictEqual((await get(`?t=${t}`))['content-disposition'], undefined);
  } finally { await srv.close(); }
});
