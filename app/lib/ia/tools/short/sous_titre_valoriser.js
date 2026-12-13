module.exports = {
  name: 'sous_titre_valoriser', kinds: ['short'],
  description: "Met un mot en couleur dans les sous-titres (mot important). retirer = vrai pour enlever la mise en valeur.",
  params: { mot: { type: 'string', max: 40, required: true }, retirer: { type: 'boolean' } },
  patch(S, p) {
    S.captions = S.captions || {}; var e = S.captions.emph || [];
    e = e.filter(function (w) { return w !== p.mot; });
    if (!p.retirer) e.push(p.mot);
    S.captions.emph = e;
  },
};
