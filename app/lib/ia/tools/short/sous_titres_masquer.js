module.exports = {
  name: 'sous_titres_masquer', kinds: ['short'],
  description: "Cache les sous-titres de t à a (par exemple quand un texte à l'écran dit déjà la même chose).",
  params: { t: { type: 'temps', required: true }, a: { type: 'temps', required: true } },
  check(p) { return p.a <= p.t ? ['a doit être après t'] : []; },
  patch(S, p) { S.captions = S.captions || {}; S.captions.hide = S.captions.hide || []; S.captions.hide.push([p.t, p.a]); },
};
