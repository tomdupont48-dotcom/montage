// Panneau des notes : saisie, liste, questions de Claude, réessayer.
function createNotesPanel({ onChange, onSeekNote }) {
  let dir = null, notes = [], pending = null, selected = null, running = false;
  const list = $('notes-list');

  function openComposer(where) {
    pending = where;
    $('composer-where').textContent = fmtWhere(where);
    $('composer').hidden = false;
    $('composer-text').value = '';
    $('composer-text').focus();
  }
  function closeComposer() { pending = null; $('composer').hidden = true; }

  async function submit() {
    const text = $('composer-text').value.trim();
    if (!text || !pending) return;
    await window.montage.addNote(dir, { ...pending, text });
    closeComposer();
    await onChange();
  }

  $('composer-ok').addEventListener('click', submit);
  $('composer-cancel').addEventListener('click', () => { closeComposer(); onChange(false); });
  $('composer-text').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    if (e.key === 'Escape') { closeComposer(); onChange(false); }
  });

  const sortKey = n => (n.start == null ? -1 : n.start);

  function render() {
    list.replaceChildren();
    if (!notes.length) {
      list.append(el('div', { class: 'empty' }, 'Aucune note. Clique sur la timeline pour viser un instant, ou glisse pour un passage.'));
      return;
    }
    for (const n of [...notes].sort((a, b) => sortKey(a) - sortKey(b) || a.createdAt.localeCompare(b.createdAt))) {
      const c = stateColor(n.state);
      const item = el('div', { class: 'note' + (selected === n.id ? ' selected' : ''), onclick: () => { selected = n.id; onSeekNote(n); render(); } },
        el('div', { class: 'note-head' },
          el('span', { class: 'dot', style: `background:${c}` }),
          el('span', {}, fmtWhere(n) + (n.version ? ` · posée sur v${n.version}` : '')),
          n.by ? el('span', { class: 'by' + (n.by === 'claude' ? '' : ' ia'), title: BY_TITLE[n.by] }, BY_LABEL[n.by]) : null,
          el('span', { class: 'badge', style: `background:${c}` }, STATE_LABEL[n.state] + (n.state === 'fait' && n.doneIn ? ` (v${n.doneIn})` : ''))),
        el('div', { class: 'note-text' }, n.text));
      if (n.iaRaison && n.by !== 'ia' && n.state !== 'a_faire') item.append(el('div', { class: 'note-why' }, /IA locale/i.test(n.iaRaison) ? n.iaRaison.charAt(0).toUpperCase() + n.iaRaison.slice(1) : "L'IA locale : " + n.iaRaison));
      if (n.state === 'fait' && !running) item.append(verdictRow(n, item));
      if (n.state === 'a_faire' && n.forceClaude && n.correction) {
        item.append(el('div', { class: 'note-why' }, `👎 « ${n.correction} » : Claude la refera au prochain envoi.`,
          ' ', el('button', { class: 'link', disabled: running, onclick: async e => { e.stopPropagation(); await window.montage.noteVerdict(dir, n.id, { verdict: 'bon' }); onChange(); } }, 'Finalement c\'est bon')));
      }

      if (n.state === 'question') {
        const ta = el('textarea', { rows: 2, placeholder: 'Ta réponse…', onclick: e => e.stopPropagation() });
        item.append(el('div', { class: 'note-q' },
          el('div', {}, el('b', {}, 'Claude demande : '), n.question),
          ta,
          el('div', { class: 'row' }, el('button', {
            class: 'primary', onclick: async e => {
              e.stopPropagation();
              if (!ta.value.trim()) return ta.focus();
              await window.montage.updateNote(dir, n.id, { answer: ta.value.trim(), state: 'a_faire' });
              onChange();
            },
          }, 'Répondre'))));
      }
      if (n.state === 'echec') {
        item.append(el('div', { class: 'note-err' }, n.error || 'Échec.'));
        item.append(el('div', { class: 'note-actions' }, el('button', {
          class: 'ghost', disabled: running, onclick: async e => { e.stopPropagation(); await window.montage.updateNote(dir, n.id, { state: 'a_faire', error: null }); onChange(); },
        }, 'Réessayer')));
      }
      if (n.state === 'a_faire' && !running) {
        item.append(el('div', { class: 'note-actions' },
          el('button', {
            class: 'link', onclick: async e => {
              e.stopPropagation();
              // window.prompt n'existe pas dans Electron : édition sur place.
              const ta = el('textarea', { rows: 3, onclick: ev => ev.stopPropagation() });
              ta.value = n.text;
              const save = async () => { if (ta.value.trim()) { await window.montage.updateNote(dir, n.id, { text: ta.value.trim() }); } onChange(); };
              ta.addEventListener('keydown', ev => {
                if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); save(); }
                if (ev.key === 'Escape') render();
              });
              item.querySelector('.note-text').replaceWith(ta);
              item.querySelector('.note-actions').replaceWith(el('div', { class: 'row' },
                el('button', { class: 'ghost', onclick: ev => { ev.stopPropagation(); render(); } }, 'Annuler'),
                el('button', { class: 'primary', onclick: ev => { ev.stopPropagation(); save(); } }, 'Enregistrer')));
              ta.focus();
            },
          }, 'Modifier'),
          el('button', {
            class: 'link', onclick: async e => {
              e.stopPropagation();
              if (confirm('Supprimer cette note ?')) { await window.montage.deleteNote(dir, n.id); onChange(); }
            },
          }, 'Supprimer')));
      }
      list.append(item);
    }
  }

  // 👍 / 👎 : un 👎 demande une phrase, et la note repart chez Claude (ce n'est jamais une interdiction).
  function verdictRow(n, item) {
    const row = el('div', { class: 'verdict' },
      el('button', { class: 'ghost verdict-good' + (n.verdict === 'bon' ? ' on' : ''), title: 'C\'est ce que je voulais',
        onclick: async e => { e.stopPropagation(); await window.montage.noteVerdict(dir, n.id, { verdict: 'bon' }); onChange(); } }, '👍 Bon'),
      el('button', { class: 'ghost verdict-bad', title: 'Ce n\'est pas précisément ce que je voulais',
        onclick: e => {
          e.stopPropagation();
          if (item.querySelector('.verdict-why')) return item.querySelector('.verdict-why').focus();
          const ta = el('textarea', { class: 'verdict-why', rows: 2, placeholder: 'Qu\'est-ce qui ne va pas ? (une phrase, Entrée pour valider)', onclick: ev => ev.stopPropagation() });
          ta.addEventListener('keydown', async ev => {
            if (ev.key === 'Escape') return render();
            if (ev.key !== 'Enter' || ev.shiftKey) return;
            ev.preventDefault();
            if (!ta.value.trim()) return;
            await window.montage.noteVerdict(dir, n.id, { verdict: 'pas_bon', raison: ta.value.trim() });
            onChange();
          });
          row.after(ta); ta.focus();
        } }, '👎 Pas bon'));
    return row;
  }

  return {
    set(d, list_, isRunning) { dir = d; notes = list_; running = isRunning; render(); },
    openComposer, closeComposer,
    select(id) { selected = id; render(); },
    get selected() { return selected; },
    get composing() { return !!pending; },
  };
}
