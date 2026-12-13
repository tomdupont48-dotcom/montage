module.exports = {
  name: 'bip', kinds: ['short'],
  description: "Censure un mot : la voix est remplacée par un bip de t à a, et le mot disparaît des sous-titres. Couvrir tout le mot.",
  params: { t: { type: 'temps', required: true }, a: { type: 'temps', required: true } },
  check(p) { return p.a <= p.t ? ['a doit être après t'] : p.a - p.t > 3 ? ['bip trop long (3 s max)'] : []; },
  patch(S, p) { S.bleep = S.bleep || []; S.bleep.push([p.t, p.a]); },
};
