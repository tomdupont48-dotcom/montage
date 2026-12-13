const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const appareils = require('../lib/remote/appareils');
const { startRemote } = require('../lib/remote/server');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tel-'));

function req(port, method, url, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d }));
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

async function setup(extra = {}) {
  const d = tmp();
  const file = path.join(d, 'telephone.json');
  const proj = path.join(d, 'projet'); fs.mkdirSync(path.join(proj, '.montage'), { recursive: true });
  const video = path.join(proj, '.montage', 'v1.mp4'); fs.writeFileSync(video, Buffer.from('0123456789'));
  const secret = path.join(d, 'secret.txt'); fs.writeFileSync(secret, 'non');
  const staticDir = path.join(d, 'mobile'); fs.mkdirSync(staticDir); fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html>page');
  const actions = { 'list-notes': async dir => [{ dir }], 'open-project': async () => ({ url: 'montage://f/' + encodeURIComponent(video) }), boum: async () => { throw new Error('raté'); } };
  const srv = await startRemote({ port: 0, host: '127.0.0.1', actions, appareilsFile: file, allowFile: p => path.resolve(p).startsWith(proj), staticDir, ...extra });
  return { d, file, video, secret, srv, port: srv.port };
}
async function paired(s) {
  const code = appareils.newCode(s.file);
  const r = await req(s.port, 'GET', '/p/' + code);
  return /[?]t=([\w-]+)/.exec(r.headers.location)[1];
}

test('jumelage : le lien marche une seule fois, puis refusé ; code expiré refusé', async () => {
  const s = await setup();
  try {
    const code = appareils.newCode(s.file);
    const r1 = await req(s.port, 'GET', '/p/' + code);
    assert.strictEqual(r1.status, 302); assert.match(r1.headers.location, /^\/[?]t=[\w-]{30,}/);
    const r2 = await req(s.port, 'GET', '/p/' + code);
    assert.strictEqual(r2.status, 410); assert.match(r2.body, /Nouveau QR code/);
    const c2 = appareils.newCode(s.file, { now: Date.now() - 11 * 60000 });
    assert.strictEqual((await req(s.port, 'GET', '/p/' + c2)).status, 410);
    assert.strictEqual(appareils.list(s.file).length, 1);
  } finally { await s.srv.close(); }
});

test('sans jeton : 401 et rien ; avec jeton : actions, erreurs propres, action inconnue 404', async () => {
  const s = await setup();
  try {
    assert.strictEqual((await req(s.port, 'POST', '/api/list-notes', { body: { args: ['X'] } })).status, 401);
    assert.strictEqual((await req(s.port, 'POST', '/api/list-notes', { body: { args: ['X'] }, headers: { authorization: 'Bearer faux' } })).status, 401);
    const t = await paired(s);
    const H = { authorization: 'Bearer ' + t };
    const ok = await req(s.port, 'POST', '/api/list-notes', { body: { args: ['X'] }, headers: H });
    assert.deepStrictEqual(JSON.parse(ok.body), { ok: true, value: [{ dir: 'X' }] });
    const err = await req(s.port, 'POST', '/api/boum', { body: { args: [] }, headers: H });
    assert.deepStrictEqual(JSON.parse(err.body), { ok: false, error: 'raté' });
    assert.strictEqual((await req(s.port, 'POST', '/api/choose-folder', { body: { args: [] }, headers: H })).status, 404);
    const url = JSON.parse((await req(s.port, 'POST', '/api/open-project', { body: { args: [] }, headers: H })).body).value.url;
    assert.match(url, /^\/f\//);   // adresses montage:// traduites pour le téléphone
    assert.strictEqual((await req(s.port, 'GET', '/')).status, 200);   // la page elle-même est libre
  } finally { await s.srv.close(); }
});

test('fichiers : seulement dans les projets, Range, jamais ailleurs', async () => {
  const s = await setup();
  try {
    const t = await paired(s);
    const f = p => '/f/' + encodeURIComponent(p) + '?t=' + t;
    assert.strictEqual((await req(s.port, 'GET', '/f/' + encodeURIComponent(s.video))).status, 401);
    const full = await req(s.port, 'GET', f(s.video));
    assert.strictEqual(full.status, 200); assert.strictEqual(full.body, '0123456789');
    const part = await req(s.port, 'GET', f(s.video), { headers: { range: 'bytes=2-4' } });
    assert.strictEqual(part.status, 206); assert.strictEqual(part.body, '234');
    assert.strictEqual((await req(s.port, 'GET', f(s.secret))).status, 403);
    assert.strictEqual((await req(s.port, 'GET', f(path.join(path.dirname(s.video), '..', '..', 'secret.txt')))).status, 403);
  } finally { await s.srv.close(); }
});

test('direct : le téléphone reçoit les événements ; révoqué → coupé et 401', async () => {
  const s = await setup();
  try {
    const t = await paired(s);
    const got = [];
    const stream = await new Promise(resolve => {
      const r = http.get({ host: '127.0.0.1', port: s.port, path: '/events?t=' + t }, res => { res.setEncoding('utf8'); res.on('data', c => got.push(c)); resolve({ res, r }); });
    });
    await new Promise(r => setTimeout(r, 100));
    s.srv.broadcast('job-done', 'X', { ok: true });
    await new Promise(r => setTimeout(r, 100));
    assert.match(got.join(''), /"type":"job-done"/);
    const id = appareils.list(s.file)[0].id;
    appareils.revoke(s.file, id);
    const ended = new Promise(r => stream.res.on('end', r));
    s.srv.broadcast('job-log', 'X', 'secret');
    await ended;
    assert.doesNotMatch(got.join(''), /secret/);
    assert.strictEqual((await req(s.port, 'POST', '/api/list-notes', { body: { args: ['X'] }, headers: { authorization: 'Bearer ' + t } })).status, 401);
  } finally { await s.srv.close(); }
});

test('port déjà pris → erreur claire', async () => {
  const s = await setup();
  try {
    await assert.rejects(startRemote({ port: s.port, host: '127.0.0.1', actions: {}, appareilsFile: s.file, allowFile: () => false, staticDir: s.d }), /port .* déjà utilisé/);
  } finally { await s.srv.close(); }
});
