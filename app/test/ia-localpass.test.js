const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startFake } = require('./fake-ollama');
const { localPass } = require('../lib/ia/localpass');
const { loadTools } = require('../lib/ia/registry');
const { evalSpec } = require('../lib/ia/patch');
const lib = require('../lib/ia/library');

const timeline = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/timeline-louvre.json'), 'utf8'));
const SPEC = evalSpec(fs.readFileSync(path.join(__dirname, 'data/spec-louvre.txt'), 'utf8')).SPEC;
const { tools } = loadTools([path.join(__dirname, '../lib/ia/tools/short')]);
const ctx = { projectDir: os.tmpdir(), kind: 'short', timeline, duration: timeline.duration, spec: SPEC, assets: ['assets/images/couronne.jpg'], library: { sfx: [], music: [] } };
const note = (o = {}) => ({ id: 'n' + Math.random().toString(36).slice(2), text: 'zoom plus fort ici', start: 3, end: null, state: 'a_faire', ...o });

async function withFake(reply, fn, opts = {}) {
  const f = await startFake({ reply, ...opts });
  try { return await fn(f); } finally { await f.close(); }
}
const run = (f, notes, extra = {}) => localPass({ notes, tools, ctx, iaDir: extra.iaDir || fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')),
  ollama: { base: f.base, model: 'qwen3:8b', embedModel: 'nomic-embed-text', seuil: 0.6, timeoutMs: extra.timeoutMs || 2000 }, ...extra });

test('« fait » valide → faite, avec le contexte pour la mémoire', () => withFake(
  { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.25 }], confiance: 0.9 },
  async f => {
    const n = note();
    const r = await run(f, [n]);
    assert.strictEqual(r.faites.length, 1);
    assert.deepStrictEqual(r.faites[0].ops, [{ outil: 'zoom', t: 3, force: 1.25 }]);
    assert.strictEqual(r.faites[0].partiel, false);
    assert.ok(r.faites[0].exemple.consigne.includes('zoom plus fort'));
    assert.deepStrictEqual(r.pourClaude, []);
  }));

test('« partiel » → faite en partie ET le reste part chez Claude', () => withFake(
  { etat: 'partiel', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], reste: 'trouver une photo du Louvre', confiance: 0.8 },
  async f => {
    const n = note();
    const r = await run(f, [n]);
    assert.strictEqual(r.faites[0].partiel, true);
    assert.deepStrictEqual(r.pourClaude, [{ id: n.id, raison: 'trouver une photo du Louvre', partiel: true }]);
  }));

test('outil inconnu, instant hors vidéo, confiance basse, « inconnu », ops vides → chez Claude', async () => {
  const cases = [
    [{ etat: 'fait', ops: [{ outil: 'teleporter', t: 3 }], confiance: 0.9 }, /outil inconnu/],
    [{ etat: 'fait', ops: [{ outil: 'zoom', t: 300, force: 1.2 }], confiance: 0.9 }, /hors de la vidéo/],
    [{ etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.4 }, /pas assez sûre/],
    [{ etat: 'inconnu', ops: [], raison: 'il me faut une carte animée', confiance: 0.9 }, /carte animée/],
    [{ etat: 'fait', ops: [], confiance: 0.9 }, /aucune opération/],
    [{ ops: 'n’importe quoi' }, /réponse illisible/],
  ];
  for (const [reply, re] of cases) {
    await withFake(reply, async f => {
      const r = await run(f, [note()]);
      assert.strictEqual(r.faites.length, 0, JSON.stringify(reply));
      assert.match(r.pourClaude[0].raison, re);
    });
  }
});

test('délai dépassé → chez Claude « trop de temps »', () => withFake({ etat: 'fait', ops: [] }, async f => {
  const r = await run(f, [note()], { timeoutMs: 50 });
  assert.match(r.pourClaude[0].raison, /trop de temps/);
}, { delayMs: 300 }));

test('projet sans outil, note forceClaude : chez Claude sans appeler le modèle', () => withFake({ etat: 'fait', ops: [] }, async f => {
  const r1 = await localPass({ notes: [note()], tools, ctx: { ...ctx, kind: '3d' }, iaDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')),
    ollama: { base: f.base, model: 'm', seuil: 0.6, timeoutMs: 2000 } });
  assert.match(r1.pourClaude[0].raison, /aucun outil/);
  const r2 = await run(f, [note({ forceClaude: true, correction: 'trop fort' })]);
  assert.match(r2.pourClaude[0].raison, /Tom/);
  assert.strictEqual(f.requests.filter(x => x.url === '/api/chat').length, 0);
}));

