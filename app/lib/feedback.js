// 👍 / 👎 de Tom sur une note faite. Un 👎 veut dire « pas précisément ce que je voulais » :
// la note repart chez Claude avec la phrase de Tom, et l'exemple garde la comparaison. Rien n'est interdit.
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { readBlock, writeBlock } = require('./ia/patch');
const { allTools } = require('./ia/toolbox');
const lib = require('./ia/library');

function setVerdict(projectDir, noteId, { verdict, raison = null }, iaDir = lib.defaultIaDir()) {
  const n = store.loadNotes(projectDir).find(x => x.id === noteId);
  if (!n) throw new Error('note_inconnue');
  const undo = n.state === 'a_faire' && n.verdict === 'pas_bon' && n.forceClaude; // changer d'avis avant le renvoi
  if (n.state !== 'fait' && !undo) throw new Error('pas_faite');
  const exId = n.by === 'claude' ? (n.claudeExampleId || n.exampleId) : (n.exampleId || n.claudeExampleId);
  if (verdict === 'bon') {
    store.updateNote(projectDir, noteId, { verdict: 'bon', verdictRaison: null, ...(undo ? { state: 'fait', forceClaude: false, correction: null } : {}) });
    if (exId) lib.updateExample(iaDir, exId, { verdict: 'bon', raison: null });
    return;
  }
  if (verdict !== 'pas_bon') throw new Error('verdict_inconnu');
  const r = String(raison || '').trim();
  if (!r) throw new Error('raison_manquante');
  store.updateNote(projectDir, noteId, { verdict: 'pas_bon', verdictRaison: r, state: 'a_faire', forceClaude: true, correction: r });
  if (n.by === 'ia' || n.by === 'ia+claude') removeIaOps(projectDir, noteId, iaDir);
  if (exId) lib.updateExample(iaDir, exId, { verdict: 'pas_bon', raison: r });
}

// Retire du bloc IA-LOCALE de spec.js les opérations de cette note, pour que Claude la refasse à sa façon.
// La version déjà rendue reste intacte ; l'exemple garde ce que l'IA avait fait, pour la comparaison.
function removeIaOps(projectDir, noteId, iaDir) {
  const file = path.join(projectDir, 'source', 'spec.js');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const ops = readBlock(text);
  const keep = ops.filter(o => o._note !== noteId);
  if (keep.length === ops.length) return;
  fs.writeFileSync(file, writeBlock(text, keep, allTools(iaDir).tools));
}

module.exports = { setVerdict };
