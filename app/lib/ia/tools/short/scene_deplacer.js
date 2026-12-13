module.exports = {
  name: 'scene_deplacer', kinds: ['short'],
  description: "Décale dans le temps tout le panneau affiché à l'instant t pour qu'il commence à l'instant vers (tous ses éléments suivent).",
  params: { t: { type: 'temps', required: true }, vers: { type: 'temps', required: true } },
  patch(S, p) {
    var sc = S.scenes || [], hit = null, d = 1e9;
    sc.forEach(function (s) {
      if (s.from == null) return;
      var end = s.to != null ? s.to : s.from + 3;
      var e = p.t >= s.from - 0.6 && p.t <= end + 0.3 ? Math.abs(s.from - p.t) : 1e9;
      if (e < d) { d = e; hit = s; }
    });
    if (!hit) throw new Error('aucun panneau à cet instant');
    var dt = p.vers - hit.from;
    var keys = ['from', 'to', 'at', 'until', 'countFrom', 'countTo', 'strikeAt', 'dimAt', 'sharpFrom', 'sharpTo', 'typeFrom', 'typeTo', 'sendAt'];
    function shift(o) { keys.forEach(function (k) { if (typeof o[k] === 'number') o[k] += dt; }); }
    shift(hit); (hit.items || []).forEach(shift);
  },
};
