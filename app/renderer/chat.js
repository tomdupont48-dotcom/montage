// Onglet « Parler à l'IA » : conversation avec l'IA locale sur la vidéo ouverte.
function createChat({ getProject, getVersion, getTime, getDuration, onNotes, onMemoire }) {
  const api = window.montage;
  let busy = false;
  const list = $('chat-list');
  const fmt = t => t == null ? '' : fmtTime(t);

  function meta(r) {
    const lines = [];
    for (const m of r.memoire || []) lines.push(m.action === 'effacer' ? `🗑 Oublié : ${m.name}` : `🧠 Retenu : ${m.description || m.name}`);
    for (const n of r.notes || []) lines.push(`📌 Note posée${n.start != null ? ' à ' + fmt(n.start) : ' (générale)'} : ${n.text}`);
    for (const n of r.refusees || []) lines.push(`⚠ Pas posée (${n.raison}) : ${n.texte}`);
    return lines;
  }

  function bubble(role, text, extra = []) {
    const b = el('div', { class: 'msg ' + role }, text, ...extra);
    list.append(b); list.scrollTop = list.scrollHeight;
    return b;
  }

  function claudeButton(texte) {
    const btn = el('button', { class: 'ghost' }, 'Envoyer à Claude');
    btn.addEventListener('click', async () => {
      const p = getProject(); if (!p) return;
      btn.disabled = true;
      await api.iaChatClaude(p.dir, { texte, version: getVersion() });
      const st = await onNotes();
      btn.textContent = st === 'attente' ? 'Partira après le travail en cours' : 'Envoyé à Claude';
    });
    return el('div', { class: 'row' }, btn);
  }

  async function load() {
    list.replaceChildren();
    const p = getProject(); if (!p) return;
    const h = await api.iaChatHistory(p.dir);
    if (!h.length) bubble('ia', "Salut ! Dis-moi ce que tu veux changer sur la vidéo, ou ce que je dois retenir pour toutes tes vidéos (« retiens que… »).");
    let lastTom = '';
    for (const x of h.slice(-60)) {
      if (x.role === 'tom') { lastTom = x.text; bubble('tom', x.text); continue; }
      const lines = (x.memoire || []).map(m => m.action === 'effacer' ? `🗑 Oublié : ${m.name}` : `🧠 Retenu : ${m.description || m.name}`);
      if (x.notes && x.notes.length) lines.push(`📌 ${x.notes.length} note${x.notes.length > 1 ? 's' : ''} posée${x.notes.length > 1 ? 's' : ''}`);
      bubble('ia', x.text, [...lines.map(l => el('span', { class: 'meta' }, l)), ...(x.claude ? [claudeButton(lastTom)] : [])]);
    }
  }

  async function send() {
    const p = getProject();
    const text = $('chat-text').value.trim();
    if (!p || !text || busy) return;
    busy = true; $('chat-send').disabled = true;
    $('chat-text').value = '';
    bubble('tom', text);
    const wait = bubble('ia', '…');
    let r;
    try { r = await api.iaChat(p.dir, { message: text, tVideo: getTime(), version: getVersion(), duration: getDuration() }); }
    catch (e) { r = { erreur: 'Problème : ' + e.message.replace(/^.*Error: /, '') }; }
    wait.remove();
    busy = false; $('chat-send').disabled = false;
    const now = getProject();
    if (!now || now.dir !== p.dir) return;   // Tom a changé de projet entre-temps : la réponse reste dans l'historique de l'autre
    if (r.erreur) { bubble('err', r.erreur); return; }
    const b = bubble('ia', r.reponse, [...meta(r).map(l => el('span', { class: 'meta' }, l)), ...(r.claude ? [claudeButton(text)] : [])]);
    if (r.memoire && r.memoire.length) onMemoire();
    if (r.notes && r.notes.length && (await onNotes()) === 'attente') b.append(el('span', { class: 'meta' }, '⏳ Un travail est en cours : elle partira toute seule à la fin du travail en cours.'));
  }

  function where() {
    const t = getTime();
    $('chat-where').textContent = getProject() && t != null ? `Tu regardes ${fmt(t)}` : '';
  }

  $('chat-send').addEventListener('click', send);
  $('chat-text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  return { load, where };
}
