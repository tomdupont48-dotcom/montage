module.exports = {
  name: 'sous_titre_corriger', kinds: ['short'],
  description: "Corrige un mot ou une expression mal écrite dans les sous-titres, partout dans la vidéo (de → vers).",
  params: { de: { type: 'string', max: 60, required: true }, vers: { type: 'string', max: 60, required: true } },
  patch(S, p) {
    S.captions = S.captions || {}; S.captions.replace = S.captions.replace || [];
    S.captions.replace = S.captions.replace.filter(function (r) { return r[0] !== p.de; });
    S.captions.replace.push([p.de, p.vers]);
  },
};
