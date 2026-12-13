// Type de projet, pour choisir la boîte à outils de l'IA locale.
const fs = require('node:fs');
const path = require('node:path');
const { scanProject } = require('../project');

function has3d(dir, depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (depth < 2 && !['node_modules', '.montage', '.git', 'frames'].includes(e.name) && has3d(path.join(dir, e.name), depth + 1)) return true;
    } else if (/\.(blend|uproject)$/i.test(e.name)) return true;
  }
  return false;
}

function projectKind(dir) {
  if (fs.existsSync(path.join(dir, 'source', 'spec.js'))) return 'short';
  if (has3d(dir)) return '3d';
  const scan = scanProject(dir);
  if (!scan.renders.length && scan.rushes.length) return 'short-vide';
  return 'autre';
}

module.exports = { projectKind };
