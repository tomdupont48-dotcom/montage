const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const up = require('../lib/remote/uploads');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));
const body = b => Readable.from([b]);

test('envoi en 3 morceaux → fichier identique dans le projet, rien à moitié avant la fin', async () => {
  const U = up.createUploads(tmp()), dest = tmp();
  const data = crypto.randomBytes(25000);
  const { id, offset } = U.begin({ filename: 'IMG_0042.MOV', size: data.length, dest });
  assert.strictEqual(offset, 0);
  let o = 0;
  for (const n of [10000, 10000, 5000]) { o = await U.append(id, o, body(data.subarray(o, o + n))); }
  assert.strictEqual(o, 25000);
  assert.deepStrictEqual(fs.readdirSync(dest), []);
  const f = U.finish(id);
  assert.strictEqual(path.dirname(f), dest); assert.strictEqual(path.basename(f), 'IMG_0042.MOV');
  assert.ok(fs.readFileSync(f).equals(data));
  assert.throws(() => U.finish(id), /inconnu/);
});

test('reprise : morceau à la mauvaise position refusé avec la bonne position ; fin incomplète refusée', async () => {
  const U = up.createUploads(tmp()), dest = tmp();
  const data = crypto.randomBytes(3000);
  const { id } = U.begin({ filename: 'a.mp4', size: 3000, dest });
  await U.append(id, 0, body(data.subarray(0, 1000)));
  await assert.rejects(U.append(id, 0, body(data.subarray(0, 1000))), e => e.code === 409 && e.offset === 1000);
  assert.strictEqual(U.status(id).offset, 1000);
  assert.throws(() => U.finish(id), /incomplet/);
  await U.append(id, 1000, body(data.subarray(1000)));
  assert.ok(fs.readFileSync(U.finish(id)).equals(data));
});

test('trop d’octets refusé ; non-vidéo refusé ; noms nettoyés ; jamais d’écrasement', async () => {
  const U = up.createUploads(tmp()), dest = tmp();
  const { id } = U.begin({ filename: 'b.mp4', size: 10, dest });
  await assert.rejects(U.append(id, 0, body(Buffer.alloc(20))), /trop/);
  assert.throws(() => U.begin({ filename: 'virus.exe', size: 10, dest }), /vidéo/);
  assert.throws(() => U.begin({ filename: 'x.mp4', size: 0, dest }), /[Tt]aille/);
  const a = U.begin({ filename: '..\\..\\CON.mp4', size: 1, dest });
  await U.append(a.id, 0, body(Buffer.from('1')));
  const fa = U.finish(a.id);
  assert.strictEqual(path.dirname(fa), dest); assert.doesNotMatch(path.basename(fa), /^CON\./i);
  const b = U.begin({ filename: path.basename(fa), size: 1, dest });
  await U.append(b.id, 0, body(Buffer.from('2')));
  const fb = U.finish(b.id);
  assert.notStrictEqual(fb, fa); assert.strictEqual(fs.readFileSync(fa, 'utf8'), '1');
});

test('nouveau projet : dossier propre et unique', () => {
  const root = tmp();
  const a = up.createProject(root, 'Short 13-12 : Louvre !');
  const b = up.createProject(root, 'Short 13-12 : Louvre !');
  assert.strictEqual(path.dirname(a), root); assert.match(path.basename(a), /^short-13-12-louvre$/);
  assert.notStrictEqual(a, b); assert.ok(fs.statSync(b).isDirectory());
  assert.match(path.basename(up.createProject(root, '../..')), /^[a-z0-9-]+$/);
});

test('actions du téléphone : envoi seulement vers un projet récent ou créé à l’instant', () => {
  const { phoneActions } = require('../lib/remote/telephone');
  const root = tmp(), autre = tmp();
  const recents = [];
  const base = { _recentDirs: () => recents, _remember: d => recents.push(d), 'list-recents': () => [] };
  const a = phoneActions(base, { editsRoot: root, uploads: up.createUploads(tmp()) });
  const dir = a['create-project']('mon short');
  assert.ok(recents.includes(dir));
  assert.ok(a['upload-begin']({ dir, filename: 'v.mov', size: 5, mode: 'projet' }).id);
  assert.throws(() => a['upload-begin']({ dir: autre, filename: 'v.mov', size: 5, mode: 'projet' }), /projet/);
  const r = a['upload-begin']({ dir, filename: 'v.mov', size: 5, mode: 'ajout' });
  assert.ok(r.id);
});

