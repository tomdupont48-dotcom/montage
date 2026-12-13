const test = require('node:test');
const assert = require('node:assert');
const { startFake } = require('./fake-ollama');
const ollama = require('../lib/ia/ollama');

test('status : injoignable → ok:false sans exception', async () => {
  const s = await ollama.status('http://127.0.0.1:9');
  assert.deepStrictEqual(s, { ok: false, models: [] });
});

test('status liste les modèles', async () => {
  const f = await startFake();
  try { assert.deepStrictEqual(await ollama.status(f.base), { ok: true, models: ['qwen3:8b', 'nomic-embed-text:latest'] }); }
  finally { await f.close(); }
});

test('chatJson renvoie l’objet et demande du JSON', async () => {
  const f = await startFake({ reply: { etat: 'fait', ops: [] } });
  try {
    const r = await ollama.chatJson(f.base, { model: 'qwen3:8b', system: 's', user: 'u', timeoutMs: 2000 });
    assert.deepStrictEqual(r, { etat: 'fait', ops: [] });
    const req = f.requests.find(x => x.url === '/api/chat').body;
    assert.strictEqual(req.format, 'json');
    assert.strictEqual(req.stream, false);
    assert.strictEqual(req.think, false);
    assert.deepStrictEqual(req.messages.map(m => m.role), ['system', 'user']);
  } finally { await f.close(); }
});

test('chatJson : texte non JSON, délai, erreur serveur, serveur absent', async () => {
  const f = await startFake({ reply: 'pas du json' });
  try {
    await assert.rejects(ollama.chatJson(f.base, { model: 'm', system: 's', user: 'u', timeoutMs: 2000 }), /ia_json_invalide/);
    f.state.reply = {}; f.state.delayMs = 300;
    await assert.rejects(ollama.chatJson(f.base, { model: 'm', system: 's', user: 'u', timeoutMs: 100 }), /ia_timeout/);
    f.state.delayMs = 0; f.state.chatStatus = 500;
    await assert.rejects(ollama.chatJson(f.base, { model: 'm', system: 's', user: 'u', timeoutMs: 2000 }), /ia_erreur/);
  } finally { await f.close(); }
  await assert.rejects(ollama.chatJson('http://127.0.0.1:9', { model: 'm', system: 's', user: 'u', timeoutMs: 2000 }), /ia_injoignable/);
});

test('chatJson accepte du JSON entouré de ```', async () => {
  const f = await startFake({ reply: '```json\n{"a": 1}\n```' });
  try { assert.deepStrictEqual(await ollama.chatJson(f.base, { model: 'm', system: 's', user: 'u', timeoutMs: 2000 }), { a: 1 }); }
  finally { await f.close(); }
});

test('embed : vecteurs, ou null si le modèle manque', async () => {
  const f = await startFake({ embed: t => [t.length, 1] });
  try {
    assert.deepStrictEqual(await ollama.embed(f.base, 'e', ['ab', 'abc']), [[2, 1], [3, 1]]);
    f.state.embed = null;
    assert.strictEqual(await ollama.embed(f.base, 'e', ['ab']), null);
  } finally { await f.close(); }
});

test('pull donne la progression', async () => {
  const f = await startFake();
  try {
    const seen = [];
    await ollama.pull(f.base, 'qwen3:8b', p => seen.push(p));
    assert.ok(seen.some(p => p.pct === 50));
    assert.ok(seen.some(p => p.status === 'success'));
  } finally { await f.close(); }
});
