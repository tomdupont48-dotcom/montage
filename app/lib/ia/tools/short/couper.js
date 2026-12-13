module.exports = {
  name: 'couper', kinds: ['short'], prepare: true,
  description: "Coupe un passage de la vidéo (de t à a, instants de la vidéo montée) : il disparaît, voix comprise. Pour enlever une hésitation, une phrase en trop, un blanc.",
  params: { t: { type: 'temps', required: true }, a: { type: 'temps', required: true } },
  check(p, ctx) {
    const e = [];
    if (p.a <= p.t) e.push('a doit être après t');
    if (ctx.duration && p.a - p.t > ctx.duration * 0.6) e.push('coupe trop longue (plus de 60 % de la vidéo)');
    return e;
  },
  patch(S, p) {
    S.cut = S.cut || [];
    S.cut.push([p.t, p.a]);
  },
};
