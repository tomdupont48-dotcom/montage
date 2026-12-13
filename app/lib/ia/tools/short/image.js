const imgs = ctx => (ctx.assets || []).filter(f => /^assets\/(images|icons|logos)\/.+\.(png|jpe?g|webp)$/i.test(f));
module.exports = {
  name: 'image', kinds: ['short'],
  description: "Pose une image du projet (photo, icône, logo) à l'écran par-dessus la caméra, de t à a, avec un petit rebond. Position en pixels sur 1080x1920.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps' },
    fichier: { type: 'enum', values: imgs, required: true },
    taille: { type: 'number', min: 80, max: 1000, doc: 'largeur max en px, défaut 300' },
    x: { type: 'number', min: 0, max: 1080, doc: 'défaut 540' }, y: { type: 'number', min: 0, max: 1920, doc: 'défaut 700' },
    cadre: { type: 'boolean', doc: 'bord blanc façon photo imprimée' },
    penche: { type: 'number', min: -0.3, max: 0.3, doc: 'rotation en radians' },
  },
  check(p) { return p.a != null && p.a <= p.t ? ['a doit être après t'] : []; },
  patch(S, p) {
    var it = { k: 'img', img: p.fichier, s: p.taille || 300, r: 18, x: p.x != null ? p.x : 540, y: p.y != null ? p.y : 700, at: p.t, pop: 0.6, rot: p.penche || 0, ia: 1 };
    if (p.cadre) it.frame = 10;
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 2.5, push: 0, ia: 1, items: [it] });
  },
};
