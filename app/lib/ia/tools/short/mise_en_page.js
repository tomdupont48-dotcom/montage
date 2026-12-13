module.exports = {
  name: 'mise_en_page', kinds: ['short'],
  description: "Change la place de la caméra à partir d'un instant : plein_ecran (Tom en grand, le défaut des histoires face caméra), partage (papier en haut, caméra en bas), papier (papier seul, caméra cachée).",
  params: { t: { type: 'temps', required: true }, mode: { type: 'enum', values: ['plein_ecran', 'partage', 'papier'], required: true } },
  patch(S, p) {
    var seam = { plein_ecran: 0, partage: 1160, papier: 1920 }[p.mode];
    S.layout = S.layout || {}; S.layout.keys = S.layout.keys || [[0, 0]];
    S.layout.keys = S.layout.keys.filter(function (k) { return Math.abs(k[0] - p.t) > 0.05; });
    S.layout.keys.push([p.t, seam]); S.layout.keys.sort(function (a, b) { return a[0] - b[0]; });
  },
};
