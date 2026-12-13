const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeBlock, evalSpec } = require('../lib/ia/patch');
const { validateOp, toSrcOp, loadTools } = require('../lib/ia/registry');
const { outToSrc } = require('../lib/ia/timemap');

const spec = fs.readFileSync(path.join(__dirname, 'data/spec-louvre.txt'), 'utf8');
const timeline = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/timeline-louvre.json'), 'utf8'));
const { tools, inactive } = loadTools([path.join(__dirname, '../lib/ia/tools/short')]);
const libDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'));
fs.writeFileSync(path.join(libDir, 'riser.mp3'), 'x');
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
const ctx = {
  projectDir, kind: 'short', timeline, duration: timeline.duration,
  assets: ['assets/images/couronne.jpg', 'assets/icons/cadenas.png', 'assets/sfx/zhhh.mp3'],
  library: { sfx: [path.join(libDir, 'riser.mp3')], music: ['/m/thriller.mp3', '/m/neon.mp3'] },
};
const base = evalSpec(spec).SPEC;
const src = t => Math.round(outToSrc(timeline, t) * 1000) / 1000;

function run(...ops) {
  const out = [];
  for (const op of ops) {
    const t = tools.get(op.outil);
    assert.ok(t, `outil ${op.outil}`);
    assert.deepStrictEqual(validateOp(t, op, ctx), [], `${op.outil} valide`);
    const p = { ...op };
    if (t.before) t.before(ctx, p);
    out.push(toSrcOp(t, p, ctx));
  }
  const r = evalSpec(writeBlock(spec, out, tools));
  assert.deepStrictEqual(r.errors, []);
  return r.SPEC;
}
const errs = op => validateOp(tools.get(op.outil), op, ctx);

test('tous les outils de départ se chargent', () => {
  assert.deepStrictEqual(inactive, []);
  assert.ok(tools.size >= 26, `${tools.size} outils`);
});

test('zoom ajoute une clé en temps du rush, et remplace celle au même instant', () => {
  const S = run({ outil: 'zoom', t: 3, force: 1.3 });
  const k = S.zoom.keys.find(x => Math.abs(x[0] - src(3)) < 1e-6);
  assert.deepStrictEqual(k, [src(3), 1.3, 400]);
  assert.strictEqual(S.zoom.keys.length, base.zoom.keys.length + 1);
  const S2 = run({ outil: 'zoom', t: 3, force: 1.3 }, { outil: 'zoom', t: 3, force: 1.1, instant: false });
  assert.strictEqual(S2.zoom.keys.length, base.zoom.keys.length + 1);
  assert.ok(S2.zoom.keys.some(x => Math.abs(x[0] - src(3)) < 1e-6 && x[1] === 1.1 && x.length === 2));
});

test('zoom_retirer enlève le zoom le plus proche', () => {
  const S = run({ outil: 'zoom', t: 3, force: 1.3 }, { outil: 'zoom_retirer', t: 3.1 });
  assert.strictEqual(S.zoom.keys.length, base.zoom.keys.length);
});

test('zoom hors de la vidéo ou trop fort est refusé', () => {
  assert.ok(errs({ outil: 'zoom', t: 99, force: 1.2 }).length);
  assert.ok(errs({ outil: 'zoom', t: 3, force: 2 }).length);
});

test('texte, gros_titre, image, compteur, coche ajoutent chacun un panneau', () => {
  const S = run(
    { outil: 'texte', t: 5, texte: 'Volés !', fond: '#F4E6D4' },
    { outil: 'gros_titre', t: 8, texte: 'Personne ne sait', mot_fort: 'Personne' },
    { outil: 'image', t: 10, fichier: 'assets/images/couronne.jpg', cadre: true },
    { outil: 'compteur', t: 12, valeur: 88, suffixe: ' M€' },
    { outil: 'coche', t: 14, texte: 'Arrêtés' });
  const added = S.scenes.slice(base.scenes.length);
  assert.deepStrictEqual(added.map(s => s.items[0].k), ['label', 'text', 'img', 'counter', 'check']);
  assert.strictEqual(added[0].from, src(5));
  assert.strictEqual(added[0].items[0].text, 'Volés !');
  assert.strictEqual(added[2].items[0].frame, 10);
  assert.strictEqual(added[3].items[0].value, 88);
});

