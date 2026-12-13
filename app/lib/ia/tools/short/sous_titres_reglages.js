const HEX = /^#[0-9a-fA-F]{6}$/;
module.exports = {
  name: 'sous_titres_reglages', kinds: ['short'],
  description: "Apparence des sous-titres sur toute la vidéo : taille, couleur des mots, couleur des mots mis en valeur, hauteur (y en px, 1920 = bas), nombre de mots max par ligne. Tom aime les sous-titres épurés et doux (pas de jaune vif).",
  params: {
    taille: { type: 'number', min: 30, max: 120 }, couleur: { type: 'string' }, couleur_fort: { type: 'string' },
    y: { type: 'number', min: 200, max: 1800 }, mots_max: { type: 'number', min: 1, max: 6 },
  },
  before(ctx, p) { require('../../couleur-douce').adoucir(p); },
  check(p) {
    const e = [];
    if (['taille', 'couleur', 'couleur_fort', 'y', 'mots_max'].every(k => p[k] == null)) e.push('rien à régler');
    if (p.couleur && !HEX.test(p.couleur)) e.push('couleur invalide (#RRGGBB)');
    if (p.couleur_fort && !HEX.test(p.couleur_fort)) e.push('couleur_fort invalide (#RRGGBB)');
    return e;
  },
  patch(S, p) {
    var c = S.captions = S.captions || {};
    if (p.taille != null) c.size = p.taille; if (p.couleur) c.color = p.couleur; if (p.couleur_fort) c.hi = p.couleur_fort;
    if (p.y != null) c.yKeys = [[0, p.y]]; if (p.mots_max != null) c.maxWords = Math.round(p.mots_max);
  },
};
