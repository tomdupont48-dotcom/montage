const imgs = ctx => (ctx.assets || []).filter(f => /^assets\/(images|media)\/.+\.(png|jpe?g|webp|mp4|mov)$/i.test(f));
module.exports = {
  name: 'image_plein_ecran', kinds: ['short'], prepare: true,
  description: "Une image ou une vidéo du projet en plein écran (B-roll) de t à a, la voix et les sous-titres continuent par-dessus. 2 à 5 secondes, sur la phrase qu'elle illustre.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps', required: true },
    fichier: { type: 'enum', values: imgs, required: true },
    poussee: { type: 'number', min: 0, max: 0.15, doc: 'zoom lent, défaut 0.05, 0 = immobile' },
    coupe_franche: { type: 'boolean', doc: 'vrai = entrée et sortie sèches' },
  },
  check(p) { return p.a <= p.t ? ['a doit être après t'] : []; },
  patch(S, p) {
    var id = 'ia' + Math.round(p.t * 100);
    S.media = S.media || {}; S.media[id] = { src: p.fichier, fill: true };
    S.broll = S.broll || [];
    var b = { media: id, from: p.t, to: p.a, zoom: p.poussee != null ? p.poussee : 0.05 };
    if (p.coupe_franche) b.hard = true;
    S.broll.push(b);
  },
};
