// Faux CLI « claude » pour les tests. Lit le prompt sur stdin, se comporte selon FAKE_MODE.
const fs = require('node:fs');
const path = require('node:path');
const proj = process.env.MONTAGE_PROJECT;
const mode = process.env.FAKE_MODE || 'ok';
let prompt = '';
process.stdin.on('data', d => { prompt += d; });
process.stdin.on('end', () => {
  console.log(JSON.stringify({ type: 'system', note: 'faux claude démarre', promptLength: prompt.length }));
  fs.writeFileSync(path.join(proj, '.montage', 'argv.json'), JSON.stringify(process.argv.slice(2)));
  if (mode === 'crash') { console.error('boum'); process.exit(1); }
  if (mode === 'silent') process.exit(0);
  if (mode === 'slow') { setTimeout(() => process.exit(0), 30000); return; }
  const notes = JSON.parse(fs.readFileSync(path.join(proj, '.montage', 'notes.json'), 'utf8')).filter(n => n.state === 'en_cours');
  const render = path.join(proj, 'output', 'rendu.mp4');
  fs.mkdirSync(path.dirname(render), { recursive: true });
  fs.writeFileSync(render, 'VIDEO-' + Date.now());
  const result = {
    render,
    notes: notes.map((n, i) => i === 1 ? { id: n.id, state: 'question', question: 'Tu veux le zoom sur le visage ou sur l\'image ?' } : { id: n.id, state: 'fait', question: null }),
  };
  fs.writeFileSync(path.join(proj, '.montage', 'result.json'), JSON.stringify(result));
  process.exit(0);
});
