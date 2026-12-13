module.exports = {
  name: 'coche', kinds: ['short'],
  description: "Coche de validation (✓) qui apparaît, éventuellement avec un court texte à côté. Pour un résultat, une réussite, « c'est fait ».",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps' },
    texte: { type: 'string', max: 40 }, x: { type: 'number', min: 0, max: 1080 }, y: { type: 'number', min: 0, max: 1920 },
  },
  check(p) { return p.a != null && p.a <= p.t ? ['a doit être après t'] : []; },
  patch(S, p) {
    var x = p.x != null ? p.x : 540, y = p.y != null ? p.y : 400;
    var items = [{ k: 'check', s: 90, x: p.texte ? x - 220 : x, y: y, at: p.t, pop: 0.6, ia: 1 }];
    if (p.texte) items.push({ k: 'chip', text: p.texte, size: 46, x: x + 60, y: y, at: p.t + 0.12, ia: 1 });
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 2.5, push: 0, ia: 1, items: items });
  },
};
