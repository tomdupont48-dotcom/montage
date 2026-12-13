// Conversation avec l'IA locale, dans l'appli. Elle répond en JSON ; l'appli applique
// (souvenirs, notes) après vérification. Elle ne touche à rien elle-même.
const fs = require('node:fs');
const path = require('node:path');
const ollama = require('./ollama');
const memoire = require('./memoire');
const store = require('../store');
const { transcript } = require('./localpass');

const HIST_MAX = 20;
const MEM_INTENT = /\b(retiens|retenir|souviens|souvenir|rappelle-toi|n'oublie pas|oublie|à partir de maintenant|dorénavant|désormais|toujours|jamais|je préfère)\b/i;
const MEM_QUESTION = /(qu'est-ce que|qu.as-tu|tu as|t'as|ce que tu).{0,20}(retenu|en mémoire|te souviens)|ta mémoire/i;
const ANNONCE = /\b(je (le |la |les )?fais|je vais|c'est fait|je zoome|j'ajoute|je mets|je change|je modifie|je coupe|je pose|j'ajuste|je rends)/i;
const f2 = x => Number(x).toFixed(2).replace('.', ',');
const histFile = d => path.join(store.montageDir(d), 'chat.json');

function loadHistory(projectDir) {
  try { const h = JSON.parse(fs.readFileSync(histFile(projectDir), 'utf8')); return Array.isArray(h) ? h : []; } catch { return []; }
}
function pushHistory(projectDir, items) {
  const h = loadHistory(projectDir).concat(items).slice(-200);
  fs.mkdirSync(store.montageDir(projectDir), { recursive: true });
  fs.writeFileSync(histFile(projectDir), JSON.stringify(h, null, 2));
}

function systemPrompt(iaDir) {
  const L = [
    "Tu es l'IA locale de l'appli Montage de Tom (il fait des vidéos TikTok et YouTube). Tom te parle en français ; réponds en français, court et simple, tutoie-le.",
    'Tu peux : retenir ce que Tom te demande de retenir (ta mémoire), poser des notes de montage sur la vidéo ouverte (elles seront faites tout de suite), ou proposer de passer la main à Claude quand ça te dépasse.',
    '',
    'Réponds UNIQUEMENT avec ce JSON :',
    '{"reponse": "ce que tu dis à Tom",',
    ' "notes": [{"start": secondes ou null (note générale), "end": secondes ou null, "texte": "la consigne de montage, claire"}],',
    ' "claude": true seulement si tu ne sais pas faire et proposes de passer à Claude}',
    '',
    'Règles :',
    "- Toute demande de changement sur la vidéo ouverte → une NOTE par changement, même si c'est difficile (carte animée, image à trouver…) : l'appli décide ensuite qui la fait, toi ou Claude. Pour « ici », start = l'instant regardé.",
    "- Tu ne fais rien toi-même dans cette conversation : dis « je pose la note », jamais « c'est fait ».",
    '- Une simple question → seulement "reponse". Pour parler de ta mémoire, cite seulement TA MÉMOIRE ci-dessous, rien d\'autre.',
    '- "claude": true seulement pour une demande qui n\'est pas un changement de la vidéo et que tu ne sais pas traiter.',
    "- N'invente pas : si tu n'as pas compris, demande dans \"reponse\".",
    '',
    'Exemples :',
    'Tom (regarde t = 12,40) : mets un bruitage whoosh ici',
    '{"reponse": "Je pose la note : un whoosh à 12,4 s.", "notes": [{"start": 12.4, "end": null, "texte": "bruitage whoosh"}], "claude": false}',
    'Tom : fais une carte animée du trajet',
    '{"reponse": "Je pose la note ; si je ne sais pas la faire, Claude la fera.", "notes": [{"start": null, "end": null, "texte": "carte animée du trajet"}], "claude": false}',
  ];
  const mem = memoire.memoireText(iaDir);
  L.push('', mem ? "TA MÉMOIRE (ce que Tom t'a demandé de retenir) :\n" + mem : 'TA MÉMOIRE : vide pour le moment.');
  const cg = memoire.claudeGouts();
  if (cg.length) L.push('', 'Goûts de Tom retenus par Claude :', ...cg.map(g => '- ' + g));
  return L.join('\n');
}

function userPrompt({ projectDir, message, tVideo, duration }) {
  const L = [];
  let tl = null;
  try { tl = JSON.parse(fs.readFileSync(path.join(projectDir, 'assets', 'timeline.json'), 'utf8')); } catch {}
  L.push(`Vidéo ouverte : ${path.basename(projectDir)}${duration ? `, ${f2(duration)} s` : ''}.`);
  if (tVideo != null) L.push(`Tom regarde l'instant t = ${f2(tVideo)} s.`);
  if (tl) L.push('Ce qui est dit (instant de début de chaque bout de phrase) :', transcript({ timeline: tl }).slice(0, 6000));
  const h = loadHistory(projectDir).slice(-HIST_MAX);
  if (h.length) L.push('', 'Conversation récente :', ...h.map(x => `${x.role === 'tom' ? 'Tom' : 'Toi'} : ${x.text}`));
  L.push('', 'Tom : ' + message);
  return L.join('\n');
}

const ERREURS = {
  ia_injoignable: "Je n'arrive pas à joindre Ollama : lance « Ollama » depuis le menu Démarrer.",
  ia_timeout: "J'ai mis trop de temps à répondre. Réessaie avec une demande plus courte.",
  ia_json_invalide: "Je n'ai pas compris ma propre réponse. Reformule ta demande, s'il te plaît.",
};

function memoirePrompt(iaDir) {
  const l = memoire.listMemoire(iaDir);
  return [
    "Tu gères la mémoire de l'IA de montage de Tom. Tom vient de dire une phrase. Décide UNE seule action sur la mémoire.",
    'Réponds UNIQUEMENT avec ce JSON :',
    '{"action": "ajouter"|"modifier"|"effacer"|"rien", "name": "pour modifier/effacer : le name EXACT d\'un souvenir existant ; pour ajouter : un nom court", "description": "le fait, en une phrase courte, à la façon de Tom", "type": "gout"|"consigne"|"projet"|"reference", "pourquoi": "la raison s\'il la donne, sinon vide", "comment": "comment l\'appliquer en montage, concret"}',
    "- \"modifier\" seulement si la phrase change un souvenir qui parle DU MÊME SUJET (ex. le même son, la même couleur). Sujet différent → \"ajouter\".",
    '- "effacer" seulement si Tom demande d\'oublier.',
    '- "rien" si la phrase ne demande pas de retenir quelque chose pour la suite.',
    '',
    l.length ? 'SOUVENIRS EXISTANTS :\n' + l.map(x => `- name "${x.name}" : ${x.description}${x.comment ? ' (' + x.comment + ')' : ''}`).join('\n') : 'SOUVENIRS EXISTANTS : aucun.',
    '',
    'Exemples :',
    'Tom : retiens que les sous-titres doivent être en blanc cassé',
    '{"action": "ajouter", "name": "sous-titres-blanc-casse", "description": "Sous-titres en blanc cassé", "type": "gout", "pourquoi": "", "comment": "couleur des sous-titres : blanc cassé"}',
    'Tom : (souvenir existant name "sous-titres-blanc-casse") en fait les sous-titres plutôt crème',
    '{"action": "modifier", "name": "sous-titres-blanc-casse", "description": "Sous-titres couleur crème", "type": "gout", "pourquoi": "", "comment": "couleur des sous-titres : crème"}',
  ].join('\n');
}

async function memoireStep({ iaDir, msg, settings }) {
  const m = await ollama.chatJson(settings.base, { model: settings.modele, system: memoirePrompt(iaDir), user: 'Tom : ' + msg, timeoutMs: 120000, temperature: 0.1 });
  if (!m || typeof m !== 'object' || !['ajouter', 'modifier', 'effacer'].includes(m.action)) return null;
  const existing = memoire.listMemoire(iaDir);
  const prev = existing.find(x => x.name === m.name);
  if (m.action === 'effacer') return prev && memoire.deleteMemoire(iaDir, m.name) ? { action: 'effacer', name: m.name, description: prev.description } : null;
  if (!String(m.description || '').trim()) return null;
  const action = m.action === 'modifier' && prev ? 'modifier' : 'ajouter';
  if (prev && action === 'modifier' && prev.description === String(m.description).trim() && (!m.comment || prev.comment === String(m.comment).trim())) return null;
  let name = action === 'modifier' ? prev.name : (m.name || null);
  if (action === 'ajouter' && name && existing.some(x => x.name === memoire.slug(name))) name = memoire.slug(name) + '-' + (existing.length + 1);
  name = memoire.saveMemoire(iaDir, { name, description: m.description, type: m.type, pourquoi: m.pourquoi, comment: m.comment });
  return { action, name, description: String(m.description).trim() };
}

async function chat({ projectDir, iaDir, message, tVideo = null, version = null, duration = null, settings }) {
  const msg = String(message || '').trim();
  if (!msg) return { erreur: 'Message vide.' };
  if (!settings || settings.actif === false) return { erreur: "L'IA locale est coupée (panneau « IA locale »)." };
  const fail = e => { const code = String(e.message).split(' ')[0]; return { erreur: ERREURS[code] || "L'IA locale a eu un problème : " + e.message }; };
  const done = out => {
    pushHistory(projectDir, [{ role: 'tom', text: msg, at: new Date().toISOString(), t: tVideo },
      { role: 'ia', text: out.reponse, at: new Date().toISOString(), memoire: out.memoire, notes: out.notes.map(n => n.id), claude: out.claude }]);
    return out;
  };
  if (MEM_QUESTION.test(msg)) {
    const l = memoire.listMemoire(iaDir);
    return done({ reponse: l.length ? "Voilà ce que j'ai retenu :\n" + l.map(x => '• ' + x.description).join('\n') : "Je n'ai encore rien retenu. Dis-moi « retiens que… ».", memoire: [], notes: [], refusees: [], claude: false });
  }
  if (MEM_INTENT.test(msg)) {
    let op;
    try { op = await memoireStep({ iaDir, msg, settings }); } catch (e) { return fail(e); }
    if (op) {
      const reponse = op.action === 'effacer' ? `C'est oublié : ${op.description}.`
        : op.action === 'modifier' ? `C'est mis à jour : ${op.description}. Je m'en servirai pour tes prochaines demandes.`
        : `C'est noté : ${op.description}. Je m'en servirai pour tes prochaines demandes.`;
      return done({ reponse, memoire: [op], notes: [], refusees: [], claude: false });
    }
  }
  let rep;
  try {
    rep = await ollama.chatJson(settings.base, { model: settings.modele, system: systemPrompt(iaDir), user: userPrompt({ projectDir, message: msg, tVideo, duration }), timeoutMs: 120000, temperature: 0.3 });
  } catch (e) { return fail(e); }
  if (!rep || typeof rep !== 'object' || Array.isArray(rep)) return { erreur: ERREURS.ia_json_invalide };

  const out = { reponse: typeof rep.reponse === 'string' && rep.reponse.trim() ? rep.reponse.trim() : "D'accord.", memoire: [], notes: [], refusees: [], claude: rep.claude === true };
  const dur = Number(duration) > 0 ? Number(duration) : Infinity;
  for (const n of Array.isArray(rep.notes) ? rep.notes : []) {
    if (!n || typeof n !== 'object' || typeof n.texte !== 'string' || !n.texte.trim()) continue;
    const start = n.start == null ? null : Number(n.start);
    const end = n.end == null ? null : Number(n.end);
    const bad = (start != null && !(start >= 0 && start <= dur)) || (end != null && (start == null || !(end > start && end <= dur)));
    if (bad) { out.refusees.push({ texte: n.texte, raison: 'instant hors de la vidéo' }); continue; }
    out.notes.push(store.addNote(projectDir, { version, start, end, text: n.texte.trim() }));
  }
  // Elle annonce un changement sans rien poser : on pose la demande de Tom telle quelle (elle ne doit pas mentir).
  if (!out.notes.length && !out.memoire.length && !out.claude && !out.refusees.length && ANNONCE.test(out.reponse)) {
    const start = /\bici\b/i.test(msg) && tVideo != null ? Number(tVideo) : null;
    out.notes.push(store.addNote(projectDir, { version, start, end: null, text: msg }));
    out.reponse = out.reponse.replace(/[.!]?\s*$/, '.') + ' Je pose ta demande en note : elle va être faite, par moi ou par Claude.';
  }
  return done(out);
}

// Tom choisit de passer sa demande à Claude : une note générale, réservée à Claude.
function versClaude(projectDir, { texte, version = null, start = null }) {
  const n = store.addNote(projectDir, { version, start, end: null, text: String(texte).trim() });
  return store.updateNote(projectDir, n.id, { demandeClaude: true });
}

module.exports = { chat, loadHistory, versClaude, systemPrompt, userPrompt, memoirePrompt };
