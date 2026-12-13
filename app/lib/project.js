// Scan d'un dossier de projet, registre des versions, mots des sous-titres.
const fs = require('node:fs');
const path = require('node:path');
const { montageDir, readJson, writeJson } = require('./store');

const VIDEO = new Set(['.mov', '.mp4', '.m4v']);
const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const SOUND = new Set(['.wav', '.mp3', '.m4a']);
const SKIP = new Set(['node_modules', '.montage', '.git', 'frames']);
const RENDER_DIRS = new Set(['output', 'out']);

function scanProject(dir) {
  const res = { rushes: [], images: [], sounds: [], renders: [] };
  (function walk(d, depth, parentName) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && depth < 3) walk(full, depth + 1, e.name);
        continue;
      }
      const ext = path.extname(e.name).toLowerCase();
      const inRender = RENDER_DIRS.has(parentName) && depth === 1;
      if (inRender && ext === '.mp4') res.renders.push(full);
      // assets/ : la copie préparée par l'IA locale (source.mp4) et le matériel du montage, jamais des vidéos brutes.
      else if (VIDEO.has(ext) && !RENDER_DIRS.has(parentName) && path.relative(dir, full).split(path.sep)[0] !== 'assets') res.rushes.push(full);
      else if (IMAGE.has(ext)) res.images.push(full);
      else if (SOUND.has(ext)) res.sounds.push(full);
    }
  })(dir, 0, null);
  for (const k of Object.keys(res)) res[k].sort();
  return res;
}

const regFile = d => path.join(montageDir(d), 'versions.json');
const loadReg = d => readJson(regFile(d), { tracked: null, versions: [] });

function listVersions(projectDir) { return loadReg(projectDir).versions; }

function registerVersion(projectDir, sourceMp4, noteIds) {
  const reg = loadReg(projectDir);
  let n = reg.versions.reduce((m, v) => Math.max(m, v.n), 0) + 1;
  const vdir = path.join(montageDir(projectDir), 'versions');
  while (fs.existsSync(path.join(vdir, `v${n}.mp4`))) n++;
  const file = path.join(vdir, `v${n}.mp4`);
  fs.copyFileSync(sourceMp4, file, fs.constants.COPYFILE_EXCL);
  const v = { n, file, source: sourceMp4, createdAt: new Date().toISOString(), noteIds: [...noteIds] };
  reg.versions.push(v);
  writeJson(regFile(projectDir), reg);
  return v;
}

function trackedRender(projectDir) { return loadReg(projectDir).tracked; }
function setTrackedRender(projectDir, p) {
  const reg = loadReg(projectDir);
  reg.tracked = p;
  writeJson(regFile(projectDir), reg);
}

function loadWords(projectDir) {
  const tl = readJson(path.join(projectDir, 'assets', 'timeline.json'), null);
  if (!tl || !Array.isArray(tl.words)) return [];
  return tl.words.map(w => ({ text: w.text, start: w.start, end: w.end }));
}

// Si la vidéo suivie a changé hors de l'appli (correction faite dans le chat), elle devient une version.
function syncTracked(projectDir) {
  const tracked = trackedRender(projectDir);
  const versions = listVersions(projectDir);
  if (!tracked || !versions.length || !fs.existsSync(tracked)) return null;
  const a = fs.statSync(tracked);
  let b = null;
  try { b = fs.statSync(versions[versions.length - 1].file); } catch { /* copie disparue */ }
  if (b && a.size === b.size && a.mtimeMs <= b.mtimeMs + 1000) return null;
  return registerVersion(projectDir, tracked, []);
}

module.exports = { syncTracked, scanProject, listVersions, registerVersion, trackedRender, setTrackedRender, loadWords };
