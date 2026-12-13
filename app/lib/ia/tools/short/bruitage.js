const fs = require('node:fs');
const path = require('node:path');
const BUILTIN = ['pop', 'thud', 'tap', 'bell', 'slide'];
const sons = ctx => [...new Set([...BUILTIN,
  ...(ctx.assets || []).filter(f => /^assets\/sfx\/.+\.(mp3|wav|m4a)$/i.test(f)).map(f => path.basename(f).replace(/\.\w+$/, '')),
  ...((ctx.library && ctx.library.sfx) || []).map(f => path.basename(f).replace(/\.\w+$/, ''))])];
module.exports = {
  name: 'bruitage', kinds: ['short'],
  description: "Ajoute un bruitage à un instant. Sons courts : pop, thud (coup sourd), tap, bell, slide. Fichiers : zhhh (transition), impact-boom (gros impact), riser (montée qui finit sur l'instant), glass-shatter, pop-back, et ceux du projet. gain en dB (0 = fort, -20 = discret).",
  params: {
    t: { type: 'temps', required: true }, son: { type: 'enum', values: sons, required: true },
    gain: { type: 'number', min: -30, max: 0, doc: 'défaut -10' },
    impact: { type: 'boolean', doc: 'vrai = le moment le plus fort du son tombe pile sur t' },
    finit_sur: { type: 'boolean', doc: 'vrai = le son se termine sur t (pour riser)' },
  },
  // Côté appli, avant d'écrire : copie le fichier de la bibliothèque dans le projet s'il n'y est pas.
  before(ctx, p) {
    if (BUILTIN.includes(p.son)) return;
    const have = (ctx.assets || []).find(f => /^assets\/sfx\//.test(f) && path.basename(f).replace(/\.\w+$/, '') === p.son);
    if (have) { p.fichier = have; return; }
    const lib = ((ctx.library && ctx.library.sfx) || []).find(f => path.basename(f).replace(/\.\w+$/, '') === p.son);
    if (!lib) throw new Error(`son introuvable : ${p.son}`);
    const rel = 'assets/sfx/' + path.basename(lib);
    fs.mkdirSync(path.join(ctx.projectDir, 'assets/sfx'), { recursive: true });
    fs.copyFileSync(lib, path.join(ctx.projectDir, rel));
    p.fichier = rel;
  },
  patch(S, p) {
    S.sfx = S.sfx || {};
    var g = p.gain != null ? p.gain : -10;
    if (!p.fichier) { S.sfx.extra = S.sfx.extra || []; S.sfx.extra.push([p.t, p.son, g]); return; }
    S.sfx.files = S.sfx.files || [];
    var f = { src: p.fichier, gain: g };
    if (p.finit_sur) f.endAt = p.t; else f.at = p.t;
    if (p.impact) f.peak = true;
    S.sfx.files.push(f);
  },
};
