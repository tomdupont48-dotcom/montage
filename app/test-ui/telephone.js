// Le téléphone de bout en bout : fenêtre 390×844 (taille iPhone), jumelage par le lien du QR code,
// note posée → Envoyer → nouvelle version, 👎 avec phrase, message à l'IA. Faux Ollama, faux Claude, faux moteur.
const { _electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert');
const { startFake } = require('../test/fake-ollama');

const APP = path.join(__dirname, '..');
const shots = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'tel-shots-'));
const PORT = 47000 + Math.floor(Math.random() * 900);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tel-ui-'));
  const proj = path.join(tmp, 'projet louvre');
  for (const d of ['source', 'assets/images', 'output']) fs.mkdirSync(path.join(proj, d), { recursive: true });
  fs.copyFileSync(path.join(APP, 'test/data/spec-louvre.txt'), path.join(proj, 'source/spec.js'));
  fs.copyFileSync(path.join(APP, 'test/data/timeline-louvre.json'), path.join(proj, 'assets/timeline.json'));
  const mp4 = path.join(tmp, 'clip.mp4');
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:d=14:r=30', '-f', 'lavfi', '-i', 'sine=f=220:d=14', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac_mf', mp4]);
  if (r.status !== 0) throw new Error('ffmpeg');
  fs.copyFileSync(mp4, path.join(proj, 'output', 'short.mp4'));

  const fake = await startFake({ reply: req => /Tu gères la mémoire/.test(req.messages[0].content) ? { action: 'ajouter', name: 'pop', description: 'Le pop discret', type: 'gout' }
    : /appli Montage de Tom/.test(req.messages[0].content) ? { reponse: 'Je pose la note.', notes: [{ start: 2, texte: 'LOCAL zoom du téléphone' }] }
    : /LOCAL/.test(req.messages[1].content) ? { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 }
    : { etat: 'inconnu', ops: [], raison: 'pas d’outil', confiance: 0.9 } });
  const iaDir = path.join(tmp, 'ia-locale'); fs.mkdirSync(iaDir);
  fs.writeFileSync(path.join(iaDir, 'reglages.json'), JSON.stringify({ base: fake.base, embed: null }));
  const ud = path.join(tmp, 'ud'); fs.mkdirSync(ud);
  fs.writeFileSync(path.join(ud, 'state.json'), JSON.stringify({ lastProject: proj }));

  const app = await _electron.launch({ args: ['.'], cwd: APP, env: { ...process.env, MONTAGE_TEL_PORT: String(PORT), MONTAGE_EDITS_ROOT: path.join(tmp, 'edits'),
    MONTAGE_USERDATA: ud, MONTAGE_IA_DIR: iaDir, MONTAGE_CLAUDE: path.join(__dirname, 'fake-claude.cmd'),
    MONTAGE_ENGINE: path.join(APP, 'test'), MONTAGE_ENGINE_FILE: 'fake-short.mjs', FAKE_MODE: 'recette', FAKE_MP4: mp4 } });
  const pc = await app.firstWindow();
  const errors = [];
  const watch = (p, who) => { p.on('console', m => { if (m.type() === 'error') errors.push(who + ' : ' + m.text()); }); p.on('pageerror', e => errors.push(who + ' : ' + e)); };
  watch(pc, 'PC');
  try {
    await pc.waitForFunction(() => document.getElementById('player').readyState >= 2, null, { timeout: 120000 });
    const st = await pc.evaluate(() => window.montage.telSet(true));
    assert.ok(st.enMarche, 'serveur allumé : ' + st.erreur);
    const { url } = await pc.evaluate(() => window.montage.telNewCode('127.0.0.1'));
    assert.match(url, new RegExp(`^http://127\\.0\\.0\\.1:${PORT}/p/`));

    const winP = app.waitForEvent('window');
    await app.evaluate(({ BrowserWindow }, u) => {
      const w = new BrowserWindow({ width: 390, height: 844, title: 'iPhone' });
      w.webContents.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      w.loadURL(u);
    }, url);
    const tel = await winP;
    watch(tel, 'iPhone');
    const shot = n => tel.screenshot({ path: path.join(shots, n + '.png') });
    await tel.waitForSelector('#projects:not([hidden]) .project', { timeout: 30000 });
    await shot('tel-0-projets');
    await tel.click('.project');
    await tel.waitForSelector('#editor:not([hidden])', { timeout: 30000 });
    await tel.waitForFunction(() => document.getElementById('player').readyState >= 2, null, { timeout: 60000 });
    assert.match(await tel.textContent('#name'), /projet louvre/);
    await tel.waitForTimeout(500);
    await shot('tel-1-ouvert');

    // Glisser sur la bande jusqu'à ~3 s, poser une note ici.
    const box = await tel.locator('#strip').boundingBox();
    await tel.mouse.click(box.x + box.width * 3 / 14, box.y + box.height / 2);
    await tel.click('#note-here');
    await tel.fill('#sheet-text', 'LOCAL zoom ici');
    await tel.click('#sheet-ok');
    await tel.waitForFunction(() => /LOCAL zoom ici/.test(document.getElementById('notes-list').textContent));
    const t = await tel.evaluate(() => document.querySelector('.note-head span').textContent);
    assert.match(t, /^0:0[23],/);
    await tel.click('#note-general');
    await tel.fill('#sheet-text', 'CLAUDE carte animée');
    await tel.click('#sheet-ok');
    await tel.waitForFunction(() => /Envoyer \(2\)/.test(document.getElementById('send').textContent));
    await pc.waitForFunction(() => /CLAUDE carte animée/.test(document.getElementById('notes-list').textContent), null, { timeout: 5000 });   // le PC suit
    await pc.click('#btn-tel');
    await pc.waitForFunction(() => /^data:image\/png/.test(document.getElementById('tel-qr').src), null, { timeout: 5000 });
    assert.match(await pc.textContent('#tel-appareils'), /iPhone/);
    await pc.screenshot({ path: path.join(shots, 'pc-panneau.png') });
    await pc.click('#tel-close');
    await shot('tel-2-notes');

    await tel.click('#send');
    await pc.waitForFunction(() => !document.getElementById('job-banner').hidden, null, { timeout: 10000 });   // le PC voit le travail lancé
    await tel.waitForFunction(() => /Nouvelle version : v2/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
    assert.match(await tel.textContent('#notes-list'), /IA locale/);
    assert.strictEqual(await tel.$$eval('#versions option', o => o.length), 2);
    await tel.waitForFunction(() => getComputedStyle(document.getElementById("loading")).display === "none" && document.getElementById('player').readyState >= 2, null, { timeout: 30000 });
    await shot('tel-3-v2');

    // 👎 avec une phrase.
    const n = tel.locator('.note', { hasText: 'LOCAL zoom ici' });
    await n.locator('button.verdict-bad').click();
    await n.locator('textarea.verdict-why').fill('un peu trop fort');
    await n.locator('button:has-text("Valider")').click();
    await tel.waitForFunction(() => [...document.querySelectorAll('.note')].some(x => /LOCAL zoom ici/.test(x.textContent) && /à faire/.test(x.textContent)));

    // Parler à l'IA : la note part avec le 👎 au prochain envoi, lancé tout seul.
    await tel.click('#tab-chat');
    await tel.fill('#chat-text', 'zoome plus fort ici');
    await tel.click('#chat-send');
    await tel.waitForFunction(() => /Note posée/.test(document.getElementById('chat-list').textContent), null, { timeout: 10000 });
    await tel.waitForFunction(() => /Nouvelle version : v3/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
    await tel.fill('#chat-text', 'retiens que le pop doit être discret');
    await tel.click('#chat-send');
    await tel.waitForFunction(() => /Retenu : Le pop discret/.test(document.getElementById('chat-list').textContent), null, { timeout: 10000 });
    await shot('tel-4-conversation');

    // Le PC voit le travail du téléphone.
    await pc.waitForFunction(() => /v3/.test(document.getElementById('version-select').textContent), null, { timeout: 20000 });

    // Ajouter une vidéo au projet ouvert.
    await tel.click('#tab-notes');
    await tel.evaluate(() => { window.alert = m => console.error('ALERTE ' + m); });
    await tel.setInputFiles('#add-files', mp4);
    await tel.waitForSelector('#sheet:not([hidden])', { timeout: 30000 }).catch(async e => { await shot('tel-6-ECHEC'); console.error('ERREURS', errors, await tel.textContent('#add-progress')); throw e; });
    assert.match(await tel.inputValue('#sheet-text'), /Utilise la vidéo rushes\//);
    await shot('tel-6-ajout');
    await tel.click('#sheet-cancel');
    assert.ok(fs.readdirSync(path.join(proj, 'rushes')).some(f => f.endsWith('.mp4')));
    assert.ok(fs.readFileSync(path.join(proj, 'rushes', fs.readdirSync(path.join(proj, 'rushes'))[0])).equals(fs.readFileSync(mp4)));

    // Nouveau montage depuis le téléphone : 2 vidéos, une demande → projet créé, premier montage lancé.
    await tel.click('#back');
    await tel.click('#new-btn');
    await tel.setInputFiles('#new-files', [mp4, mp4]);
    await tel.fill('#new-name', 'Mon short tél');
    await tel.fill('#new-ask', 'short dynamique avec les deux vidéos');
    await shot('tel-7-nouveau');
    // 1er essai : la 2e vidéo échoue → « Réessayer » reprend le même projet sans renvoyer la 1re.
    await tel.evaluate(() => { window.alert = m => console.log('ALERTE ' + m); let n = 0; const f = window.fetch;
      window.fetch = (u, o) => (String(u).startsWith('/api/upload-begin') && ++n === 2) ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'panne de test' }), { status: 200 })) : f(u, o); });
    await tel.click('#new-go');
    await tel.waitForFunction(() => document.getElementById('new-go').textContent === 'Réessayer', null, { timeout: 30000 });
    await tel.click('#new-go');
    await tel.waitForSelector('#editor:not([hidden])', { timeout: 60000 });
    assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'edits')), ['mon-short-tel']);
    const nouveau = path.join(tmp, 'edits', 'mon-short-tel');
    assert.deepStrictEqual(fs.readdirSync(nouveau).filter(f => f.endsWith('.mp4')).length, 2);
    await tel.waitForFunction(() => document.querySelectorAll('#versions option').length >= 1, null, { timeout: 90000 }).catch(async e => { await shot('tel-8-ECHEC'); console.error('ETAT', errors, await tel.textContent('#status'), await tel.textContent('#notes-list'), await tel.textContent('#first-text'), fs.readdirSync(nouveau, { recursive: true })); throw e; });
    await tel.waitForFunction(() => getComputedStyle(document.getElementById('loading')).display === 'none' && document.getElementById('player').readyState >= 2, null, { timeout: 30000 });
    assert.match(await tel.textContent('#notes-list'), /short dynamique avec les deux vidéos/);
    await shot('tel-8-premier-montage');

    // Exporter depuis le téléphone : la vidéo entière est téléchargée, prête à enregistrer.
    await tel.click('#export');
    // Ici comme sur l'iPhone en http : pas de partage → lien de téléchargement direct (fichier entier, nommé).
    await tel.waitForSelector('#export-link:not([hidden])', { timeout: 10000 });
    const dl = await tel.evaluate(async () => { const r = await fetch(document.getElementById('export-link').href); return { cd: r.headers.get('content-disposition'), n: (await r.arrayBuffer()).byteLength }; });
    assert.match(dl.cd, /attachment; filename\*=UTF-8''mon-short-tel%20v1\.mp4/);
    assert.strictEqual(dl.n, fs.statSync(mp4).size);
    assert.match(await tel.textContent('#export-hint'), /Fichiers/);
    await shot('tel-9-export');
    await tel.click('#export-cancel');

    // PC : exporter la version affichée.
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-'));
    await app.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: out + '\\' + (o || w).defaultPath.split(/[\\/]/).pop() }); }, exportDir);
    await app.evaluate(({ shell }) => { shell.showItemInFolder = () => {}; });
    await pc.evaluate(() => { window.alert = m => console.error('ALERTE PC ' + m); });
    await pc.click('#btn-export');
    await pc.waitForFunction(() => /Exporté/.test(document.getElementById('btn-export').textContent), null, { timeout: 15000 }).catch(e => { console.error('ERREURS', errors, fs.readdirSync(exportDir)); throw e; });
    const exporte = fs.readdirSync(exportDir);
    assert.strictEqual(exporte.length, 1); assert.match(exporte[0], / v\d+\.mp4$/);

    // PC : nouveau montage → vidéos copiées dans edits, demande posée, premier montage lancé, v1.
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f, f] }); }, mp4);
    await pc.click('#btn-new');
    await pc.waitForSelector('#new-dialog:not([hidden])');
    await pc.fill('#new-name', 'Nouveau PC');
    await pc.fill('#new-ask', 'short du PC avec les deux vidéos');
    await pc.screenshot({ path: path.join(shots, 'pc-nouveau.png') });
    await pc.click('#new-go');
    await pc.waitForFunction(() => /nouveau-pc/.test(document.getElementById('project-name').textContent), null, { timeout: 30000 });
    const pcDir = path.join(tmp, 'edits', 'nouveau-pc');
    assert.deepStrictEqual(fs.readdirSync(pcDir).filter(f => f.endsWith('.mp4')).length, 2);
    assert.ok(fs.existsSync(mp4), 'original intact');
    await pc.waitForFunction(() => !document.getElementById('version-select').hidden, null, { timeout: 90000 });
    await pc.screenshot({ path: path.join(shots, 'pc-nouveau-v1.png') });

    // Révoquer : le téléphone repasse à « pas relié ».
    const id = (await pc.evaluate(() => window.montage.telStatus())).appareils[0].id;
    await pc.evaluate(i => window.montage.telRevoke(i), id);
    await tel.click('#tab-notes');
    await tel.click('#back');
    await tel.waitForSelector('#unpaired:not([hidden])', { timeout: 10000 });
    await shot('tel-5-revoque');
    assert.deepStrictEqual(errors.filter(e => !/401|Failed to load resource/.test(e)), []);
    console.log('OK — captures :', shots);
  } finally {
    await app.close();
    await fake.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
