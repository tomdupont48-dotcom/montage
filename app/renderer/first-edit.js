// Écrans sans montage suivi : choisir la vidéo à suivre, ou demander le premier montage.
function showChooser(project, onChosen) {
  const box = $('chooser');
  box.replaceChildren(
    el('h2', {}, 'Quelle vidéo veux-tu corriger ?'),
    el('p', { class: 'hint' }, 'Ce dossier contient plusieurs vidéos montées. Choisis celle que l\'appli doit suivre.'),
    ...project.scan.renders.map(r => el('button', { class: 'ghost render-choice', onclick: () => onChosen(r) }, r.slice(project.dir.length + 1))),
  );
  box.hidden = false;
}

// Garde le choix des rushes et le texte tapé quand l'écran est redessiné.
const firstEditState = { dir: null, chosen: null, text: '' };

function showFirstEdit(project, { running, onSend }) {
  running = running || !project.claudeFound;
  const box = $('first-edit');
  if (firstEditState.dir !== project.dir) Object.assign(firstEditState, { dir: project.dir, chosen: new Set(project.scan.rushes), text: '' });
  const chosen = firstEditState.chosen;
  const grid = el('div', { class: 'rush-grid' });
  for (const r of project.scan.rushes) {
    const img = el('img', { alt: '' });
    const dur = el('div', { class: 'dur' }, '…');
    const card = el('div', {
      class: 'rush' + (chosen.has(r) ? '' : ' off'), title: r, onclick: () => {
        if (chosen.has(r)) chosen.delete(r); else chosen.add(r);
        card.classList.toggle('off', !chosen.has(r));
        update();
      },
    }, img, el('div', { class: 'name' }, r.slice(project.dir.length + 1)), dur);
    grid.append(card);
    window.montage.rushThumb(project.dir, r)
      .then(t => { img.src = t.url; dur.textContent = fmtTime(t.duration); })
      .catch(() => { dur.textContent = 'illisible'; });
  }
  const pendingRequest = project.notes.find(n => n.start == null && ['a_faire', 'en_cours', 'question', 'echec'].includes(n.state));
  const ta = el('textarea', { rows: 5, placeholder: 'Ex. : fais-moi un short sur l\'histoire du Louvre, face caméra sobre, 30 secondes.' });
  const send = el('button', { class: 'primary big' }, 'Envoyer à Claude');
  function update() { send.disabled = running || !chosen.size || (!ta.value.trim() && !pendingRequest); }
  ta.value = firstEditState.text;
  ta.addEventListener('input', () => { firstEditState.text = ta.value; update(); });
  send.addEventListener('click', () => { const text = ta.value.trim(); firstEditState.text = ''; onSend({ text, rushes: [...chosen] }); });

  box.replaceChildren(...[
    el('h2', {}, 'Demander un montage'),
    project.scan.rushes.length
      ? el('p', { class: 'hint' }, 'Aucune vidéo montée ici pour l\'instant. Choisis les rushes à utiliser (clique pour en retirer) et dis à Claude ce que tu veux.')
      : el('p', { class: 'hint' }, 'Aucun rush trouvé dans ce dossier (.MOV, .MP4).'),
    grid,
    pendingRequest
      ? el('p', {}, 'Ta demande est déjà dans les notes à droite. Ajoute ici une précision si tu veux, ou renvoie.')
      : null,
    ta,
    el('div', { class: 'row' }, send),
  ].filter(Boolean));
  update();
  box.hidden = false;
}
