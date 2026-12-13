// Recettes de Claude : ce qu'il a fait, traduit dans les outils de l'IA locale, pour qu'elle apprenne.
const lib = require('./library');
const { readBlock, writeBlock, evalSpec } = require('./patch');
const { validateOp, toSrcOp } = require('./registry');

const TOL = 0.05;
function close(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= TOL;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => close(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ks = new Set([...Object.keys(a), ...Object.keys(b)].filter(k => k !== 'ia'));
    return [...ks].every(k => close(a[k], b[k]));
  }
  return a === b;
}

// Ce qu'on compare : les réglages que les outils touchent, sans exiger que les panneaux soient identiques au pixel près.
// L'ordre des listes ne compte pas (Claude peut ajouter une clé à la fin, un outil la range à sa place).
const sorted = list => [...list].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
const byTime = list => [...list].sort((x, y) => (Array.isArray(x) ? x[0] : 0) - (Array.isArray(y) ? y[0] : 0) || (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));

function digest(S) {
  const d = rawDigest(S);
  if (!d) return d;
  for (const k of Object.keys(d)) if (Array.isArray(d[k]) && k !== 'music') d[k] = k === 'emph' || k === 'replace' ? sorted(d[k]) : byTime(d[k]);
  return d;
}

function rawDigest(S) {
  if (!S) return null;
  const c = S.captions || {}, sx = S.sfx || {}, m = S.music || {};
  return {
    zoom: (S.zoom && S.zoom.keys) || [], layout: (S.layout && S.layout.keys) || [], shake: (S.shake && S.shake.keys) || [],
    scenes: (S.scenes || []).map(s => [s.from, (s.items || []).length]),
    extra: sx.extra || [], files: (sx.files || []).map(f => [f.src, f.at != null ? f.at : f.endAt]),
    replace: c.replace || [], emph: c.emph || [], hide: c.hide || [],
    music: [m.bed || null, m.offset != null ? m.offset : null, m.mute || false], mix: (S.mix && S.mix.music) != null ? S.mix.music : null,
    cut: S.cut || [], broll: (S.broll || []).map(b => [b.from, b.to]), bleep: S.bleep || [],
  };
}

function verify({ ops, specAvant, specApres, tools, ctx }) {
  try {
    if (!specAvant || !specApres || !ops.length) return false;
    const src = [];
    for (const op of ops) {
      const t = tools.get(op.outil);
      if (!t || validateOp(t, op, ctx).length) return false;
      const p = { ...op };
      if (t.before) t.before(ctx, p);
      src.push(toSrcOp(t, p, ctx));
    }
    const sim = evalSpec(writeBlock(specAvant, [...readBlock(specAvant), ...src], tools));
    if (!sim.SPEC || sim.errors.length) return false;
    return close(digest(sim.SPEC), digest(evalSpec(specApres).SPEC));
  } catch { return false; }
}

function ingest({ iaDir, projectDir, note, recette, specAvant, specApres, tools, ctx, consigne, verifie: deja }) {
  if (!recette || typeof recette !== 'object') return null;
  const kind = ctx ? ctx.kind : null;
  const base = { projet: projectDir, kind, consigne: consigne || note.text, contexte: { t: note.start, fin: note.end }, auteur: 'claude' };
  if (recette.manque) return lib.addExample(iaDir, { ...base, ops: [], manque: String(recette.manque), verifie: false });
  const ops = Array.isArray(recette.ops) ? recette.ops.filter(o => o && typeof o.outil === 'string') : [];
  if (!ops.length) return null;
  const verifie = deja === true || (kind === 'short' ? verify({ ops, specAvant, specApres, tools, ctx }) : false);
  const id = lib.addExample(iaDir, { ...base, ops, verifie });
  if (note.exampleId && note.forceClaude) {
    lib.updateExample(iaDir, note.exampleId, { correction: { ops, auteur: 'claude', verifie } });
    lib.derivePreferences(iaDir);
  }
  return id;
}

module.exports = { ingest, verify, digest };
