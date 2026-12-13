// Un envoi complet : l'IA locale passe d'abord sur toutes les notes, Claude fait le reste, une seule version.
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const project = require('./project');
const job = require('./job');
const ollama = require('./ia/ollama');
const lib = require('./ia/library');
const sk = require('./ia/short-kind');
const recette = require('./ia/recette');
const memoire = require('./ia/memoire');
const { loadSettings } = require('./ia/settings');
const { allTools } = require('./ia/toolbox');
const { localPass } = require('./ia/localpass');
const { describeTools } = require('./ia/registry');

const ZOOM_SRC = (() => { try { return fs.readFileSync(path.join(__dirname, 'ia', 'tools', 'short', 'zoom.js'), 'utf8'); } catch { return ''; } })();

function claudeExtra({ kind, tools, iaDir, localDone, partials, passes }) {
  const L = ["L'IA LOCALE DE L'APPLI"];
  L.push("Une IA locale (petit modèle sur le PC de Tom) passe avant toi sur chaque note et te laisse ce qu'elle ne sait pas faire.");
  if (localDone.length || partials.length) {
    L.push("Elle a déjà fait ceci ; ses changements sont dans le bloc « // <<IA-LOCALE>> » à la fin de source/spec.js. Ne retire pas ce bloc et ne le modifie pas : ton rendu final doit les contenir.");
    for (const f of [...localDone, ...partials]) L.push(`- [${f.id}] ${JSON.stringify(f.ops)}`);
  }
  for (const p of partials) L.push(`- [${p.id}] elle n'en a fait qu'une partie ; il reste : ${p.reste}`);
  for (const p of passes) if (!p.partiel) L.push(`- [${p.id}] elle t'a passé la main : ${p.raison}`);
  const mem = memoire.memoireText(iaDir);
  if (mem) L.push('', "Sa mémoire (ce que Tom lui a demandé de retenir, dans " + path.join(iaDir, 'memoire') + ") : respecte-la toi aussi.", mem);
  L.push('', "APPRENTISSAGE : elle apprend de ton travail. Dans result.json, ajoute pour chaque note que tu fais un champ \"recette\" :",
    "- soit {\"ops\": [...]} : les mêmes changements écrits avec SES outils ci-dessous (instants en secondes dans la vidéo montée), comme elle aurait dû répondre ;",
    "- soit {\"manque\": \"l'outil qu'il lui aurait fallu, en une phrase\"} si ses outils ne suffisent pas.");
  const desc = describeTools(tools, kind);
  L.push(`Ses outils pour ce type de projet (${kind}) :`, desc || '(aucun pour l\'instant)');
  L.push('', `Si un outil lui manquait et qu'il est raisonnable à écrire, crée-le pour elle dans ${path.join(iaDir, 'outils')} :`,
    "- <nom>.js (CommonJS) exportant { name (minuscules et _), description (en français, pour elle), kinds: ['" + kind + "'], params: { nom: { type: 'number'|'temps'|'string'|'boolean'|'enum'|'list', min, max, values, required, doc } }, check(p, ctx) → tableau d'erreurs,",
    "  et soit patch(S, p) (shorts : modifie window.SPEC ; fonction autonome sans require ni variable extérieure ; les paramètres 'temps' arrivent déjà en temps du rush), soit async run(ctx, p) (autres projets, côté Node, ctx.projectDir) ; un outil avec final: true fait le rendu et met le chemin du mp4 dans ctx.render } ;",
    "- <nom>.test.js (node:test) qui le vérifie et qui passe. Un outil sans test qui passe reste inactif.",
    "Indique les noms créés dans result.json : \"nouveaux_outils\": [\"nom\"].");
  if (ZOOM_SRC) L.push('Exemple d\'outil existant (zoom.js) :', ZOOM_SRC.trim());
  return L.join('\n');
}

