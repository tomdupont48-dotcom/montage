module.exports = {
  name: 'musique_coupure', kinds: ['short'],
  description: "Coupe la musique un court instant (un « drop ») à cet instant, pour faire ressortir une phrase ou un impact.",
  params: { t: { type: 'temps', required: true } },
  patch(S, p) { S.music = S.music || {}; S.music.drops = S.music.drops || []; S.music.drops.push(p.t); },
};
