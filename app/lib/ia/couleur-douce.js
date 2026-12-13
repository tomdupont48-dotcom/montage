// Tom veut des couleurs douces : une couleur vive (jaune vif, rouge pur…) choisie par l'IA est adoucie, jamais refusée.
const HEX = /^#[0-9a-fA-F]{6}$/;

function toHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function toHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

const saturation = hex => (HEX.test(hex) ? toHsl(hex)[1] : 0);

function douce(hex) {
  if (typeof hex !== 'string' || !HEX.test(hex)) return hex;
  const [h, s, l] = toHsl(hex);
  if (s <= 0.45) return hex;
  return toHex(h, 0.4, Math.min(0.75, Math.max(0.5, l)));
}

function adoucir(p, keys = ['couleur', 'couleur_fort', 'fond']) {
  for (const k of keys) if (p[k] != null) p[k] = douce(p[k]);
}

module.exports = { douce, adoucir, saturation };