test('le message montre outils, mots prononcés, réglages proches, exemples corrigés et préférences', () => withFake(
  { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 },
  async f => {
    const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
    lib.addExample(iaDir, { kind: 'short', consigne: 'zoom plus fort sur ce mot', ops: [{ outil: 'zoom', t: 1, force: 1.4 }], auteur: 'ia',
      verdict: 'pas_bon', raison: 'trop fort', correction: { auteur: 'claude', ops: [{ outil: 'zoom', t: 1, force: 1.2 }] } });
    for (let i = 0; i < 3; i++) lib.addExample(iaDir, { kind: 'short', consigne: 'x', auteur: 'ia', ops: [{ outil: 'zoom', t: 1, force: 1.4 }],
      verdict: 'pas_bon', raison: 'trop', correction: { auteur: 'claude', ops: [{ outil: 'zoom', t: 1, force: 1.2 }] } });
    lib.derivePreferences(iaDir);
    await run(f, [note()], { iaDir });
    const body = f.requests.find(x => x.url === '/api/chat').body;
    const sys = body.messages[0].content, user = body.messages[1].content;
    assert.match(sys, /- zoom \{/);
    assert.match(sys, /sous_titres_reglages/);
    assert.match(sys, /trop fort/);
    assert.match(sys, /plutôt/);
    assert.match(user, /zoom plus fort ici/);
    assert.match(user, /3[,.]00/);
    assert.match(user, /Louvre|bijoux|prison|voleurs/i);
    assert.match(user, /zoom/i);
  }));

test('premier montage : la transcription entière est fournie', () => withFake({ etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 },
  async f => {
    await run(f, [note({ start: null, text: 'fais le montage, rythme max' })], { mode: 'premier' });
    const user = f.requests.find(x => x.url === '/api/chat').body.messages[1].content;
    assert.match(user, /premier montage/i);
    assert.match(user, /abonne|question|Louvre/i);
  }));

test('réponse refusée : une seconde chance avec les erreurs, puis Claude si toujours fausse', async () => {
  let n = 0;
  await withFake(req => (++n === 1 ? { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 9 }], confiance: 0.9 } : { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 }), async f => {
    const r = await run(f, [note()]);
    assert.strictEqual(r.faites.length, 1);
    const chats = f.requests.filter(q => /chat/.test(q.url));
    assert.strictEqual(chats.length, 2);
    assert.match(chats[1].body.messages.map(m => m.content).join('\n'), /refusée/);
  });
  await withFake({ etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 9 }], confiance: 0.9 }, async f => {
    const r = await run(f, [note()]);
    assert.strictEqual(r.faites.length, 0); assert.strictEqual(r.pourClaude.length, 1);
    assert.strictEqual(f.requests.filter(q => /chat/.test(q.url)).length, 2);
  });
});

test('note à un instant : chaque mot proche avec son instant, et l’instant de la note à garder tel quel', () => withFake(
  { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 }, async f => {
    await run(f, [note({ start: 4 })]);
    const user = f.requests.find(q => /chat/.test(q.url)).body.messages[1].content;
    assert.match(user, /4,14 voleurs|4\.14 voleurs/);
    assert.match(user, /t = 4(,|\.)00/);
  }));

test('le message système contient sa mémoire et les goûts retenus par Claude', async () => {
  const m = require('../lib/ia/memoire');
  const iaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  m.saveMemoire(iaDir, { description: 'Le pop toujours discret', type: 'gout', comment: 'gain -16' });
  const cm = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-'));
  fs.writeFileSync(path.join(cm, 'a.md'), '---\nname: a\ndescription: "Fins avec Abonne-toi gros"\nmetadata:\n  type: feedback\n---\n');
  process.env.MONTAGE_CLAUDE_MEMORY = cm;
  try {
    await withFake({ etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 }, async f => {
      await run(f, [note()], { iaDir });
      const sys = f.requests.find(q => /chat/.test(q.url)).body.messages[0].content;
      assert.match(sys, /Le pop toujours discret/); assert.match(sys, /gain -16/);
      assert.match(sys, /- Fins avec Abonne-toi gros/);
    });
  } finally { delete process.env.MONTAGE_CLAUDE_MEMORY; }
});

test('note demandée à Claude depuis la conversation → passe chez Claude sans appel au modèle', () => withFake({ etat: 'fait', ops: [] }, async f => {
  const r = await run(f, [note({ demandeClaude: true })]);
  assert.strictEqual(r.pourClaude.length, 1); assert.match(r.pourClaude[0].raison, /demandé que Claude/);
  assert.strictEqual(f.requests.filter(q => q.url === '/api/chat').length, 0);
}));

