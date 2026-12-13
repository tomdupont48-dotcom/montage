// Le bloc de l'IA locale à la fin de source/spec.js. Le reste du fichier n'est jamais touché.
// Le bloc garde les opérations (temps du rush) en JSON et le code de chaque outil utilisé,
// puis les applique à window.SPEC quand le moteur charge le spec.
const vm = require('node:vm');

const START = '// <<IA-LOCALE>>';
const END = '// <</IA-LOCALE>>';
const OPS_PREFIX = 'var OPS = ';

function splitSpec(text) {
  const i = text.indexOf(START);
  if (i < 0) return { head: text, block: null };
  const j = text.indexOf(END, i);
  return { head: text.slice(0, i), block: text.slice(i, j < 0 ? text.length : j + END.length) };
}

function readBlock(text) {
  const { block } = splitSpec(text);
  if (!block) return [];
  const line = block.split('\n').find(l => l.startsWith(OPS_PREFIX));
  if (!line) return [];
  try { return JSON.parse(line.slice(OPS_PREFIX.length).replace(/;\s*$/, '')); } catch { return []; }
}

function fnSource(fn) {
  const s = fn.toString().trim();
  if (/^(async\s+)?function\b/.test(s) || /^\(?[\w\s,]*\)?\s*=>/.test(s)) return s;
  return 'function ' + s; // méthode abrégée « patch(S, p) {…} »
}

function writeBlock(text, ops, tools) {
  const head = splitSpec(text).head.replace(/\s*$/, '');
  const used = [...new Set(ops.map(o => o.outil))];
  const L = [START + " (écrit par l'appli Montage : ne pas modifier à la main)", ';(function () {',
    'var S = window.SPEC;', OPS_PREFIX + JSON.stringify(ops) + ';', 'var T = {};'];
  for (const name of used) {
    const t = tools.get(name);
    if (!t || typeof t.patch !== 'function') throw new Error(`outil_sans_patch: ${name}`);
    L.push(`T[${JSON.stringify(name)}] = ${fnSource(t.patch)};`);
  }
  L.push('window.__IA_ERR = [];',
    'for (var i = 0; i < OPS.length; i++) { var o = OPS[i];',
    '  try { T[o.outil](S, o); } catch (e) { window.__IA_ERR.push(o.outil + " : " + (e && e.message || e)); } }',
    '})();', END);
  return head + '\n\n' + L.join('\n') + '\n';
}

function evalSpec(text) {
  const window = {};
  try {
    vm.runInNewContext(text, { window, console: { log() {}, warn() {}, error() {} } }, { timeout: 3000 });
  } catch (e) {
    return { SPEC: null, errors: [String(e && e.message || e)] };
  }
  if (!window.SPEC) return { SPEC: null, errors: ['window.SPEC absent'] };
  // Copie en objets de ce contexte-ci (les fonctions éventuelles du spec sont laissées de côté).
  return { SPEC: JSON.parse(JSON.stringify(window.SPEC)), errors: Array.from(window.__IA_ERR || [], String) };
}

module.exports = { START, END, readBlock, writeBlock, evalSpec, splitSpec };
