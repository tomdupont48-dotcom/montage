const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verify, ingest } = require('../lib/ia/recette');
const { loadTools, toSrcOp } = require('../lib/ia/registry');
const { outToSrc } = require('../lib/ia/timemap');
const lib = require('../lib/ia/library');

const spec = fs.readFileSync(path.join(__dirname, 'data/spec-louvre.txt'), 'utf8');
const timeline = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/timeline-louvre.json'), 'utf8'));
const { tools } = loadTools([path.join(__dirname, '../lib/ia/tools/short')]);
const ctx = { projectDir: os.tmpdir(), kind: 'short', timeline, duration: timeline.duration, assets: [], library: { sfx: [], music: [] } };
const s = t => Math.round(outToSrc(timeline, t) * 1000) / 1000;
// Claude a modifié le spec à la main : un zoom et une correction de sous-titre.
const apres = spec + `\nwindow.SPEC.zoom.keys.push([${s(4)}, 1.2, 400]);\nwindow.SPEC.captions.emph.push('Régent');\n`;

test('recette conforme au changement réel → vérifiée', () => {
  assert.strictEqual(verify({ ops: [{ outil: 'zoom', t: 4, force: 1.2 }, { outil: 'sous_titre_valoriser', mot: 'Régent' }], specAvant: spec, specApres: apres, tools, ctx }), true);
});

test('recette incomplète, fausse ou invalide → non vérifiée', () => {
  assert.strictEqual(verify({ ops: [{ outil: 'zoom', t: 4, force: 1.2 }], specAvant: spec, specApres: apres, tools, ctx }), false);
  assert.strictEqual(verify({ ops: [{ outil: 'zoom', t: 4, force: 1.4 }, { outil: 'sous_titre_valoriser', mot: 'Régent' }], specAvant: spec, specApres: apres, tools, ctx }), false);
  assert.strictEqual(verify({ ops: [{ outil: 'inexistant' }], specAvant: spec, specApres: apres, tools, ctx }), false);
});

test('ingest : « manque » gardé, correction d’un 👎 attachée à l’exemple de l’IA', () => {
  const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  ingest({ iaDir, projectDir: 'p', note: { text: 'carte', start: 1 }, recette: { manque: 'une carte animée' }, tools, ctx });
  assert.strictEqual(lib.loadExamples(iaDir)[0].manque, 'une carte animée');
  const iaEx = lib.addExample(iaDir, { kind: 'short', consigne: 'zoom', ops: [{ outil: 'zoom', t: 4, force: 1.4 }], auteur: 'ia', verdict: 'pas_bon', raison: 'trop fort' });
  ingest({ iaDir, projectDir: 'p', note: { text: 'zoom', start: 4, exampleId: iaEx, forceClaude: true },
    recette: { ops: [{ outil: 'zoom', t: 4, force: 1.2 }, { outil: 'sous_titre_valoriser', mot: 'Régent' }] }, specAvant: spec, specApres: apres, tools, ctx });
  const ex = lib.loadExamples(iaDir).find(e => e.id === iaEx);
  assert.strictEqual(ex.correction.auteur, 'claude');
  assert.strictEqual(ex.correction.ops[0].force, 1.2);
  assert.strictEqual(ex.verdict, 'pas_bon');
});
