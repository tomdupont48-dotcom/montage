module.exports = {
  name: 'element_retirer', kinds: ['short'],
  description: "Retire un seul élément (un texte, une image, un compteur…) d'un panneau : celui qui apparaît le plus près de l'instant (à 1,5 s près). Si texte est donné, retire l'élément qui contient ce texte.",
  params: { t: { type: 'temps', required: true }, texte: { type: 'string', max: 80 } },
  patch(S, p) {
    var hit = null, d = 1.5;
    (S.scenes || []).forEach(function (s) {
      (s.items || []).forEach(function (it, i) {
        if (p.texte && String(it.text || '').toLowerCase().indexOf(p.texte.toLowerCase()) < 0) return;
        var e = Math.abs((it.at != null ? it.at : s.from) - p.t);
        if (e <= d) { d = e; hit = [s, i]; }
      });
    });
    if (!hit) throw new Error('aucun élément près de cet instant');
    hit[0].items.splice(hit[1], 1);
    if (!hit[0].items.length) S.scenes.splice(S.scenes.indexOf(hit[0]), 1);
  },
};
