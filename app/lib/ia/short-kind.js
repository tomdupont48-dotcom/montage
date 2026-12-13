// Shorts face caméra (moteur short-editing) : contexte, application des opérations, rendu, premier montage.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ROOT } = require('../job');
const { montageDir } = require('../store');
const { projectKind } = require('./kind');
const { outDuration } = require('./timemap');
const { readBlock, writeBlock, evalSpec } = require('./patch');
const { toSrcOp } = require('./registry');

const defaultEngine = () => process.env.MONTAGE_ENGINE || path.join(ROOT, '.claude', 'skills', 'short-editing', 'engine');
const specFile = d => path.join(d, 'source', 'spec.js');

function listFiles(dir, rel, depth, out) {
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.isDirectory()) { if (depth < 3 && e.name !== 'frames' && e.name !== 'matte') listFiles(path.join(dir, e.name), rel + '/' + e.name, depth + 1, out); }
    else out.push(rel + '/' + e.name);
  }
}

function libraryOf(engine) {
  const a = path.join(engine, '..', 'assets');
  const ls = (sub, re) => { try { return fs.readdirSync(path.join(a, sub)).filter(f => re.test(f)).map(f => path.join(a, sub, f)); } catch { return []; } };
  return { sfx: ls('sfx', /\.(mp3|wav)$/i), music: ls('music', /\.mp3$/i) };
}

function buildCtx(projectDir, { engine = defaultEngine() } = {}) {
  const kind = projectKind(projectDir);
  const ctx = { projectDir, kind, timeline: null, duration: 0, spec: null, assets: [], library: libraryOf(engine) };
  try { ctx.timeline = JSON.parse(fs.readFileSync(path.join(projectDir, 'assets', 'timeline.json'), 'utf8')); ctx.duration = outDuration(ctx.timeline); } catch {}
  if (kind === 'short') {
    try { ctx.spec = evalSpec(fs.readFileSync(specFile(projectDir), 'utf8')).SPEC; } catch {}
    listFiles(path.join(projectDir, 'assets'), 'assets', 0, ctx.assets);
  }
  return ctx;
}

function backupSpec(projectDir) {
  const dir = path.join(montageDir(projectDir), 'ia');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `spec-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.hrtime.bigint() % 100000n}.js`);
  fs.copyFileSync(specFile(projectDir), file);
  return file;
}

function restore(projectDir, backup) { fs.copyFileSync(backup, specFile(projectDir)); }

// ops = opérations validées, en temps monté. Retourne { backup, prepare }.
function applyOps(projectDir, ops, tools, ctx) {
  const backup = backupSpec(projectDir);
  try {
    const text = fs.readFileSync(specFile(projectDir), 'utf8');
    const src = ops.map(op => {
      const t = tools.get(op.outil);
      const p = { ...op };
      if (t.before) t.before(ctx, p);
      return toSrcOp(t, p, ctx);
    });
    const next = writeBlock(text, [...readBlock(text), ...src], tools);
    fs.writeFileSync(specFile(projectDir), next);
    const r = evalSpec(next);
    if (!r.SPEC || r.errors.length) throw new Error('ia_spec_invalide : ' + r.errors.join(' ; '));
    return { backup, prepare: ops.some(op => tools.get(op.outil).prepare) };
  } catch (e) {
    restore(projectDir, backup);
    throw /^ia_spec_invalide/.test(e.message) ? e : new Error('ia_spec_invalide : ' + e.message);
  }
}

function runEngine(args, { engine = defaultEngine(), engineFile = process.env.MONTAGE_ENGINE_FILE || 'short.mjs', cwd = ROOT, env = {}, timeoutMs = 30 * 60e3, onLog = () => {}, onSpawn = () => {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [path.join(engine, engineFile), ...args], { cwd, env: { ...process.env, ...env }, windowsHide: true });
    onSpawn(child);
    let tail = '';
    const on = d => { const s = d.toString(); tail = (tail + s).slice(-3000); onLog(s); };
    child.stdout.on('data', on); child.stderr.on('data', on);
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error(`rendu_echec : trop long (${args[0]})`)); }, timeoutMs);
    child.on('error', e => { clearTimeout(timer); reject(new Error('rendu_echec : ' + e.message)); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(tail) : reject(new Error(`rendu_echec : ${args[0]} code ${code}\n${tail.slice(-1200)}`)); });
  });
}

async function render(projectDir, opts = {}) {
  const start = Date.now() - 1000;
  if (opts.prepare) await runEngine(['prepare', projectDir], opts);
  await runEngine(['all', projectDir], opts);
  const out = path.join(projectDir, 'output');
  let best = null;
  try {
    for (const f of fs.readdirSync(out)) {
      if (!/\.mp4$/i.test(f) || /-(rough|draft)\.mp4$|^draft-|^video\.mp4$/i.test(f)) continue;
      const m = fs.statSync(path.join(out, f)).mtimeMs;
      if (m >= start && (!best || m > best.m)) best = { f: path.join(out, f), m };
    }
  } catch {}
  if (!best) throw new Error('rendu_echec : aucune vidéo produite dans output/');
  return best.f;
}

async function initShort(projectDir, rush, opts = {}) {
  await runEngine(['init', projectDir, '--source', rush], opts);
  await runEngine(['words', projectDir, 'fr'], opts);
  await runEngine(['prepare', projectDir], opts);
}

module.exports = { buildCtx, applyOps, restore, render, initShort, runEngine, defaultEngine, specFile };
