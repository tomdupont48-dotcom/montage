const path = require('node:path');
const beds = ctx => ((ctx.library && ctx.library.music) || []).map(f => path.basename(f).replace(/\.\w+$/, ''));
module.exports = {
  name: 'musique', kinds: ['short'],
  description: "Réglages de la musique de fond : changer de morceau (fond), son volume (-40 très bas … -18 fort, -28 normal), le point de départ dans le morceau (decalage, en s), ou la couper (coupee).",
  params: {
    fond: { type: 'enum', values: beds }, volume: { type: 'number', min: -40, max: -18 },
    decalage: { type: 'number', min: 0, max: 180 }, coupee: { type: 'boolean' },
  },
  check(p) { return ['fond', 'volume', 'decalage', 'coupee'].every(k => p[k] == null) ? ['rien à régler'] : []; },
  patch(S, p) {
    S.music = S.music || {}; S.mix = S.mix || {};
    if (p.fond != null) { S.music.bed = p.fond; delete S.music.src; }
    if (p.decalage != null) S.music.offset = p.decalage;
    if (p.volume != null) S.mix.music = p.volume;
    if (p.coupee != null) S.music.mute = p.coupee;
  },
};
