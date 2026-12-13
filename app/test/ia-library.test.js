const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lib = require('../lib/ia/library');

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ialib-'));
const ex = (o = {}) => ({ projet: 'p', kind: 'short', consigne: 'zoom', contexte: {}, ops: [], auteur: 'ia', verifie: true, verdict: null, raison: null, correction: null, ...o });

test('ajout, lecture, mise à jour', () => {
  const d = fresh();
  const id = lib.addExample(d, ex({ consigne: 'mets un zoom' }));
  lib.updateExample(d, id, { verdict: 'bon' });
  const all = lib.loadExamples(d);
  assert.strictEqual(all.length, 1);
  assert.strictEqual(all[0].verdict, 'bon');
  assert.ok(all[0].date);
});

test('similar par mots : la consigne proche passe devant', () => {
  const d = fresh();
  lib.addExample(d, ex({ consigne: 'baisse la musique ici' }));
  lib.addExample(d, ex({ consigne: 'zoom plus fort sur ce mot' }));
  const r = lib.similar(d, { consigne: 'un zoom plus fort ici', kind: 'short' }, 2);
  assert.strictEqual(r[0].consigne, 'zoom plus fort sur ce mot');
});

test('similar par vecteurs (cosinus), même type de projet d’abord', () => {
  const d = fresh();
  lib.addExample(d, ex({ consigne: 'a', vecteur: [1, 0] }));
  lib.addExample(d, ex({ consigne: 'b', vecteur: [0, 1] }));
  lib.addExample(d, ex({ consigne: 'c', vecteur: [0, 1], kind: '3d' }));
  const r = lib.similar(d, { consigne: 'x', kind: 'short', vecteur: [0.1, 1] }, 2);
  assert.deepStrictEqual(r.map(e => e.consigne), ['b', 'a']);
});

test('les exemples corrigés proches sont toujours montrés (jusqu’à 2)', () => {
  const d = fresh();
  for (let i = 0; i < 6; i++) lib.addExample(d, ex({ consigne: 'zoom fort sur le mot clé', verdict: 'bon' }));
  lib.addExample(d, ex({ consigne: 'zoom sur le mot', verdict: 'pas_bon', raison: 'trop fort', correction: { ops: [], auteur: 'claude' } }));
  lib.addExample(d, ex({ consigne: 'zoom ici', verdict: 'pas_bon', raison: 'trop tard', correction: { ops: [], auteur: 'claude' } }));
  const r = lib.similar(d, { consigne: 'zoom fort sur le mot clé', kind: 'short' }, 6);
  assert.strictEqual(r.length, 6);
  assert.strictEqual(r.filter(e => e.verdict === 'pas_bon').length, 2);
  assert.strictEqual(r.filter(e => e.verdict === 'bon').length, 4);
});

test('un 👎 ne retire pas les exemples 👍 du même outil', () => {
  const d = fresh();
  lib.addExample(d, ex({ consigne: 'zoom', verdict: 'bon', ops: [{ outil: 'zoom', t: 1, force: 1.2 }] }));
  lib.addExample(d, ex({ consigne: 'zoom', verdict: 'pas_bon', raison: 'non', ops: [{ outil: 'zoom', t: 1, force: 1.4 }] }));
  assert.strictEqual(lib.similar(d, { consigne: 'zoom', kind: 'short' }, 6).filter(e => e.verdict === 'bon').length, 1);
});

function corrected(d, ia, cl) {
  lib.addExample(d, ex({ verdict: 'pas_bon', raison: 'trop', ops: [{ outil: 'zoom', t: 2, force: ia }], correction: { auteur: 'claude', ops: [{ outil: 'zoom', t: 2.1, force: cl }] } }));
}

test('préférences : 3 corrections concordantes, formulées en « plutôt », jamais « jamais/toujours »', () => {
  const d = fresh();
  corrected(d, 1.4, 1.2); corrected(d, 1.35, 1.15);
  assert.deepStrictEqual(lib.derivePreferences(d), []);
  corrected(d, 1.3, 1.2);
  const p = lib.derivePreferences(d);
  assert.strictEqual(p.length, 1);
  assert.match(p[0].texte, /plutôt/);
  assert.doesNotMatch(p[0].texte, /jamais|toujours/i);
  assert.match(p[0].texte, /force/);
  assert.strictEqual(p[0].appuis.length, 3);
  assert.deepStrictEqual(lib.listPreferences(d).map(x => x.id), [p[0].id]);
});

test('corrections discordantes → aucune préférence ; préférence effacée → pas recréée', () => {
  const d = fresh();
  corrected(d, 1.4, 1.2); corrected(d, 1.1, 1.3); corrected(d, 1.4, 1.2);
  assert.deepStrictEqual(lib.derivePreferences(d), []);
  const d2 = fresh();
  corrected(d2, 1.4, 1.2); corrected(d2, 1.4, 1.2); corrected(d2, 1.4, 1.2);
  const [p] = lib.derivePreferences(d2);
  lib.deletePreference(d2, p.id);
  assert.deepStrictEqual(lib.derivePreferences(d2), []);
  assert.deepStrictEqual(lib.listPreferences(d2), []);
});

test('stats : faites, 👍, 👎, autonomie sur 30 jours', () => {
  const d = fresh();
  lib.addExample(d, ex({ verdict: 'bon' }));
  lib.addExample(d, ex({ verdict: 'pas_bon' }));
  lib.addExample(d, ex());
  lib.addExample(d, ex({ auteur: 'claude' }));
  const s = lib.stats(d);
  assert.deepStrictEqual(s, { faites: 3, bons: 1, pasBons: 1, autonomie: 75 });
});
