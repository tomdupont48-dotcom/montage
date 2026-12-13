module.exports = {
  name: 'zoom_retirer', kinds: ['short'],
  description: "Retire le zoom le plus proche de l'instant (à 1 s près).",
  params: { t: { type: 'temps', required: true } },
  patch(S, p) {
    if (!S.zoom || !S.zoom.keys) throw new Error('aucun zoom');
    var best = -1, d = 1.2;
    S.zoom.keys.forEach(function (k, i) { var e = Math.abs(k[0] - p.t); if (k[0] > 0 && e < d) { d = e; best = i; } });
    if (best < 0) throw new Error('aucun zoom près de cet instant');
    S.zoom.keys.splice(best, 1);
  },
};
