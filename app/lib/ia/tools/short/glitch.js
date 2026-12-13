module.exports = {
  name: 'glitch', kinds: ['short'],
  description: "Effet de bug numérique sur toute l'image, centré sur l'instant. Une ou deux fois par vidéo au plus, idéalement avec le bruitage zhhh au même instant.",
  params: { t: { type: 'temps', required: true }, duree: { type: 'number', min: 0.2, max: 0.8, doc: 'défaut 0.4' } },
  patch(S, p) {
    S.glitch = S.glitch || {}; S.glitch.keys = S.glitch.keys || [];
    S.glitch.keys.push([p.t, p.duree || 0.4, 1]);
  },
};