test('image absente du projet est refusée', () => {
  assert.match(errs({ outil: 'image', t: 3, fichier: 'assets/images/absente.jpg' }).join(' '), /fichier/);
});

test('scene_retirer, element_retirer, texte_modifier, scene_deplacer agissent sur les panneaux existants', () => {
  const hook = base.scenes[0];
  const tHook = 0.5; // le panneau d'accroche couvre le début
  let S = run({ outil: 'scene_retirer', t: tHook });
  assert.strictEqual(S.scenes.length, base.scenes.length - 1);
  S = run({ outil: 'texte_modifier', t: 0, ancien: '88 millions', texte: '88 M€ envolés', taille: 80 });
  assert.strictEqual(S.scenes[0].items[0].text, '88 M€ envolés');
  assert.strictEqual(S.scenes[0].items[0].size, 80);
  S = run({ outil: 'element_retirer', t: 0, texte: '88 millions' });
  assert.strictEqual(S.scenes[0].items.length, hook.items.length - 1);
  S = run({ outil: 'scene_deplacer', t: tHook, vers: 1 });
  assert.ok(Math.abs(S.scenes[0].from - src(1)) < 1e-6);
  assert.ok(Math.abs(S.scenes[0].items[1].at - (hook.items[1].at + src(1) - hook.from)) < 1e-6);
});

test('un outil de panneau sur un instant vide plante proprement (erreur signalée, pas de crash)', () => {
  const r = evalSpec(writeBlock(spec, [toSrcOp(tools.get('scene_retirer'), { outil: 'scene_retirer', t: 33 }, ctx)], tools));
  assert.strictEqual(r.errors.length, 1);
});

test('effets : secousse, glitch, effet_image, mise_en_page', () => {
  const S = run({ outil: 'secousse', t: 4 }, { outil: 'glitch', t: 6 },
    { outil: 'effet_image', t: 7, a: 9, saturation: 0 }, { outil: 'mise_en_page', t: 10, mode: 'papier' });
  assert.ok(S.shake.keys.some(k => k[0] === src(4)));
  assert.deepStrictEqual(S.glitch.keys, [[src(6), 0.4, 1]]);
  assert.ok(S.fx.keys.some(k => k[1].sat === 0));
  assert.ok(S.layout.keys.some(k => k[0] === src(10) && k[1] === 1920));
  assert.ok(errs({ outil: 'effet_image', t: 7, a: 9 }).length, 'aucun effet');
});

test('image_plein_ecran et couper demandent une préparation', () => {
  assert.ok(tools.get('image_plein_ecran').prepare && tools.get('couper').prepare);
  const S = run({ outil: 'image_plein_ecran', t: 4, a: 6, fichier: 'assets/images/couronne.jpg' }, { outil: 'couper', t: 20, a: 20.5 });
  assert.strictEqual(S.broll.length, 1);
  assert.strictEqual(S.media[S.broll[0].media].src, 'assets/images/couronne.jpg');
  assert.deepStrictEqual(S.cut.at(-1), [src(20), src(20.5)]);
});

