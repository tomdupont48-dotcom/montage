// « Nouveau montage » sur le PC et « Exporter » la version affichée.
function createNouveau({ openDir, onCreated }) {
  const api = window.montage;
  let files = [], busy = false;
  const pad = n => String(n).padStart(2, '0');
  const showFiles = () => { $('new-files').textContent = files.map(f => '🎬 ' + f.split(/[\\/]/).pop()).join('\n') || 'Aucune vidéo choisie.'; $('new-go').disabled = busy || !files.length; };

  async function start() {
    const f = await api.chooseVideos();
    if (!f || !f.length) return;
    files = f;
    const d = new Date();
    $('new-name').value = `short ${pad(d.getDate())}-${pad(d.getMonth() + 1)}`;
    $('new-ask').value = ''; $('new-err').textContent = '';
    $('new-go').textContent = 'Créer et lancer le montage';
    showFiles();
    $('new-dialog').hidden = false;
    $('new-ask').focus();
  }
  $('btn-new').addEventListener('click', start);
  $('btn-new-big').addEventListener('click', start);
  $('new-add').addEventListener('click', async () => { if (busy) return; const f = await api.chooseVideos(); if (f && f.length) { files = f; showFiles(); } });
  $('new-cancel').addEventListener('click', () => { if (!busy) $('new-dialog').hidden = true; });
  $('new-go').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    $('new-go').disabled = $('new-cancel').disabled = $('new-add').disabled = true;
    $('new-go').textContent = 'Copie des vidéos…'; $('new-err').textContent = '';
    try {
      const dir = await api.newProject($('new-name').value.trim() || 'montage', files);
      const text = $('new-ask').value.trim();
      await openDir(dir);
      await onCreated(dir, text);
      $('new-dialog').hidden = true;
    } catch (e) {
      $('new-err').textContent = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      $('new-go').textContent = 'Créer et lancer le montage';
    } finally {
      busy = false;
      $('new-cancel').disabled = $('new-add').disabled = false; $('new-go').disabled = !files.length;
    }
  });
}
