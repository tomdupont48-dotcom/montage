module.exports = {
  name: 'zoom', kinds: ['short'],
  description: "Zoom sur la caméra à un instant (force 1 = pas de zoom, 1.15 = net, 1.3 = fort). Remplace un zoom déjà à cet instant. Pour revenir au plan large, mettre un zoom de force 1.",
  params: {
    t: { type: 'temps', required: true },
    force: { type: 'number', min: 1, max: 1.5, required: true },
    instant: { type: 'boolean', doc: 'vrai = coup de zoom sec (défaut), faux = zoom lent' },
  },
  patch(S, p) {
    S.zoom = S.zoom || {}; S.zoom.keys = S.zoom.keys || [[0, 1]];
    var k = p.instant === false ? [p.t, p.force] : [p.t, p.force, 400];
    S.zoom.keys = S.zoom.keys.filter(function (x) { return Math.abs(x[0] - p.t) > 0.05; });
    S.zoom.keys.push(k); S.zoom.keys.sort(function (a, b) { return a[0] - b[0]; });
  },
};
