// Faux serveur Ollama pour les tests : répond aux routes utilisées par l'appli.
const http = require('node:http');

function startFake({ reply = {}, delayMs = 0, embed = null, models = ['qwen3:8b', 'nomic-embed-text:latest'], chatStatus = 200 } = {}) {
  const requests = [];
  const state = { reply, delayMs, embed, models, chatStatus };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      let json = null; try { json = body ? JSON.parse(body) : null; } catch {}
      requests.push({ url: req.url, body: json });
      const send = (code, obj, raw) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(raw != null ? raw : JSON.stringify(obj)); };
      if (req.url === '/api/tags') return send(200, { models: state.models.map(name => ({ name })) });
      if (req.url === '/api/chat') {
        return setTimeout(() => {
          if (state.chatStatus !== 200) return send(state.chatStatus, { error: 'boom' });
          const r = typeof state.reply === 'function' ? state.reply(json) : state.reply;
          send(200, { message: { role: 'assistant', content: typeof r === 'string' ? r : JSON.stringify(r) }, done: true });
        }, state.delayMs);
      }
      if (req.url === '/api/embed') {
        if (!state.embed) return send(500, { error: 'pas de modèle' });
        return send(200, { embeddings: json.input.map(t => state.embed(t)) });
      }
      if (req.url === '/api/pull') {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.write(JSON.stringify({ status: 'pulling manifest' }) + '\n');
        res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 50 }) + '\n');
        res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 100 }) + '\n');
        res.end(JSON.stringify({ status: 'success' }) + '\n');
        state.models.push(json.model);
        return;
      }
      send(404, { error: 'inconnu' });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    resolve({ base, requests, state, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) });
  }));
}

module.exports = { startFake };
