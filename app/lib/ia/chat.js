// Conversation avec l'IA locale, dans l'appli. Elle répond en JSON ; l'appli applique
// (souvenirs, notes) après vérification. Elle ne touche à rien elle-même.
const fs = require('node:fs');
const path = require('node:path');
const ollama = require('./ollama');
const memoire = require('./memoire');
const store = require('../store');
const { transcript } = require('./localpass');

const HIST_MAX = 20;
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
    ' "memoire": [{"action": "ajouter"|"modifier"|"effacer", "name": "nom-court (pour modifier/effacer : le nom existant)", "description": "le fait en une phrase", "type": "gout"|"consigne"|"projet"|"reference", "pourquoi": "la raison donnée par Tom", "comment": "comment l\'appliquer en montage"}],',
    ' "notes": [{"start": secondes ou null (note générale), "end": secondes ou null, "texte": "la consigne de montage, claire"}],',
    ' "claude": true seulement si tu ne sais pas faire et proposes de passer à Claude}',
    '',
    'Règles :',
    "- « retiens », « souviens-toi », « à partir de maintenant », « toujours », « jamais » → un souvenir. Si un souvenir proche existe déjà, MODIFIE-le (même name) au lieu d'en ajouter un.",
    "- Une demande de changement sur la vidéo → une note par changement. L'instant regardé par Tom est donné ; utilise-le pour « ici ».",
    '- Une simple question → seulement "reponse".',
    "- N'invente pas : si tu n'as pas compris, demande dans \"reponse\".",
  ];
  const mem = memoire.memoireText(iaDir);
  L.push('', mem ? "TA MÉMOIRE (respecte-la ; les noms entre crochets servent pour modifier/effacer) :\n" + mem : 'TA MÉMOIRE : vide pour le moment.');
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

async function chat({ projectDir, iaDir, message, tVideo = null, version = null, duration = null, settings }) {
  const msg = String(message || '').trim();
  if (!msg) return { erreur: 'Message vide.' };
  if (!settings || settings.actif === false) return { erreur: "L'IA locale est coupée (panneau « IA locale »)." };
  let rep;
  try {
    rep = await ollama.chatJson(settings.base, { model: settings.modele, system: systemPrompt(iaDir), user: userPrompt({ projectDir, message: msg, tVideo, duration }), timeoutMs: 120000, temperature: 0.3 });
  } catch (e) {
    const code = String(e.message).split(' ')[0];
    return { erreur: ERREURS[code] || "L'IA locale a eu un problème : " + e.message };
  }
  if (!rep || typeof rep !== 'object' || Array.isArray(rep)) return { erreur: ERREURS.ia_json_invalide };

  const out = { reponse: typeof rep.reponse === 'string' && rep.reponse.trim() ? rep.reponse.trim() : "D'accord.", memoire: [], notes: [], refusees: [], claude: rep.claude === true };
  for (const m of Array.isArray(rep.memoire) ? rep.memoire : []) {
    if (!m || typeof m !== 'object') continue;
    try {
      if (m.action === 'effacer') { if (memoire.deleteMemoire(iaDir, m.name)) out.memoire.push({ action: 'effacer', name: m.name }); continue; }
      if (m.action !== 'ajouter' && m.action !== 'modifier') continue;
      const name = memoire.saveMemoire(iaDir, { name: m.action === 'modifier' ? m.name : (m.name || null), description: m.description, type: m.type, pourquoi: m.pourquoi, comment: m.comment });
      out.memoire.push({ action: m.action, name, description: String(m.description).trim() });
    } catch {}
  }
  const dur = Number(duration) > 0 ? Number(duration) : Infinity;
  for (const n of Array.isArray(rep.notes) ? rep.notes : []) {
    if (!n || typeof n !== 'object' || typeof n.texte !== 'string' || !n.texte.trim()) continue;
    const start = n.start == null ? null : Number(n.start);
    const end = n.end == null ? null : Number(n.end);
    const bad = (start != null && !(start >= 0 && start <= dur)) || (end != null && (start == null || !(end > start && end <= dur)));
    if (bad) { out.refusees.push({ texte: n.texte, raison: 'instant hors de la vidéo' }); continue; }
    out.notes.push(store.addNote(projectDir, { version, start, end, text: n.texte.trim() }));
  }
  pushHistory(projectDir, [{ role: 'tom', text: msg, at: new Date().toISOString(), t: tVideo },
    { role: 'ia', text: out.reponse, at: new Date().toISOString(), memoire: out.memoire, notes: out.notes.map(n => n.id), claude: out.claude }]);
  return out;
}

// Tom choisit de passer sa demande à Claude : une note générale, réservée à Claude.
function versClaude(projectDir, { texte, version = null, start = null }) {
  const n = store.addNote(projectDir, { version, start, end: null, text: String(texte).trim() });
  return store.updateNote(projectDir, n.id, { demandeClaude: true });
}

module.exports = { chat, loadHistory, versClaude, systemPrompt, userPrompt };
