module.exports = {
  name: 'secousse', kinds: ['short'],
  description: "Secousse de toute l'image (impact, révélation). À utiliser rarement, sur un coup fort.",
  params: {
    t: { type: 'temps', required: true },
    force: { type: 'number', min: 4, max: 40, doc: 'défaut 18' },
    duree: { type: 'number', min: 0.2, max: 1, doc: 'secondes, défaut 0.45' },
  },
  patch(S, p) {
    S.shake = S.shake || {}; S.shake.keys = S.shake.keys || [];
    S.shake.keys.push([p.t, p.force || 18, p.duree || 0.45]);
  },
};
