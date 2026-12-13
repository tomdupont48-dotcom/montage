const COUL = /^(#[0-9a-fA-F]{6}|blue|pop|ink)$/;
module.exports = {
  name: 'texte_modifier', kinds: ['short'],
  description: "Modifie un texte déjà à l'écran (le plus proche de l'instant, à 2 s près) : nouveau texte, taille, couleurs, position. ancien = un morceau du texte actuel pour viser le bon.",
  params: {
    t: { type: 'temps', required: true }, ancien: { type: 'string', max: 80 }, texte: { type: 'string', max: 80 },
    taille: { type: 'number', min: 30, max: 220 }, fond: { type: 'string' }, couleur: { type: 'string' },
    x: { type: 'number', min: 0, max: 1080 }, y: { type: 'number', min: 0, max: 1920 },
  },
  before(ctx, p) { require('../../couleur-douce').adoucir(p); },
  check(p) {
    const e = [];
    if (['texte', 'taille', 'fond', 'couleur', 'x', 'y'].every(k => p[k] == null)) e.push('rien à modifier');
    if (p.fond && !COUL.test(p.fond)) e.push('fond : couleur invalide');
    if (p.couleur && !COUL.test(p.couleur)) e.push('couleur invalide');
    return e;
  },
  patch(S, p) {
    var hit = null, d = 2;
    (S.scenes || []).forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (typeof it.text !== 'string') return;
        if (p.ancien && it.text.toLowerCase().indexOf(p.ancien.toLowerCase()) < 0) return;
        var e = Math.abs((it.at != null ? it.at : s.from) - p.t);
        if (e <= d) { d = e; hit = it; }
      });
    });
    if (!hit) throw new Error('aucun texte près de cet instant');
    if (p.texte != null) hit.text = p.texte; if (p.taille != null) hit.size = p.taille;
    if (p.fond != null) hit.bg = p.fond; if (p.couleur != null) hit.color = p.couleur;
    if (p.x != null) hit.x = p.x; if (p.y != null) hit.y = p.y;
  },
};
