// Client minimal de l'API Ollama (locale : rien ne sort du PC).
const BASE = 'http://127.0.0.1:11434';

async function req(base, route, body, timeoutMs = 10000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await fetch(base + route, {
      method: body ? 'POST' : 'GET', signal: ac.signal,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (ac.signal.aborted) throw new Error('ia_timeout');
    throw new Error('ia_injoignable');
  } finally { clearTimeout(timer); }
}

async function status(base = BASE) {
  try {
    const r = await req(base, '/api/tags', null, 3000);
    if (!r.ok) return { ok: false, models: [] };
    const j = await r.json();
    return { ok: true, models: (j.models || []).map(m => m.name) };
  } catch { return { ok: false, models: [] }; }
}

function hasModel(models, name) {
  return models.some(m => m === name || m === name + ':latest' || m.split(':')[0] === name && !name.includes(':'));
}

function parseJson(text) {
  let s = String(text || '').trim();
  s = s.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch {}
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch {} }
  throw new Error('ia_json_invalide');
}

async function chatJson(base, { model, system, user, timeoutMs = 120000, temperature = 0.2 }) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let r;
  try {
    r = await fetch(base + '/api/chat', {
      method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, format: 'json', think: false, keep_alive: '10m',
        options: { temperature, num_ctx: 8192 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    if (!r.ok) throw new Error(`ia_erreur : ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    return parseJson(j.message && j.message.content);
  } catch (e) {
    if (ac.signal.aborted) throw new Error('ia_timeout');
    if (/^ia_/.test(e.message)) throw e;
    throw new Error('ia_injoignable');
  } finally { clearTimeout(timer); }
}

async function embed(base, model, texts) {
  try {
    const r = await req(base, '/api/embed', { model, input: texts }, 30000);
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j.embeddings) && j.embeddings.length === texts.length ? j.embeddings : null;
  } catch { return null; }
}

async function pull(base, model, onProgress = () => {}) {
  const r = await fetch(base + '/api/pull', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }) });
  if (!r.ok || !r.body) throw new Error(`téléchargement refusé (${r.status})`);
  const dec = new TextDecoder();
  let buf = '', last = null;
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      if (j.error) throw new Error(j.error);
      last = { status: j.status, pct: j.total ? Math.round(100 * (j.completed || 0) / j.total) : null };
      onProgress(last);
    }
  }
  if (!last || last.status !== 'success') throw new Error('téléchargement interrompu');
}

module.exports = { BASE, status, hasModel, chatJson, embed, pull, parseJson };
