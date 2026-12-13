// Panneau « IA locale » : interrupteur, état d'Ollama, téléchargement du modèle, ses outils, ses préférences.
function createIaPanel({ onChange = () => {} } = {}) {
  const api = window.montage;
  let status = null;
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  const ETAT = {
    prete: s => ({ cls: 'ok', text: `Prête (${s.reglages.modele}). Elle passe en premier sur chaque note et laisse le reste à Claude.` }),
    coupee: () => ({ cls: '', text: 'Coupée : tout part chez Claude, comme avant.' }),
    pas_installee: () => ({ cls: 'warn', text: "Ollama n'est pas installé sur ce PC : tout part chez Claude pour l'instant. Demande à Claude de l'installer (gratuit, ≈1 Go)." }),
    eteinte: () => ({ cls: 'warn', text: "Ollama est installé mais éteint : lance « Ollama » depuis le menu Démarrer. En attendant, tout part chez Claude." }),
    modele_manquant: s => ({ cls: 'warn', text: `Ollama est prêt, mais son modèle (${s.reglages.modele}) n'est pas encore téléchargé.` }),
  };

  function counterText(s) {
    const st = s.stats;
    if (!st.faites) return s.etat === 'prete' ? 'IA locale : prête' : s.etat === 'coupee' ? 'IA locale : coupée' : 'IA locale : pas prête';
    return `IA locale : ${plural(st.faites, 'note faite', 'notes faites')}, ${st.bons} 👍 — ${st.autonomie} % sans Claude ce mois-ci`;
  }

  async function refresh() {
    try { status = await api.iaStatus(); } catch { return; }
    $('ia-counter').textContent = counterText(status);
    $('btn-ia').title = 'IA locale : ' + ETAT[status.etat](status).text;
    $('btn-ia').classList.toggle('on', status.etat === 'prete');
    if (!$('ia-panel').hidden) renderPanel();
  }

  async function renderPanel() {
    const s = status;
    $('ia-actif').checked = s.reglages.actif;
    const e = ETAT[s.etat](s);
    $('ia-etat').className = 'ia-etat ' + e.cls;
    $('ia-etat').textContent = e.text;
    $('ia-pull').hidden = s.etat !== 'modele_manquant';
    const st = s.stats;
    $('ia-stats').textContent = st.faites
      ? `${plural(st.faites, 'note faite', 'notes faites')} seule, ${st.bons} 👍, ${st.pasBons} 👎. Ce mois-ci, ${st.autonomie} % du travail s'est fait sans Claude.`
      : "Elle n'a encore rien fait : elle apprend à chaque note que Claude reprend.";

    const t = await api.iaTools();
    $('ia-tools').replaceChildren(
      ...t.actifs.map(x => el('div', { class: 'ia-tool' }, el('b', {}, x.name), x.appris ? ' · appris de Claude' : '', el('span', { class: 'hint' }, x.description))),
      ...t.inactifs.map(x => el('div', { class: 'ia-tool off' }, el('b', {}, x.name), ' · inactif', el('span', { class: 'hint' }, x.raison))));
    if (!t.actifs.length && !t.inactifs.length) $('ia-tools').append(el('div', { class: 'hint' }, 'Aucun outil.'));

    await renderMemoire();

    const prefs = await api.iaPreferences();
    $('ia-prefs').replaceChildren(...prefs.map(p => el('div', { class: 'ia-pref' }, el('span', {}, p.texte),
      el('button', { class: 'link', onclick: async () => { await api.iaDeletePreference(p.id); renderPanel(); } }, 'Effacer'))));
    if (!prefs.length) $('ia-prefs').append(el('div', { class: 'hint' }, "Rien pour l'instant. Elle en déduit quand tu corriges plusieurs fois la même chose dans le même sens."));
  }

  async function renderMemoire() {
    const mem = await api.iaMemoireList();
    const TYPE = { gout: 'goût', consigne: 'consigne', projet: 'projet', reference: 'référence' };
    $('ia-memoire').replaceChildren(...mem.map(m => {
      const row = el('div', { class: 'ia-mem' });
      const show = () => row.replaceChildren(el('span', {}, m.description), el('span', { class: 'hint' }, TYPE[m.type] + (m.comment ? ' · ' + m.comment : '')),
        el('button', { class: 'link', onclick: edit }, 'Modifier'),
        el('button', { class: 'link', onclick: async () => { if (!confirm(`Lui faire oublier « ${m.description} » ?`)) return; await api.iaMemoireDelete(m.name); renderMemoire(); } }, 'Effacer'));
      function edit() {
        const d = el('input', { value: m.description }), c = el('input', { value: m.comment, placeholder: "Comment l'appliquer (facultatif)" });
        row.replaceChildren(d, c,
          el('button', { class: 'link', onclick: async () => { if (!d.value.trim()) return; await api.iaMemoireSave({ name: m.name, description: d.value, type: m.type, pourquoi: m.pourquoi, comment: c.value }); renderMemoire(); } }, 'Enregistrer'),
          el('button', { class: 'link', onclick: show }, 'Annuler'));
        d.focus();
      }
      show();
      return row;
    }));
    if (!mem.length) $('ia-memoire').append(el('div', { class: 'hint' }, "Rien pour l'instant. Dans l'onglet « Parler à l'IA », dis-lui « retiens que… »."));
  }

  $('btn-ia').addEventListener('click', async () => {
    const p = $('ia-panel');
    p.hidden = !p.hidden;
    if (!p.hidden) { await refresh(); renderPanel(); }
  });
  $('ia-close').addEventListener('click', () => { $('ia-panel').hidden = true; });
  $('ia-actif').addEventListener('change', async e => {
    await api.iaSettingsSet({ actif: e.target.checked });
    await refresh(); renderPanel(); onChange();
  });
  $('ia-pull-btn').addEventListener('click', async () => {
    const btn = $('ia-pull-btn'), prog = document.querySelector('#ia-pull .progress');
    btn.disabled = true; prog.hidden = false; $('ia-pull-text').textContent = 'Téléchargement…';
    const r = await api.iaPullModel();
    btn.disabled = false;
    $('ia-pull-text').textContent = r.ok ? 'Modèle installé.' : 'Échec du téléchargement : ' + r.error;
    await refresh(); onChange();
  });
  api.onIaPullProgress(p => {
    document.querySelector('#ia-pull .bar').style.width = (p.pct || 0) + '%';
    $('ia-pull-text').textContent = `${p.modele} (${p.etape}/${p.etapes}) : ${p.status}${p.pct != null ? ` — ${p.pct} %` : ''}`;
  });

  return { refresh, get ready() { return !!status && status.etat === 'prete'; } };
}
