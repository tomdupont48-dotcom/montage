const COUL = /^(#[0-9a-fA-F]{6}|blue|pop|ink)$/;
module.exports = {
  name: 'texte', kinds: ['short'],
  description: "Étiquette de texte à l'écran (bloc coloré penché, style miniature), par-dessus la caméra, de t à a. '\\n' pour aller à la ligne. Position en pixels sur 1080x1920 (x centre, y centre).",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps', doc: 'fin, défaut t + 2.5 s' },
    texte: { type: 'string', max: 80, required: true },
    taille: { type: 'number', min: 30, max: 160, doc: 'défaut 70' },
    x: { type: 'number', min: 0, max: 1080 }, y: { type: 'number', min: 0, max: 1920, doc: 'défaut 330 (haut)' },
    fond: { type: 'string', doc: 'couleur #RRGGBB, ou blue / pop / ink' }, couleur: { type: 'string', doc: '#RRGGBB' },
    majuscules: { type: 'boolean' },
  },
  before(ctx, p) { require('../../couleur-douce').adoucir(p); },
  check(p) {
    const e = [];
    if (p.a != null && p.a <= p.t) e.push('a doit être après t');
    if (p.fond && !COUL.test(p.fond)) e.push('fond : couleur invalide');
    if (p.couleur && !COUL.test(p.couleur)) e.push('couleur invalide');
    return e;
  },
  patch(S, p) {
    var it = { k: 'label', text: p.texte, size: p.taille || 70, x: p.x != null ? p.x : 540, y: p.y != null ? p.y : 330, at: p.t, pop: 0.6, rot: -0.03, ia: 1 };
    if (p.fond) it.bg = p.fond; if (p.couleur) it.color = p.couleur; if (p.majuscules != null) it.caps = p.majuscules;
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 2.5, push: 0, ia: 1, items: [it] });
  },
};
