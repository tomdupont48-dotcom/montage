module.exports = {
  name: 'gros_titre', kinds: ['short'],
  description: "Grand texte simple (sans bloc) qui apparaît mot par mot, avec un mot mis en couleur. Pour une phrase forte, une accroche, une révélation, un chiffre. texte = exactement ce qui s'écrit à l'écran (si Tom dit « écris X », texte = X). mot_fort = un mot de ce texte.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps' },
    texte: { type: 'string', max: 60, required: true }, mot_fort: { type: 'string', max: 30 },
    taille: { type: 'number', min: 50, max: 200, doc: 'défaut 96' },
    y: { type: 'number', min: 0, max: 1920, doc: 'défaut 360' }, couleur: { type: 'string', doc: '#RRGGBB, couleur douce (facultatif)' },
  },
  before(ctx, p) { require('../../couleur-douce').adoucir(p); },
  check(p) {
    const e = [];
    if (p.a != null && p.a <= p.t) e.push('a doit être après t');
    if (p.mot_fort && !p.texte.includes(p.mot_fort)) e.push('mot_fort doit être dans le texte');
    if (p.couleur && !/^#[0-9a-fA-F]{6}$/.test(p.couleur)) e.push('couleur invalide');
    return e;
  },
  patch(S, p) {
    var it = { k: 'text', text: p.texte, size: p.taille || 96, x: 540, y: p.y != null ? p.y : 360, at: p.t, words: true, maxW: 960, ia: 1 };
    if (p.mot_fort) it.emph = [p.mot_fort]; if (p.couleur) it.color = p.couleur;
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 2.5, push: 0, ia: 1, items: [it] });
  },
};