function startSend(projectDir, opts = {}) {
  const iaDir = opts.iaDir || lib.defaultIaDir();
  const onLog = opts.onLog || (() => {});
  const engineOpts = { onLog, onSpawn: c => job.setChild(projectDir, c), ...(opts.engineOpts || {}) };
  const st = { applied: null }; // ce que l'IA locale a écrit dans spec.js (et sa copie d'avant)
  job.recoverStaleLock(projectDir);
  if (job.isRunning(projectDir)) throw new Error('deja_en_cours');
  const todo = store.loadNotes(projectDir).filter(n => n.state === 'a_faire');
  if (!todo.length) throw new Error('rien_a_faire');
  job.claim(projectDir, todo.map(n => n.id));
  for (const n of todo) store.updateNote(projectDir, n.id, { state: 'en_cours', error: null, by: null, iaRaison: null, iaOps: null });
  const done = run(projectDir, todo, { ...opts, iaDir, onLog, engineOpts, st })
    .catch(e => {
      // Erreur imprévue : spec.js comme avant, et aucune note laissée « en cours ».
      if (st.applied && st.applied.backup) { try { sk.restore(projectDir, st.applied.backup); } catch {} }
      for (const n of store.loadNotes(projectDir)) {
        if (todo.some(t => t.id === n.id) && n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'echec', error: `Erreur inattendue : ${e.message}` });
      }
      return { ok: false, version: null, error: e.message };
    })
    .then(r => { clearCorrections(projectDir, todo); return r; })
    .finally(() => job.release(projectDir));
  return { done };
}

async function run(projectDir, todo, opts) {
  const { iaDir, onLog, engineOpts, st } = opts;
  const settings = { ...loadSettings(iaDir), ...(opts.settings || {}) };
  const versions = project.listVersions(projectDir);
  const mode = versions.length ? 'corrections' : 'premier';
  let local = { faites: [], pourClaude: todo.map(n => ({ id: n.id, raison: settings.actif ? "l'IA locale n'est pas disponible (Ollama éteint ou modèle absent)" : "l'IA locale est coupée" })) };
  let ctx = null, tools = new Map();

  let iaOk = false;
  if (settings.actif) {
    const st = await ollama.status(settings.base);
    iaOk = st.ok && ollama.hasModel(st.models, settings.modele);
    onLog(iaOk ? `IA locale (${settings.modele}) : je regarde les notes…\n` : "IA locale indisponible : tout part chez Claude.\n");
  }

  if (iaOk) {
    tools = allTools(iaDir).tools;
    ctx = sk.buildCtx(projectDir, engineOpts);
    if (ctx.kind === 'short-vide' && mode === 'premier') {
      const rushes = opts.rushes || project.scanProject(projectDir).rushes;
      if (rushes.length === 1) {
        try { onLog('IA locale : je prépare le projet (transcription, coupes, sous-titres)…\n'); await sk.initShort(projectDir, rushes[0], engineOpts); ctx = sk.buildCtx(projectDir, engineOpts); }
        catch (e) { onLog(`Préparation impossible : ${e.message}\n`); }
      }
    }
    if (ctx.kind !== 'short-vide') {
      const notes = store.loadNotes(projectDir).filter(n => todo.some(t => t.id === n.id));
      local = await (opts.localPass || localPass)({ notes, tools, ctx, iaDir, mode, onLog, shouldStop: () => job.isStopped(projectDir),
        ollama: { base: settings.base, model: settings.modele, embedModel: settings.embed, seuil: settings.seuil, timeoutMs: settings.delaiNoteMs } });
    } else {
      local.pourClaude = todo.map(n => ({ id: n.id, raison: 'premier montage avec plusieurs rushes : Claude assemble' }));
    }
    if (job.isStopped(projectDir)) return stopped(projectDir, todo, st);

    // Appliquer ce que l'IA locale a fait.
    if (local.faites.length) {
      try {
        const ops = tagged(local.faites);
        if (ctx.kind === 'short') st.applied = sk.applyOps(projectDir, ops, tools, ctx);
        else st.applied = await runNodeTools(ops, tools, ctx);
      } catch (e) {
        onLog(`IA locale : ses changements ne s'appliquent pas (${e.message}), Claude prend le relais.\n`);
        backToClaude(local, `ses changements ne s'appliquaient pas (${e.message.slice(0, 120)})`);
      }
    }
  }

  const fullLocal = () => local.faites.filter(f => !f.partiel);
  for (const p of local.pourClaude) store.updateNote(projectDir, p.id, { iaRaison: p.raison });
  for (const f of local.faites) store.updateNote(projectDir, f.id, { iaOps: f.ops, by: f.partiel ? 'ia+claude' : 'ia' });
  const nIa = fullLocal().length, nCl = local.pourClaude.length;
  if (iaOk) onLog(`IA locale : ${nIa} note${nIa > 1 ? 's' : ''} faite${nIa > 1 ? 's' : ''}, ${nCl} passée${nCl > 1 ? 's' : ''} à Claude.\n`);

  // Tout fait localement : rendu local.
  if (!local.pourClaude.length) {
    const r = await localRender(projectDir, local, st.applied, ctx, opts);
    if (r.stopped) return stopped(projectDir, todo, st);
    if (r.ok) return r;
    backToClaude(local, `le rendu a échoué (${r.error.slice(0, 160)})`);
    for (const p of local.pourClaude) store.updateNote(projectDir, p.id, { iaRaison: p.raison, by: null, iaOps: null });
    st.applied = null;
  }

  // Claude sur le reste.
  const specFile = ctx && ctx.kind === 'short' ? sk.specFile(projectDir) : null;
  const specAvant = specFile && fs.existsSync(specFile) ? fs.readFileSync(specFile, 'utf8') : null;
  let result = null;
  const extra = claudeExtra({ kind: ctx ? ctx.kind : '?', tools: tools.size ? tools : allTools(iaDir).tools, iaDir,
    localDone: fullLocal(), partials: local.faites.filter(f => f.partiel), passes: local.pourClaude });
  let res;
  try {
    res = await job.startJob(projectDir, {
      claudePath: opts.claudePath, prefixArgs: opts.prefixArgs, cwd: opts.cwd, env: opts.env, rushes: opts.rushes, onLog,
      noteIds: local.pourClaude.map(p => p.id), claimed: true, alsoDoneIds: fullLocal().map(f => f.id), extraPrompt: extra,
      onResult: r => { result = r; },
    }).done;
  } catch (e) {
    res = { ok: false, version: null, error: e.message };
    for (const p of local.pourClaude) store.updateNote(projectDir, p.id, { state: 'echec', error: e.message === 'claude_introuvable' ? 'Claude Code est introuvable sur ce PC.' : e.message });
  }
  if (res.stopped) return stopped(projectDir, todo, st);

  // Apprentissage : recettes de Claude.
  if (result) learnFromClaude(projectDir, result, { iaDir, tools: tools.size ? tools : allTools(iaDir).tools, ctx: ctx || sk.buildCtx(projectDir, engineOpts), specAvant, specFile });

  const ids = new Set(fullLocal().map(f => f.id));
  if (res.ok && res.version) {
    for (const f of fullLocal()) store.updateNote(projectDir, f.id, { state: 'fait', doneIn: res.version.n });
    remember(projectDir, local.faites, ctx, iaDir, res.version.n);
    return { ...res, local: { ids: [...ids] }, claude: { ids: local.pourClaude.map(p => p.id) } };
  }
  // Claude n'a rien rendu (ou a échoué) : les notes locales gardent leur rendu à elles.
  if (ids.size) {
    // Rendu de secours : seulement le travail fini de l'IA locale, sans les changements à moitié faits de Claude ni les notes partielles.
    if (ctx.kind === 'short' && st.applied && st.applied.backup) {
      const orig = st.applied.backup;
      sk.restore(projectDir, orig);
      st.applied = { ...sk.applyOps(projectDir, tagged(fullLocal()), tools, ctx), backup: orig };
    }
    const r = await localRender(projectDir, { ...local, faites: fullLocal() }, st.applied, ctx, opts);
    if (r.stopped) return stopped(projectDir, todo, st);
    if (!r.ok) for (const f of fullLocal()) store.updateNote(projectDir, f.id, { state: 'echec', error: `Le rendu de l'IA locale a échoué : ${r.error.slice(0, 300)}` });
    return { ...r, claudeError: res.error || null, local: { ids: [...ids] }, claude: { ids: local.pourClaude.map(p => p.id) } };
  }
  return { ...res, local: { ids: [] }, claude: { ids: local.pourClaude.map(p => p.id) } };
}

