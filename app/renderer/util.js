// Petites aides partagées par les scripts de l'interface.
const $ = id => document.getElementById(id);
function fmtTime(t) {
  if (t == null || !isFinite(t)) return '–';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0').replace('.', ',')}`;
}
function fmtWhere(n) {
  if (n.start == null) return 'Note générale';
  return n.end == null ? fmtTime(n.start) : `${fmtTime(n.start)} → ${fmtTime(n.end)}`;
}
const STATE_LABEL = { a_faire: 'à faire', en_cours: 'en cours', fait: 'fait', question: 'question', echec: 'échec' };
const stateColor = s => getComputedStyle(document.documentElement).getPropertyValue(`--s-${s}`).trim() || '#999';
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
