// Le passage de l'IA locale : pour chaque note, elle fait, fait en partie, ou passe la main à Claude.
const ollama = require('./ollama');
const lib = require('./library');
const memoire = require('./memoire');
const { validateOp, describeTools } = require('./registry');
const { srcToOut } = require('./timemap');

const GOUTS = [
  "Histoires face caméra : Tom en plein écran, image naturelle (ne jamais l'assombrir), 4 à 5 illustrations au plus, le rythme vient d'un zoom à chaque phrase.",
  'Textes épurés, couleurs douces (crème, pêche, sauge), jamais de jaune vif ni de gros contour.',
  "Animations variées et discrètes, chacune sur le mot qu'elle illustre ; il aime le rythme et le dynamisme.",
  "La vidéo s'ouvre sur sa meilleure réplique avec un texte d'accroche en 2 lignes.",
];

const f2 = t => (Math.round(t * 100) / 100).toFixed(2).replace('.', ',');

function transcript(ctx, from = 0, to = Infinity) {
  const words = (ctx.timeline && ctx.timeline.words) || [];
  const lines = [];
  let cur = null;
  for (const w of words) {
    if (w.end < from || w.start > to) continue;
    if (!cur || cur.n >= 9 || /[.!?]$/.test(cur.last)) { cur = { t: w.start, txt: [], n: 0, last: '' }; lines.push(cur); }
    cur.txt.push(w.text); cur.n++; cur.last = w.text;
  }
  return lines.map(l => `[${f2(l.t)}] ${l.txt.join(' ')}`).join('\n');
}

function words(ctx, from, to) {
  return ((ctx.timeline && ctx.timeline.words) || []).filter(w => w.end >= from && w.start <= to).map(w => `${f2(w.start)} ${w.text}`).join(' | ');
}

function around(ctx, t0, t1) {
  const S = ctx.spec, tl = ctx.timeline;
  if (!S || !tl) return '';
  const out = s => srcToOut(tl, s);
  const inWin = t => t != null && t >= t0 && t <= t1;
  const L = [];
  for (const k of (S.zoom && S.zoom.keys) || []) { const t = out(k[0]); if (inWin(t)) L.push(`zoom à ${f2(t)} : force ${k[1]}`); }
  for (const s of S.scenes || []) {
    const t = out(s.from);
    if (!inWin(t)) continue;
    const what = (s.items || []).map(it => it.k + (it.text ? ` « ${String(it.text).replace(/\n/g, ' ')} »` : it.img ? ` ${it.img}` : '')).join(', ');
    L.push(`panneau à ${f2(t)} : ${what || s.type}`);
  }
  const sx = S.sfx || {};
  for (const e of sx.extra || []) { const t = out(e[0]); if (inWin(t)) L.push(`bruitage ${e[1]} à ${f2(t)}`); }
  for (const f of sx.files || []) { const t = out(f.at != null ? f.at : f.endAt); if (inWin(t)) L.push(`bruitage ${f.src} à ${f2(t)}`); }
  return L.join('\n');
}

function consigneOf(n) {
  let s = n.text;
  if (n.question && n.answer) s += ` (question : ${n.question} ; réponse de Tom : ${n.answer})`;
  if (n.correction) s += ` (correction demandée par Tom : ${n.correction})`;
  return s;
}

function exampleText(e) {
  const rep = ops => JSON.stringify({ etat: 'fait', ops });
  if (e.verdict === 'pas_bon' && e.correction) {
    return `Exemple corrigé — consigne « ${e.consigne} ». ${e.auteur === 'ia' ? "L'IA locale avait répondu" : 'Claude avait répondu'} ${rep(e.ops)}. Tom a dit : « ${e.raison} » (ce n'était pas précisément ce qu'il voulait ; ce n'est pas une interdiction de l'outil). La réponse qu'il a validée : ${rep(e.correction.ops)}`;
  }
  const who = e.auteur === 'claude' ? 'fait par Claude' : "fait par l'IA locale";
  const v = e.verdict === 'bon' ? ', validé par Tom' : e.verdict === 'pas_bon' ? `, Tom n'était pas content : « ${e.raison} »` : '';
  return `Exemple (${who}${v}) — consigne « ${e.consigne} » → ${rep(e.ops)}`;
}