// Chaque opération garde l'id de sa note : un 👎 peut ainsi retirer exactement ce que l'IA avait fait.
const tagged = faites => faites.flatMap(f => f.ops.map(o => ({ ...o, _note: f.id })));

function backToClaude(local, raison) {
  for (const f of local.faites) if (!local.pourClaude.some(p => p.id === f.id)) local.pourClaude.push({ id: f.id, raison: `l'IA locale avait fait la note mais ${raison}` });
  for (const p of local.pourClaude) delete p.partiel;
  local.faites = [];
}

async function runNodeTools(ops, tools, ctx) {
  for (const op of ops) await tools.get(op.outil).run(ctx, { ...op });
  const fin = [...tools.values()].find(t => t.final && t.kinds.includes(ctx.kind));
  if (!fin) throw new Error(`aucun outil de rendu pour ${ctx.kind}`);
  await fin.run(ctx, {});
  if (!ctx.render || !fs.existsSync(ctx.render)) throw new Error("l'outil de rendu n'a pas produit de vidéo");
  return { render: ctx.render };
}

async function localRender(projectDir, local, applied, ctx, opts) {
  const faites = local.faites.filter(f => !f.partiel);
  try {
    let mp4;
    if (ctx.kind === 'short') { opts.onLog('IA locale : rendu de la vidéo…\n'); mp4 = await sk.render(projectDir, { ...opts.engineOpts, prepare: !!(applied && applied.prepare) }); }
    else mp4 = applied && applied.render;
    if (job.isStopped(projectDir)) return { ok: false, stopped: true };
    if (!mp4) throw new Error('rendu_echec : aucune vidéo');
    const version = project.registerVersion(projectDir, mp4, faites.map(f => f.id));
    project.setTrackedRender(projectDir, mp4);
    for (const f of faites) store.updateNote(projectDir, f.id, { state: 'fait', doneIn: version.n });
    remember(projectDir, faites, ctx, opts.iaDir, version.n);
    return { ok: true, version, error: null, local: { ids: faites.map(f => f.id) }, claude: { ids: [] } };
  } catch (e) {
    if (job.isStopped(projectDir)) return { ok: false, stopped: true };
    if (applied && applied.backup) sk.restore(projectDir, applied.backup);
    return { ok: false, version: null, error: e.message };
  }
}

