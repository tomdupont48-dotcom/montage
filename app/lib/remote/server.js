// Serveur pour le téléphone : la page, les actions de l'appli, les fichiers des projets, le direct (SSE).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const appareils = require('./appareils');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };
// Actions que le téléphone n'a pas le droit d'appeler (fenêtres du PC).
const INTERDITES = new Set(['choose-folder', 'open-log', 'reveal']);

// Les adresses montage://f/<chemin> de l'appli deviennent /f/<chemin> pour le téléphone.
const toRemote = v => JSON.parse(JSON.stringify(v === undefined ? null : v).replace(/montage:\/\/f\//g, '/f/'));

function page(res, code, text) {
  res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:17px -apple-system,sans-serif;background:#f6f3ee;color:#2d2b28;padding:32px">${text}</body>`);
}

function sendFile(req, res, p, extra = {}) {
  let st;
  try { st = fs.statSync(p); if (!st.isFile()) throw 0; } catch { res.writeHead(404); return res.end(); }
  const type = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    let start = m[1] ? Number(m[1]) : 0, end = m[2] ? Number(m[2]) : st.size - 1;
    if (!m[1] && m[2]) { start = st.size - Number(m[2]); end = st.size - 1; }
    end = Math.min(end, st.size - 1);
    if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...extra, 'content-type': type, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${st.size}`, 'accept-ranges': 'bytes' });
    return fs.createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...extra, 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes', 'cache-control': type.startsWith('image') ? 'max-age=3600' : 'no-cache' });
  fs.createReadStream(p).pipe(res);
}

function startRemote({ port = 47800, host = '0.0.0.0', actions, appareilsFile, allowFile, staticDir, uploads }) {
  const clients = new Set();
  const tokenOf = (req, u) => { const a = /^Bearer (.+)$/.exec(req.headers.authorization || ''); return a ? a[1] : u.searchParams.get('t'); };

  const server = http.createServer((req, res) => {
    try { handle(req, res); }
    catch { if (!res.headersSent) { res.writeHead(400); } res.end(); }   // adresse mal formée : jamais d'erreur côté PC
  });
  function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    // Envoi direct par le Wi-Fi : la page (ouverte par Tailscale) envoie les morceaux à l'adresse Wi-Fi du PC.
    // Autorisation croisée seulement pour /ping et /up/ ; le jeton reste exigé pour /up/.
    const croise = p === '/ping' || p.startsWith('/up/');
    if (croise) res.setHeader('access-control-allow-origin', '*');
    if (croise && req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-methods': 'PUT, GET', 'access-control-allow-headers': 'authorization, x-offset, content-type', 'access-control-max-age': '600' });
      return res.end();
    }
    if (p === '/ping') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('montage'); }
    if (p.startsWith('/p/')) {
      const token = appareils.pair(appareilsFile, decodeURIComponent(p.slice(3)), /iPhone/.test(req.headers['user-agent'] || '') ? 'iPhone' : 'Téléphone');
      if (!token) return page(res, 410, 'Ce lien a déjà servi ou a expiré.<br><br>Sur le PC, dans Montage, bouton <b>Téléphone</b> → <b>Nouveau QR code</b>, puis scanne-le.');
      res.writeHead(302, { location: '/?t=' + token }); return res.end();
    }
    if (p.startsWith('/api/') || p === '/events' || p.startsWith('/f/') || p.startsWith('/up/')) {
      if (!appareils.check(appareilsFile, tokenOf(req, u))) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"ok":false,"error":"appareil_inconnu"}'); }
    }
    if (p.startsWith('/up/') && req.method === 'PUT' && uploads) {
      const json = (code, o) => { if (!res.headersSent) res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      uploads.append(p.slice(4), req.headers['x-offset'], req)
        .then(offset => json(200, { offset }))
        .catch(e => json(typeof e.code === 'number' && e.code >= 400 && e.code < 600 ? e.code : 500, e.code === 409 ? { offset: e.offset } : { error: e.message }));
      return;
    }
    if (p.startsWith('/api/') && req.method === 'POST') {
      const name = p.slice(5);
      if (name.startsWith('_') || INTERDITES.has(name) || !Object.prototype.hasOwnProperty.call(actions, name)) { res.writeHead(404); return res.end(); }
      let body = '';
      req.on('data', c => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', async () => {
        let out;
        try { const args = body ? (JSON.parse(body).args || []) : []; out = { ok: true, value: toRemote(await actions[name](...args)) }; }
        catch (e) { out = { ok: false, error: String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }; }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(out));
      });
      return;
    }
    if (p === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': ok\n\n');
      const c = { res, token: tokenOf(req, u) };
      clients.add(c);
      const ping = setInterval(() => write(c, ': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(c); });
      return;
    }
    if (p.startsWith('/f/')) {
      const file = path.resolve(decodeURIComponent(p.slice(3)));
      if (!allowFile(file)) { res.writeHead(403); return res.end(); }
      // ?dl=<nom> : téléchargement (« Exporter » sur l'iPhone) — le fichier va directement dans Fichiers, sans passer par la mémoire de la page.
      const dl = u.searchParams.get('dl');
      return sendFile(req, res, file, dl ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(dl))}` } : {});
    }
    // La page elle-même (sans donnée) : libre.
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
    const file = path.resolve(staticDir, rel);
    if (!file.startsWith(path.resolve(staticDir) + path.sep)) { res.writeHead(403); return res.end(); }
    sendFile(req, res, file);
  }

  function write(c, text) {
    if (!appareils.check(appareilsFile, c.token)) { clients.delete(c); c.res.end(); return; }
    c.res.write(text);
  }
  function broadcast(type, ...args) {
    const text = `data: ${JSON.stringify({ type, args: toRemote(args) })}\n\n`;
    for (const c of [...clients]) write(c, text);
  }

  return new Promise((resolve, reject) => {
    server.once('error', e => reject(new Error(e.code === 'EADDRINUSE' ? `Le port ${port} est déjà utilisé par un autre programme.` : `Serveur téléphone : ${e.message}`)));
    server.listen(port, host, () => resolve({
      port: server.address().port, broadcast,
      kick: () => { for (const c of [...clients]) if (!appareils.check(appareilsFile, c.token)) { clients.delete(c); c.res.end(); } },
      close: () => new Promise(r => { for (const c of clients) c.res.end(); clients.clear(); server.closeAllConnections(); server.close(() => r()); }),
    }));
  });
}

module.exports = { startRemote, toRemote };
