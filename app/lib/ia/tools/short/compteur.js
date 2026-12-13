module.exports = {
  name: 'compteur', kinds: ['short'],
  description: "Grand nombre qui compte jusqu'à une valeur. Pour tout chiffre important prononcé. Garde-le court : « 88 millions d'euros » = valeur 88 et suffixe « M€ » (jamais 88000000) ; 30 % = valeur 30 et suffixe « % ». L'unité va dans suffixe, après le nombre.",
  params: {
    t: { type: 'temps', required: true }, a: { type: 'temps' },
    valeur: { type: 'number', required: true }, depart: { type: 'number', doc: 'défaut 0' },
    prefixe: { type: 'string', max: 6 }, suffixe: { type: 'string', max: 8, doc: 'ex. « M€ », « % »' },
    taille: { type: 'number', min: 80, max: 300, doc: 'défaut 180' },
    y: { type: 'number', min: 0, max: 1920, doc: 'défaut 360' },
    decimales: { type: 'number', min: 0, max: 2 },
  },
  check(p) {
    const e = [];
    if (p.a != null && p.a <= p.t) e.push('a doit être après t');
    if (p.prefixe && /[A-Za-z€%]/.test(p.prefixe)) e.push("l'unité (M€, %, k…) va dans suffixe, pas dans prefixe");
    const shown = (p.prefixe || '') + Math.round(p.valeur).toLocaleString('fr-FR') + (p.decimales ? ',' + '0'.repeat(p.decimales) : '') + (p.suffixe || '');
    if (shown.length * (p.taille || 180) * 0.62 > 1000) e.push(`trop large pour l'écran (« ${shown} ») : écris un nombre court avec l'unité en suffixe (ex. valeur 88, suffixe « M€ »), ou baisse la taille`);
    return e;
  },
  patch(S, p) {
    var it = { k: 'counter', value: p.valeur, fromValue: p.depart || 0, countFrom: p.t, countTo: p.t + 1.2, size: p.taille || 180, x: 540, y: p.y != null ? p.y : 360, at: p.t, ia: 1 };
    if (p.prefixe) it.prefix = p.prefixe; if (p.suffixe) it.suffix = p.suffixe; if (p.decimales) it.decimals = p.decimales;
    S.scenes = S.scenes || [];
    S.scenes.push({ type: 'board', layer: 'over', from: p.t, to: p.a != null ? p.a : p.t + 3, push: 0, ia: 1, items: [it] });
  },
};
