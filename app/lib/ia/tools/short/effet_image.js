module.exports = {
  name: 'effet_image', kinds: ['short'],
  description: "Effet sur toute l'image entre deux instants : flou, luminosité, chaleur (sépia), saturation, éclat lumineux. Ne jamais assombrir l'image de Tom sans qu'il le demande.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps', required: true },
    flou: { type: 'number', min: 0, max: 30 }, lumiere: { type: 'number', min: 0.5, max: 1.6, doc: '1 = normal' },
    chaud: { type: 'number', min: 0, max: 1 }, saturation: { type: 'number', min: 0, max: 2, doc: '1 = normal, 0 = noir et blanc' },
    eclat: { type: 'number', min: 0, max: 1 },
  },
  check(p) {
    const e = [];
    if (p.a <= p.t) e.push('a doit être après t');
    if (['flou', 'lumiere', 'chaud', 'saturation', 'eclat'].every(k => p[k] == null)) e.push('aucun effet donné');
    return e;
  },
  patch(S, p) {
    S.fx = S.fx || {}; S.fx.keys = S.fx.keys || [];
    var v = {};
    if (p.flou != null) v.blur = p.flou; if (p.lumiere != null) v.bright = p.lumiere;
    if (p.chaud != null) v.warm = p.chaud; if (p.saturation != null) v.sat = p.saturation; if (p.eclat != null) v.bloom = p.eclat;
    S.fx.keys.push([p.t - 0.01, {}], [p.t + 0.15, v], [p.a - 0.15, v], [p.a, {}]);
    S.fx.keys.sort(function (x, y) { return x[0] - y[0]; });
  },
};