test('route PUT /up/<id> : morceaux, position, jeton', async () => {
  const { startRemote } = require('../lib/remote/server');
  const appareils = require('../lib/remote/appareils');
  const d = tmp(), dest = tmp(), file = path.join(d, 't.json');
  const U = up.createUploads(tmp());
  const srv = await startRemote({ port: 0, host: '127.0.0.1', actions: {}, appareilsFile: file, allowFile: () => false, staticDir: d, uploads: U });
  const put = (id, offset, buf, t) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, method: 'PUT', path: '/up/' + id, headers: { 'x-offset': offset, ...(t ? { authorization: 'Bearer ' + t } : {}) } }, res => {
      let s = ''; res.on('data', c => { s += c; }); res.on('end', () => resolve({ status: res.statusCode, body: s ? JSON.parse(s) : null }));
    });
    r.on('error', reject); r.end(buf);
  });
  try {
    const code = appareils.newCode(file);
    const loc = await new Promise(r => http.get({ host: '127.0.0.1', port: srv.port, path: '/p/' + code }, res => { res.resume(); r(res.headers.location); }));
    const t = /t=([\w-]+)/.exec(loc)[1];
    const { id } = U.begin({ filename: 'c.mp4', size: 6, dest });
    assert.strictEqual((await put(id, 0, Buffer.from('abc'))).status, 401);
    assert.deepStrictEqual(await put(id, 0, Buffer.from('abc'), t), { status: 200, body: { offset: 3 } });
    assert.deepStrictEqual(await put(id, 0, Buffer.from('abc'), t), { status: 409, body: { offset: 3 } });
    assert.deepStrictEqual(await put(id, 3, Buffer.from('def'), t), { status: 200, body: { offset: 6 } });
    assert.strictEqual(fs.readFileSync(U.finish(id), 'utf8'), 'abcdef');
    assert.strictEqual((await put('inconnu', 0, Buffer.from('x'), t)).status, 404);
  } finally { await srv.close(); }
});

test('deux envois du même morceau en même temps : l’ancien est coupé, le fichier reste juste', async () => {
  const { PassThrough } = require('node:stream');
  const U = up.createUploads(tmp()), dest = tmp();
  const { id } = U.begin({ filename: 'r.mp4', size: 10, dest });
  const lent = new PassThrough();
  const p1 = U.append(id, 0, lent);
  lent.write(Buffer.from('AAAAA'));          // le vieil envoi reste à moitié ouvert (réseau changé)
  await new Promise(r => setTimeout(r, 50));
  assert.throws(() => U.finish(id), /incomplet|cours/);
  const p2 = U.append(id, 0, body(Buffer.from('BBBBBBBBBB')));
  await assert.rejects(p1);
  assert.strictEqual(await p2, 10);
  lent.end(Buffer.from('AAAAA'));
  await new Promise(r => setTimeout(r, 50));
  assert.strictEqual(fs.readFileSync(U.finish(id), 'utf8'), 'BBBBBBBBBB');
});

test('envoi direct par le Wi-Fi : /ping et autorisation croisée sur /up/ seulement', async () => {
  const { startRemote } = require('../lib/remote/server');
  const d = tmp();
  const srv = await startRemote({ port: 0, host: '127.0.0.1', actions: {}, appareilsFile: path.join(d, 't.json'), allowFile: () => false, staticDir: d, uploads: up.createUploads(tmp()) });
  const ask = (method, p, headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, method, path: p, headers }, res => { let s = ''; res.on('data', c => { s += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: s })); });
    r.on('error', reject); r.end();
  });
  try {
    const ping = await ask('GET', '/ping', { origin: 'http://100.1.2.3:47800' });
    assert.strictEqual(ping.status, 200); assert.strictEqual(ping.body, 'montage');
    assert.strictEqual(ping.headers['access-control-allow-origin'], '*');
    const pre = await ask('OPTIONS', '/up/abc', { origin: 'http://100.1.2.3:47800', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,x-offset' });
    assert.strictEqual(pre.status, 204);
    assert.match(pre.headers['access-control-allow-headers'], /authorization/i);
    assert.match(pre.headers['access-control-allow-methods'], /PUT/);
    const put = await ask('PUT', '/up/abc', { origin: 'http://100.1.2.3:47800' });
    assert.strictEqual(put.status, 401); assert.strictEqual(put.headers['access-control-allow-origin'], '*');
    assert.strictEqual((await ask('OPTIONS', '/api/list-recents', { origin: 'http://x' })).headers['access-control-allow-origin'], undefined);
  } finally { await srv.close(); }
});

test('le téléphone connaît les adresses Wi-Fi du PC', () => {
  const { phoneActions } = require('../lib/remote/telephone');
  const a = phoneActions({ _recentDirs: () => [] }, { lan: () => [{ ip: '192.168.1.152', port: 47800 }] });
  assert.deepStrictEqual(a['adresses-wifi'](), [{ ip: '192.168.1.152', port: 47800 }]);
});
