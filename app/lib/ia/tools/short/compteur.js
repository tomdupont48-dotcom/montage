module.exports = {
  name: 'compteur', kinds: ['short'],
  description: "Grand nombre qui compte jusqu'à une valeur (88 M€, 1 000 000, 30 %). Pour tout chiffre important prononcé.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps' },
    valeur: { type: 'number', required: true }, depart: { type: 'number', doc: 'défaut 0' },
    prefixe: { type: 'string', max: 6 }, suffixe: { type: 'string', max: 8, doc: 'ex. « M€ », « % »' },
    taille: { type: 'number', min: 80, max: 300, doc: 'défaut 180' },
    y: { type: 'number', min: 0, max: 1920, doc: 'défaut 360' },
    decimales: { type: 'number', min: 0, max: 2 },
  },
  check(p) { return p.a != null && p.a <= p.t ? ['a doit être après t'] : []; },
  patch(S, p) {
    var it = { k: 'counter', value: p.valeur, fromValue: p.depart || 0, countFrom: p.t, countTo: p.t + 1.2, size: p.taille || 180, x: 540, y: p.y != null ? p.y : 360, at: p.t, ia: 1 };
    if (p.prefixe) it.prefix = p.prefixe; if (p.suffixe) it.suffix = p.suffixe; if (p.decimales) it.decimals = p.decimales;
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 3, push: 0, ia: 1, items: [it] });
  },
};
