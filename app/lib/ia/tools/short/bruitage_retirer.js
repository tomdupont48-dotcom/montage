module.exports = {
  name: 'bruitage_retirer', kinds: ['short'],
  description: "Retire le bruitage le plus proche de l'instant (à 1 s près).",
  params: { t: { type: 'temps', required: true } },
  patch(S, p) {
    var sx = S.sfx || {}, best = null, d = 1;
    (sx.extra || []).forEach(function (e, i) { var x = Math.abs(e[0] - p.t); if (x <= d) { d = x; best = ['extra', i]; } });
    (sx.files || []).forEach(function (f, i) { var x = Math.abs((f.at != null ? f.at : f.endAt) - p.t); if (x <= d) { d = x; best = ['files', i]; } });
    if (!best) throw new Error('aucun bruitage près de cet instant');
    sx[best[0]].splice(best[1], 1);
  },
};