// ---- Premier montage par morceaux de 15 s ----
const fenetre = body => { const m = /entre ([\d,.]+) et ([\d,.]+) s/.exec(body.messages[1].content); return m ? [Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.'))] : null; };

test('premier montage : un appel court par morceau de 15 s, tous les zooms réunis, rien pour Claude', async () => {
  await withFake(body => { const [a] = fenetre(body); return { etat: 'fait', ops: [{ outil: 'zoom', t: a + 1, force: 1.2 }], confiance: 0.9 }; }, async f => {
    const n = note({ start: null, text: 'fais le montage, rythme max' });
    const r = await run(f, [n], { mode: 'premier' });
    const chats = f.requests.filter(q => q.url === '/api/chat');
    assert.strictEqual(chats.length, Math.ceil(timeline.duration / 15));
    assert.deepStrictEqual(chats.map(c => fenetre(c.body)[0]), chats.map((_, i) => i * 15));
    for (const c of chats) assert.ok(c.body.messages[1].content.length < 2500, 'demande courte');
    assert.strictEqual(r.faites.length, 1);
    assert.strictEqual(r.faites[0].ops.length, chats.length);
    assert.strictEqual(r.faites[0].partiel, false);
    assert.deepStrictEqual(r.pourClaude, []);
  });
});

test('premier montage : un morceau qui rate une fois est refait, sans passer la main', async () => {
  let n15 = 0;
  await withFake(body => { const [a] = fenetre(body); if (a === 15 && ++n15 === 1) return 'pas du json'; return { etat: 'fait', ops: [{ outil: 'zoom', t: a + 1, force: 1.2 }], confiance: 0.9 }; }, async f => {
    const r = await run(f, [note({ start: null, text: 'fais le montage' })], { mode: 'premier' });
    assert.strictEqual(n15, 2);
    assert.deepStrictEqual(r.pourClaude, []);
    assert.strictEqual(r.faites[0].partiel, false);
  });
});

test('premier montage : un morceau qui échoue vraiment (2 fois) → seul ce morceau part chez Claude', async () => {
  await withFake(body => { const [a] = fenetre(body); if (a === 15) return 'pas du json'; return { etat: 'fait', ops: [{ outil: 'zoom', t: a + 1, force: 1.2 }], confiance: 0.9 }; }, async f => {
    const n = note({ start: null, text: 'fais le montage' });
    const r = await run(f, [n], { mode: 'premier' });
    assert.strictEqual(r.faites[0].partiel, true);
    assert.ok(r.faites[0].ops.every(o => o.t < 15 || o.t >= 30));
    assert.strictEqual(r.pourClaude.length, 1);
    assert.strictEqual(r.pourClaude[0].partiel, true);
    assert.match(r.pourClaude[0].raison, /15[,.]0+ à 30/);
  });
});

test('premier montage : un morceau calme peut ne rien ajouter', async () => {
  await withFake(body => { const [a] = fenetre(body); return a === 0 ? { etat: 'fait', ops: [{ outil: 'zoom', t: 1, force: 1.2 }], confiance: 0.9 } : { etat: 'fait', ops: [], confiance: 0.9 }; }, async f => {
    const r = await run(f, [note({ start: null, text: 'fais le montage' })], { mode: 'premier' });
    assert.deepStrictEqual(r.pourClaude, []);
    assert.strictEqual(r.faites[0].ops.length, 1);
  });
});

test('premier montage : un texte qui déborde à peine de la fin est recalé, pas refusé', async () => {
  const D = timeline.duration;
  await withFake(body => { const [a] = fenetre(body); return { etat: 'fait', ops: a >= 30 ? [{ outil: 'texte', t: a + 1, a: D + 0.3, texte: 'fin' }] : [], confiance: 0.9 }; }, async f => {
    const r = await run(f, [note({ start: null, text: 'fais le montage' })], { mode: 'premier' });
    assert.deepStrictEqual(r.pourClaude, []);
    assert.ok(r.faites[0].ops[0].a <= D);
  });
});

test('premier montage : 2e essai encore avec un effet mal écrit → on garde les bons, le morceau est fait', async () => {
  await withFake(body => { const [a] = fenetre(body);
    return { etat: 'fait', ops: a === 15 ? [{ outil: 'zoom', t: 16, force: 1.2 }, { outil: 'texte', t: 17, a: 18, 'text,': 'x' }] : [{ outil: 'zoom', t: a + 1, force: 1.2 }], confiance: 0.9 }; }, async f => {
    const r = await run(f, [note({ start: null, text: 'fais le montage' })], { mode: 'premier' });
    assert.deepStrictEqual(r.pourClaude, []);
    assert.ok(r.faites[0].ops.some(o => o.t === 16));
    assert.ok(!r.faites[0].ops.some(o => o.outil === 'texte'));
  });
});
