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
  if (mode === 'editcrash') { fs.appendFileSync(path.join(proj, 'source', 'spec.js'), '\n// CLAUDE-A-MOITIE\n'); console.error('boum'); process.exit(1); }
  if (mode === 'silent') process.exit(0);
  if (mode === 'slow') { setTimeout(() => process.exit(0), 30000); return; }
  // Seules les notes listées avant la partie « IA locale » du message sont pour Claude.
  const mine = prompt.split("L'IA LOCALE DE L'APPLI")[0];
  const notes = JSON.parse(fs.readFileSync(path.join(proj, '.montage', 'notes.json'), 'utf8')).filter(n => n.state === 'en_cours' && mine.includes(`[${n.id}]`));
  fs.writeFileSync(path.join(proj, '.montage', 'prompt.txt'), prompt);
  if (mode === 'questions') {
    fs.writeFileSync(path.join(proj, '.montage', 'result.json'), JSON.stringify({ render: null, notes: notes.map(n => ({ id: n.id, state: 'question', question: 'Lequel ?' })) }));
    process.exit(0);
  }
  if (mode === 'recette' && fs.existsSync(path.join(proj, 'assets', 'timeline.json'))) {   // premier montage (pas de timeline) : rendu simple plus bas
    // Ajoute un zoom 1.2 à l'instant de chaque note dans spec.js, et rend la recette (juste ou fausse).
    const tl = JSON.parse(fs.readFileSync(path.join(proj, 'assets', 'timeline.json'), 'utf8'));
    const toSrc = t => { for (const [s0, s1, o0] of tl.keeps) { const o1 = o0 + (s1 - s0) / tl.speed; if (t >= o0 && t <= o1) return s0 + (t - o0) * tl.speed; } return null; };
    const spec = path.join(proj, 'source', 'spec.js');
    let txt = fs.readFileSync(spec, 'utf8');
    for (const n of notes) txt += `\nwindow.SPEC.zoom.keys.push([${Math.round(toSrc(n.start) * 1000) / 1000}, 1.2, 400]);`;
    fs.writeFileSync(spec, txt + '\n');
    const render = path.join(proj, 'output', 'rendu.mp4');
    fs.mkdirSync(path.dirname(render), { recursive: true });
    if (process.env.FAKE_MP4) fs.copyFileSync(process.env.FAKE_MP4, render); else fs.writeFileSync(render, 'VIDEO-' + Date.now());
    const force = process.env.FAKE_RECETTE === 'faux' ? 1.4 : 1.2;
    fs.writeFileSync(path.join(proj, '.montage', 'result.json'), JSON.stringify({ render,
      notes: notes.map(n => ({ id: n.id, state: 'fait', question: null, recette: process.env.FAKE_RECETTE === 'aucune' ? undefined : { ops: [{ outil: 'zoom', t: n.start, force }] } })) }));
    process.exit(0);
  }
  const render = path.join(proj, 'output', 'rendu.mp4');
  fs.mkdirSync(path.dirname(render), { recursive: true });
  if (process.env.FAKE_MP4) fs.copyFileSync(process.env.FAKE_MP4, render); else fs.writeFileSync(render, 'VIDEO-' + Date.now());
  const result = {
    render,
    notes: notes.map((n, i) => i === 1 ? { id: n.id, state: 'question', question: 'Tu veux le zoom sur le visage ou sur l\'image ?' } : { id: n.id, state: 'fait', question: null }),
  };
  fs.writeFileSync(path.join(proj, '.montage', 'result.json'), JSON.stringify(result));
  process.exit(0);
});