// Chaque note faite par l'IA locale devient un exemple (sa mémoire).
function remember(projectDir, faites, ctx, iaDir, versionN) {
  for (const f of faites) {
    const id = lib.addExample(iaDir, { projet: projectDir, kind: ctx && ctx.kind, ...f.exemple, ops: f.ops, auteur: 'ia', verifie: true, version: versionN });
    store.updateNote(projectDir, f.id, { exampleId: id });
  }
}

function learnFromClaude(projectDir, result, { iaDir, tools, ctx, specAvant, specFile }) {
  const specApres = specFile && fs.existsSync(specFile) ? fs.readFileSync(specFile, 'utf8') : null;
  const notes = new Map(store.loadNotes(projectDir).map(n => [n.id, n]));
  // Plusieurs notes dans le même envoi : chaque recette seule ne refait pas tout le changement, on vérifie l'ensemble.
  let ensemble = false;
  const all = (result.notes || []).filter(r => r.state === 'fait' && r.recette && Array.isArray(r.recette.ops)).flatMap(r => r.recette.ops);
  if (all.length && ctx && ctx.kind === 'short') {
    let c2 = ctx; try { c2 = sk.buildCtx(projectDir); } catch {}
    ensemble = recette.verify({ ops: all, specAvant, specApres, tools, ctx: c2 });
  }
  for (const r of result.notes || []) {
    const note = notes.get(r.id);
    if (!note || r.state !== 'fait' || !r.recette) continue;
    let ctxNow = ctx;
    try { if (ctx && ctx.kind === 'short') ctxNow = sk.buildCtx(projectDir); } catch {}
    const exId = recette.ingest({ iaDir, projectDir, note, recette: r.recette, specAvant, specApres, tools, ctx: ctxNow, verifie: ensemble || undefined,
      consigne: note.text + (note.correction ? ` (correction demandée par Tom : ${note.correction})` : '') });
    const patch = { by: note.by === 'ia+claude' ? 'ia+claude' : 'claude' };
    if (exId && !note.exampleId) patch.exampleId = exId;
    if (exId) patch.claudeExampleId = exId;
    store.updateNote(projectDir, note.id, patch);
  }
  for (const n of notes.values()) if (result.notes && result.notes.some(r => r.id === n.id && r.state === 'fait') && !n.by) store.updateNote(projectDir, n.id, { by: 'claude' });
  if (Array.isArray(result.nouveaux_outils) && result.nouveaux_outils.length) {
    try { require('./ia/learned-tools').refreshLearnedTools(iaDir); } catch {}
  }
}

// Une note refaite après un 👎 repart à zéro : nouveau résultat, nouveau verdict à donner.
function clearCorrections(projectDir, todo) {
  for (const n of store.loadNotes(projectDir)) {
    if (todo.some(t => t.id === n.id) && n.state === 'fait') store.updateNote(projectDir, n.id, { forceClaude: false, demandeClaude: false, correction: null, verdict: null, verdictRaison: null });
  }
}

function stopped(projectDir, todo, st) {
  if (st && st.applied && st.applied.backup) { try { sk.restore(projectDir, st.applied.backup); } catch {} st.applied = null; }
  for (const n of store.loadNotes(projectDir)) if (todo.some(t => t.id === n.id) && n.state === 'en_cours') store.updateNote(projectDir, n.id, { state: 'a_faire' });
  return { ok: false, stopped: true, version: null, error: null };
}

module.exports = { startSend, claudeExtra };