function systemPrompt({ tools, ctx, examples, prefs, iaDir: iaDirOf }) {
  const L = [
    "Tu es l'IA de montage de Tom, dans son appli « Montage ». Tu modifies ses vidéos UNIQUEMENT avec les outils ci-dessous, en répondant par des opérations JSON. L'appli les vérifie et les applique.",
    '', `Outils (type de projet : ${ctx.kind}) :`, describeTools(tools, ctx.kind),
    '', 'Règles :',
    `- Les instants sont en secondes dans la vidéo montée que Tom regarde, entre 0 et ${f2(ctx.duration || 0)}.`,
    "- Pose chaque élément sur le mot qu'il illustre (regarde les mots prononcés et leurs instants).",
    "- N'utilise que les fichiers listés par les outils. N'invente aucun outil ni aucun paramètre.",
    '- Si une partie de la demande demande quelque chose que tes outils ne savent pas faire, fais le reste et dis ce qui manque.',
    '- Sois honnête sur ta confiance : sous 0.6, Claude prendra la note.',
    '', 'Réponds uniquement par un objet JSON :',
    '{"etat": "fait" | "partiel" | "inconnu", "ops": [{"outil": "<nom>", ...paramètres}], "reste": "ce qui reste à faire (si partiel)", "raison": "pourquoi tu ne sais pas (si inconnu)", "confiance": 0.0 à 1.0}',
    '', 'Goûts connus de Tom :', ...GOUTS.map(g => '- ' + g),
  ];
  const mem = memoire.memoireText(iaDirOf);
  if (mem) L.push('', "TA MÉMOIRE (ce que Tom t'a demandé de retenir ; respecte-la) :", mem);
  const cg = memoire.claudeGouts();
  if (cg.length) L.push('', 'Goûts de Tom retenus par Claude :', ...cg.map(g => '- ' + g));
  if (prefs.length) L.push('', "Ce qu'on a compris de ses goûts à partir de ses corrections (tendances, pas des règles absolues) :", ...prefs.map(p => '- ' + p.texte));
  if (examples.length) L.push('', 'Exemples de notes passées qui ressemblent à celle-ci :', ...examples.map(e => '- ' + exampleText(e)));
  return L.join('\n');
}

