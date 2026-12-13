// Outils de l'IA locale : format, vérification des opérations, chargement.
// Un outil = { name, description, kinds, params, check?(p, ctx) -> erreurs, patch?(S, p), run?(ctx, p), final? }.
// Types de paramètres : number, string, boolean, enum (values: liste ou ctx => liste),
// temps (secondes dans la vidéo montée, converties en temps du rush avant le patch).
const fs = require('node:fs');
const path = require('node:path');
const { outToSrc } = require('./timemap');

function checkParam(name, spec, v, ctx) {
  switch (spec.type) {
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return `${name} doit être un nombre`;
      if (spec.min != null && v < spec.min) return `${name} trop petit (min ${spec.min})`;
      if (spec.max != null && v > spec.max) return `${name} trop grand (max ${spec.max})`;
      return null;
    case 'temps':
      if (typeof v !== 'number' || !Number.isFinite(v)) return `${name} doit être un instant en secondes`;
      if (v < 0 || (ctx.duration && v > ctx.duration + 0.05)) return `${name} est hors de la vidéo (${v} s)`;
      if (ctx.timeline && outToSrc(ctx.timeline, Math.min(v, ctx.duration || v)) == null) return `${name} ne tombe pas dans la vidéo montée`;
      return null;
    case 'string':
      if (typeof v !== 'string' || !v.length) return `${name} doit être un texte`;
      if (spec.max && v.length > spec.max) return `${name} trop long (max ${spec.max} caractères)`;
      return null;
    case 'boolean':
      return typeof v === 'boolean' ? null : `${name} doit être vrai ou faux`;
    case 'enum': {
      const values = typeof spec.values === 'function' ? spec.values(ctx) : spec.values;
      return values.includes(v) ? null : `${name} doit être l'un de : ${values.slice(0, 30).join(', ')}`;
    }
    case 'list':
      return Array.isArray(v) ? null : `${name} doit être une liste`;
    default:
      return `${name} : type inconnu`;
  }
}

function validateOp(tool, op, ctx = {}) {
  const errs = [];
  if (!op || typeof op !== 'object') return ['opération illisible'];
  for (const k of Object.keys(op)) if (k !== 'outil' && !(k in tool.params)) errs.push(`champ inconnu « ${k} » pour ${tool.name}`);
  for (const [name, spec] of Object.entries(tool.params)) {
    if (op[name] == null) { if (spec.required) errs.push(`${name} manquant pour ${tool.name}`); continue; }
    const e = checkParam(name, spec, op[name], ctx);
    if (e) errs.push(e);
  }
  if (!errs.length && typeof tool.check === 'function') {
    try { errs.push(...(tool.check(op, ctx) || [])); } catch (e) { errs.push(`${tool.name} : ${e.message}`); }
  }
  return errs;
}

// Remplace les instants (temps monté) par les instants du rush ; garde t_out pour la mémoire.
function toSrcOp(tool, op, ctx) {
  const out = { ...op };
  for (const [name, spec] of Object.entries(tool.params)) {
    if (spec.type === 'temps' && typeof op[name] === 'number') {
      const t = Math.min(op[name], ctx.duration || op[name]);
      out[name] = ctx.timeline ? Math.round(outToSrc(ctx.timeline, t) * 1000) / 1000 : t;
    }
  }
  return out;
}

function shapeError(t) {
  if (!t || typeof t !== 'object') return "le fichier n'exporte pas d'outil";
  if (typeof t.name !== 'string' || !/^[a-z0-9_]+$/.test(t.name)) return 'nom manquant ou invalide (minuscules, chiffres, _)';
  if (typeof t.description !== 'string' || !t.description) return 'description manquante';
  if (!Array.isArray(t.kinds) || !t.kinds.length) return 'kinds manquant';
  if (!t.params || typeof t.params !== 'object') return 'params manquant';
  if (typeof t.patch !== 'function' && typeof t.run !== 'function') return 'ni patch ni run';
  for (const [k, sp] of Object.entries(t.params)) {
    if (!sp || !PARAM_TYPES.includes(sp.type)) return `paramètre ${k} : type inconnu (${sp && sp.type})`;
    if (sp.type === 'enum' && !Array.isArray(sp.values) && typeof sp.values !== 'function') return `paramètre ${k} : enum sans values`;
  }
  return null;
}

const PARAM_TYPES = ['number', 'temps', 'string', 'boolean', 'enum', 'list'];

// Charge un seul fichier d'outil ; { tool } ou { raison }.
function loadToolFile(full) {
  try {
    delete require.cache[require.resolve(full)];
    const t = require(full);
    const err = shapeError(t);
    return err ? { raison: err, name: t && t.name } : { tool: t };
  } catch (e) { return { raison: `plante au chargement : ${e.message}` }; }
}

function loadTools(dirs) {
  const tools = new Map();
  const inactive = [];
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => f.endsWith('.js') && !f.endsWith('.test.js')).sort(); } catch { continue; }
    for (const f of files) {
      const full = path.join(dir, f);
      try {
        delete require.cache[require.resolve(full)];
        const t = require(full);
        const err = shapeError(t);
        if (err) { inactive.push({ file: f, name: t && t.name, raison: err }); continue; }
        if (tools.has(t.name)) { inactive.push({ file: f, name: t.name, raison: 'nom déjà pris par un autre outil' }); continue; }
        tools.set(t.name, t);
      } catch (e) {
        inactive.push({ file: f, raison: `plante au chargement : ${e.message}` });
      }
    }
  }
  return { tools, inactive };
}

function describeTools(tools, kind) {
  const L = [];
  for (const t of tools.values()) {
    if (kind && !t.kinds.includes(kind)) continue;
    const ps = Object.entries(t.params).map(([n, s]) => {
      let ty = s.type;
      if (s.type === 'enum') ty = 'un de [' + (typeof s.values === 'function' ? '…' : s.values.join('|')) + ']';
      if (s.type === 'number' && (s.min != null || s.max != null)) ty += ` ${s.min ?? ''}..${s.max ?? ''}`;
      return `${n}${s.required ? '' : '?'}: ${ty}${s.doc ? ' (' + s.doc + ')' : ''}`;
    });
    L.push(`- ${t.name} { ${ps.join(', ')} } : ${t.description}`);
  }
  return L.join('\n');
}

module.exports = { loadToolFile, validateOp, toSrcOp, loadTools, describeTools, shapeError };
