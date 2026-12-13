// 👍 / 👎 de Tom sur une note faite. Un 👎 veut dire « pas précisément ce que je voulais » :
// la note repart chez Claude avec la phrase de Tom, et l'exemple garde la comparaison. Rien n'est interdit.
const store = require('./store');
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
  if (exId) lib.updateExample(iaDir, exId, { verdict: 'pas_bon', raison: r });
}

module.exports = { setVerdict };
