// Faux moteur short-editing : note les commandes, écrit un mp4 factice, plante ou traîne sur demande.
import fs from 'node:fs';
import path from 'node:path';
const [cmd, proj] = process.argv.slice(2);
fs.appendFileSync(path.join(proj, 'moteur.log'), cmd + '\n');
const mode = process.env.FAKE_SHORT || 'ok';
if (mode === 'crash' && (cmd === 'all' || cmd === 'render')) { console.error('rendu planté'); process.exit(1); }
if (mode === 'slow') await new Promise(r => setTimeout(r, 5000));
if (cmd === 'init') {
  for (const d of ['assets', 'source', 'output', 'files']) fs.mkdirSync(path.join(proj, d), { recursive: true });
  fs.writeFileSync(path.join(proj, 'source/spec.js'), "window.SPEC = { zoom: { keys: [[0, 1]] }, scenes: [] };\n");
}
if (cmd === 'prepare') fs.writeFileSync(path.join(proj, 'assets/timeline.json'), JSON.stringify({ speed: 1, duration: 10, keeps: [[0, 10, 0]], words: [] }));
if (cmd === 'all' && mode !== 'nomp4') {
  fs.mkdirSync(path.join(proj, 'output'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'output', 'essai-poster.jpg'), 'x');
  if (process.env.FAKE_MP4) fs.copyFileSync(process.env.FAKE_MP4, path.join(proj, 'output', 'essai.mp4')); else fs.writeFileSync(path.join(proj, 'output', 'essai.mp4'), 'mp4 ' + Date.now());
}
console.log('ok ' + cmd);
