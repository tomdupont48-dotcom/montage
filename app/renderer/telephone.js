// Panneau « Téléphone » : allumer l'accès, QR code de jumelage, appareils reliés.
function createTelPanel() {
  const api = window.montage;
  const IPLABEL = { tailscale: 'Tailscale (partout)', wifi: 'Wi-Fi maison' };

  function etat(s) {
    if (!s.actif) return { cls: '', text: "Coupé : le téléphone ne peut pas se connecter." };
    if (s.erreur) return { cls: 'warn', text: "Impossible d'ouvrir l'accès : " + s.erreur };
    if (!s.adresses.length) return { cls: 'warn', text: "Ce PC n'est relié à aucun réseau." };
    if (!s.adresses.some(a => a.type === 'tailscale')) return { cls: 'warn', text: "Prêt, mais seulement à la maison (même Wi-Fi). Pour l'utiliser dehors : lance Tailscale sur ce PC et sur l'iPhone, connectés au même compte." };
    return { cls: 'ok', text: 'Prêt : chez toi et dehors (Tailscale). Garde ce PC allumé avec Montage ouvert.' };
  }

  async function render(withCode = false) {
    const s = await api.telStatus();
    $('btn-tel').classList.toggle('on', s.actif && s.enMarche);
    $('tel-actif').checked = s.actif;
    const e = etat(s);
    $('tel-etat').className = 'ia-etat ' + e.cls; $('tel-etat').textContent = e.text;
    const keep = $('tel-ip').value;
    $('tel-ip').replaceChildren(...s.adresses.map(a => el('option', { value: a.ip }, `${IPLABEL[a.type]} · ${a.ip}`)));
    if (keep && s.adresses.some(a => a.ip === keep)) $('tel-ip').value = keep;
    $('tel-qr-box').hidden = !(s.actif && s.enMarche && s.adresses.length);
    if (withCode && !$('tel-qr-box').hidden) await newCode();
    $('tel-appareils').replaceChildren(...s.appareils.map(a => el('div', { class: 'tel-app' },
      el('span', {}, `📱 ${a.nom} · relié le ${new Date(a.createdAt).toLocaleDateString('fr-FR')}${a.lastSeen ? ' · vu le ' + new Date(a.lastSeen).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}`),
      el('button', { class: 'link', onclick: async () => { if (!confirm(`Couper l'accès de « ${a.nom} » ? Il faudra rescanner un QR code.`)) return; await api.telRevoke(a.id); render(); } }, 'Couper l\'accès'))));
    if (!s.appareils.length) $('tel-appareils').append(el('div', { class: 'hint' }, 'Aucun pour l\'instant.'));
  }

  async function newCode() {
    const r = await api.telNewCode($('tel-ip').value || null);
    if (r.erreur) { $('tel-etat').className = 'ia-etat warn'; $('tel-etat').textContent = r.erreur; return; }
    $('tel-qr').src = r.qr; $('tel-url').textContent = r.url; $('tel-exp').textContent = r.expireDans;
  }

  $('btn-tel').addEventListener('click', async () => {
    const p = $('tel-panel'); p.hidden = !p.hidden;
    if (!p.hidden) { $('ia-panel').hidden = true; await render(true); }
  });
  $('btn-ia').addEventListener('click', () => { $('tel-panel').hidden = true; });
  $('tel-close').addEventListener('click', () => { $('tel-panel').hidden = true; });
  $('tel-actif').addEventListener('change', async e => { await api.telSet(e.target.checked); await render(e.target.checked); });
  $('tel-new').addEventListener('click', newCode);
  $('tel-ip').addEventListener('change', newCode);
  api.telStatus().then(s => $('btn-tel').classList.toggle('on', s.actif && s.enMarche)).catch(() => {});
  return { render };
}
