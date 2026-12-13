// Toutes les compétences de l'IA locale : outils de départ (dans l'appli) + outils appris (ajoutés par Claude).
const path = require('node:path');
const { loadTools } = require('./registry');

const START_DIRS = [path.join(__dirname, 'tools', 'short')];

function allTools(iaDir) {
  const start = loadTools(START_DIRS);
  let learned = { actifs: [], inactifs: [] };
  try { learned = require('./learned-tools').refreshLearnedTools(iaDir, { startNames: [...start.tools.keys()] }); } catch {}
  const tools = new Map(start.tools);
  for (const t of learned.tools || []) if (!tools.has(t.name)) tools.set(t.name, t);
  return { tools, inactive: [...start.inactive, ...(learned.inactifs || [])], learned: learned.actifs || [] };
}

module.exports = { allTools, START_DIRS };