test('bruitages : intégré, du projet, de la bibliothèque (copié), retrait', () => {
  const S = run({ outil: 'bruitage', t: 4, son: 'pop' }, { outil: 'bruitage', t: 5, son: 'zhhh', impact: true },
    { outil: 'bruitage', t: 6, son: 'riser', finit_sur: true, gain: -14 });
  assert.ok(S.sfx.extra.some(e => e[0] === src(4) && e[1] === 'pop'));
  assert.ok(S.sfx.files.some(f => f.src === 'assets/sfx/zhhh.mp3' && f.peak && f.at === src(5)));
  assert.ok(S.sfx.files.some(f => f.src === 'assets/sfx/riser.mp3' && f.endAt === src(6)));
  assert.ok(fs.existsSync(path.join(projectDir, 'assets/sfx/riser.mp3')));
  const S2 = run({ outil: 'bruitage', t: 4, son: 'pop' }, { outil: 'bruitage_retirer', t: 4 });
  assert.strictEqual(S2.sfx.extra.length, base.sfx.extra.length);
  assert.ok(errs({ outil: 'bruitage', t: 4, son: 'inexistant' }).length);
});

test('musique, coupure, bip', () => {
  const S = run({ outil: 'musique', fond: 'neon', volume: -32 }, { outil: 'musique_coupure', t: 9 }, { outil: 'bip', t: 2, a: 2.4 });
  assert.strictEqual(S.music.bed, 'neon');
  assert.strictEqual(S.mix.music, -32);
  assert.deepStrictEqual(S.music.drops, [src(9)]);
  assert.deepStrictEqual(S.bleep, [[src(2), src(2.4)]]);
  assert.ok(errs({ outil: 'musique', fond: 'inconnu' }).length);
});

test('sous-titres : corriger sans doublon, valoriser, masquer, régler', () => {
  const S = run({ outil: 'sous_titre_corriger', de: 'loup', vers: 'Louvre' }, { outil: 'sous_titre_valoriser', mot: 'prison' },
    { outil: 'sous_titres_masquer', t: 3, a: 5 }, { outil: 'sous_titres_reglages', taille: 64, couleur_fort: '#F2B48C' });
  assert.strictEqual(S.captions.replace.filter(r => r[0] === 'loup').length, 1);
  assert.ok(S.captions.emph.includes('prison'));
  assert.deepStrictEqual(S.captions.hide.at(-1), [src(3), src(5)]);
  assert.strictEqual(S.captions.size, 64);
  assert.ok(errs({ outil: 'sous_titres_reglages', couleur: 'jaune' }).length);
});

test('couleurs vives adoucies : le jaune vif ne passe jamais tel quel (goût de Tom)', () => {
  const { douce, saturation } = require('../lib/ia/couleur-douce');
  const { loadTools } = require('../lib/ia/registry');
  const { tools } = loadTools([require('node:path').join(__dirname, '../lib/ia/tools/short')]);
  for (const name of ['gros_titre', 'texte', 'texte_modifier', 'sous_titres_reglages']) {
    const p = { couleur: '#FFD700', couleur_fort: '#FFFF00', fond: '#FF0000' };
    tools.get(name).before({}, p);
    for (const k of ['couleur', 'couleur_fort', 'fond']) if (tools.get(name).params[k]) assert.ok(saturation(p[k]) <= 0.45, `${name}.${k} = ${p[k]}`);
  }
  assert.strictEqual(douce('#FFFFFF'), '#FFFFFF');
  assert.strictEqual(douce('blue'), 'blue');
  assert.strictEqual(douce('#8FA89A'), '#8FA89A');
});

test('compteur : un nombre qui déborderait de l’écran ou une unité devant est refusé (elle réessaie)', () => {
  const { loadTools, validateOp } = require('../lib/ia/registry');
  const { tools } = loadTools([require('node:path').join(__dirname, '../lib/ia/tools/short')]);
  const c = tools.get('compteur'), ctx = { duration: 30, timeline: null };
  assert.ok(validateOp(c, { outil: 'compteur', t: 2, valeur: 88000000, prefixe: 'M€', taille: 180 }, ctx).length);
  assert.ok(validateOp(c, { outil: 'compteur', t: 2, valeur: 88000000, taille: 180 }, ctx).some(e => /trop large/.test(e)));
  assert.deepStrictEqual(validateOp(c, { outil: 'compteur', t: 2, valeur: 88, suffixe: ' M€' }, ctx), []);
});
