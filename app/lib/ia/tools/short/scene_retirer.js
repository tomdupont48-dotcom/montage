module.exports = {
  name: 'scene_retirer', kinds: ['short'],
  description: "Retire tout le panneau (textes, images, compteurs ensemble) affiché à cet instant.",
  params: { t: { type: 'temps', required: true } },
  patch(S, p) {
    var sc = S.scenes || [], best = -1, d = 1e9;
    sc.forEach(function (s, i) {
      if (s.type !== 'board') return;
      var end = s.to != null ? s.to : s.from + 3;
      var e = p.t >= s.from - 0.6 && p.t <= end + 0.3 ? Math.abs(s.from - p.t) : 1e9;
      if (e < d) { d = e; best = i; }
    });
    if (best < 0) throw new Error('aucun panneau à cet instant');
    sc.splice(best, 1);
  },
};