function userPrompt(n, ctx, mode) {
  const L = [];
  if (mode === 'premier' || n.start == null) {
    if (mode === 'premier') L.push('PREMIER MONTAGE : la vidéo est déjà coupée et sous-titrée. Ajoute les zooms, textes, images, bruitages qui la rendent vivante, sur toute sa durée.');
    L.push(`Demande de Tom : ${consigneOf(n)}`, '', 'Ce qui est dit (instant de début de chaque bout de phrase) :', transcript(ctx));
    const all = around(ctx, 0, ctx.duration || 1e9);
    if (all) L.push('', 'Déjà dans la vidéo :', all);
  } else {
    const t0 = n.start, t1 = n.end != null ? n.end : n.start;
    L.push(`Note de Tom ${n.end != null ? `de ${f2(t0)} à ${f2(t1)}` : `à ${f2(t0)}`} : ${consigneOf(n)}`);
    L.push(`Instant de la note : t = ${f2(t0)}${n.end != null ? `, jusqu'à a = ${f2(t1)}` : ''}. Utilise cet instant tel quel ; ne prends l'instant d'un mot que si Tom parle de ce mot précis.`);
    L.push('', 'Mots prononcés autour (instant de chaque mot) :', words(ctx, t0 - 3, t1 + 3) || '(aucun)');
    const near = around(ctx, t0 - 2, t1 + 2);
    L.push('', 'Déjà dans la vidéo à cet endroit :', near || '(rien)');
  }
  return L.join('\n');
}

const toClaude = (id, raison, partiel = false) => (partiel ? { id, raison, partiel: true } : { id, raison });

async function localPass({ notes, tools, ctx, iaDir = lib.defaultIaDir(), ollama: o, mode = 'corrections', onLog = () => {}, shouldStop = () => false }) {
  const res = { faites: [], pourClaude: [] };
  const kindTools = new Map([...tools].filter(([, t]) => t.kinds.includes(ctx.kind)));
  if (!kindTools.size) {
    for (const n of notes) res.pourClaude.push(toClaude(n.id, `Je n'ai encore aucun outil pour ce type de projet (${ctx.kind}) : Claude s'en occupe et pourra m'en apprendre.`));
    return res;
  }
  const prefs = lib.listPreferences(iaDir);
  for (const n of notes) {
    if (shouldStop()) break;
    if (n.demandeClaude) { res.pourClaude.push(toClaude(n.id, 'Tom a demandé que Claude le fasse.')); continue; }
    if (n.forceClaude) { res.pourClaude.push(toClaude(n.id, "Tom n'était pas content du résultat : Claude reprend la note.")); continue; }
    const consigne = consigneOf(n);
    let vecteur = null;
    if (o.embedModel) { const v = await ollama.embed(o.base, o.embedModel, [consigne]); vecteur = v && v[0]; }
    const examples = lib.similar(iaDir, { consigne, kind: ctx.kind, vecteur }, 6);
    const system = systemPrompt({ tools: kindTools, ctx, examples, prefs, iaDir });
    const user0 = userPrompt(n, ctx, mode);
    let user = user0, r = null, conf = 0, ok = false;
    for (let essai = 0; essai < 2 && !ok; essai++) {
      const t0 = Date.now();
      try {
        r = await ollama.chatJson(o.base, { model: o.model, system, user, timeoutMs: o.timeoutMs });
      } catch (e) {
        const why = e.message === 'ia_timeout' ? "l'IA locale a mis trop de temps" : e.message === 'ia_json_invalide' ? "l'IA locale a donné une réponse illisible" : `l'IA locale n'a pas répondu (${e.message})`;
        res.pourClaude.push(toClaude(n.id, why)); onLog(`IA locale, note ${n.id} : ${why}\n`); break;
      }
      onLog(`IA locale, note ${n.id} (${Math.round((Date.now() - t0) / 100) / 10} s) : ${JSON.stringify(r)}\n`);
      if (!r || typeof r !== 'object' || !Array.isArray(r.ops) || !['fait', 'partiel', 'inconnu'].includes(r.etat)) {
        res.pourClaude.push(toClaude(n.id, "l'IA locale a donné une réponse illisible")); break;
      }
      if (r.etat === 'inconnu') { res.pourClaude.push(toClaude(n.id, r.raison ? `l'IA locale ne sait pas : ${r.raison}` : "l'IA locale ne sait pas faire cette note")); break; }
      conf = typeof r.confiance === 'number' ? r.confiance : 0;
      if (conf < (o.seuil != null ? o.seuil : 0.6)) { res.pourClaude.push(toClaude(n.id, `l'IA locale n'est pas assez sûre d'elle (${Math.round(conf * 100)} %)`)); break; }
      if (!r.ops.length) {
        if (r.etat === 'partiel') res.pourClaude.push(toClaude(n.id, r.reste || 'à finir'));
        else res.pourClaude.push(toClaude(n.id, "l'IA locale n'a proposé aucune opération"));
        break;
      }
      const errs = [];
      for (const op of r.ops) {
        const t = op && kindTools.get(op.outil);
        if (!t) { errs.push(`outil inconnu : ${op && op.outil}`); continue; }
        errs.push(...validateOp(t, op, ctx));
      }
      if (!errs.length) { ok = true; break; }
      if (essai === 0) {
        // Une seconde chance : elle voit pourquoi sa réponse est refusée.
        user = `${user0}\n\nTa réponse précédente a été refusée : ${errs.slice(0, 5).join(' ; ')}.\nCorrige-la et renvoie le JSON complet.`;
        onLog(`IA locale, note ${n.id} : réponse refusée (${errs.slice(0, 3).join(' ; ')}), elle réessaie.\n`);
        continue;
      }
      res.pourClaude.push(toClaude(n.id, `l'IA locale s'est trompée (${errs.slice(0, 3).join(' ; ')})`));
    }
    if (!ok) continue;
    const partiel = r.etat === 'partiel';
    res.faites.push({ id: n.id, ops: r.ops, partiel, reste: partiel ? (r.reste || 'à finir') : null, confiance: conf,
      exemple: { consigne, contexte: { t: n.start, fin: n.end, mots: n.start != null ? transcript(ctx, n.start - 3, (n.end ?? n.start) + 3) : null }, vecteur } });
    if (partiel) res.pourClaude.push(toClaude(n.id, r.reste || 'à finir', true));
  }
  return res;
}

module.exports = { localPass, systemPrompt, userPrompt, transcript, GOUTS };
