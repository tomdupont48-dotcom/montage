// Vérifie l'interface de l'IA locale de bout en bout : faux Ollama, faux Claude, faux moteur.
// node test-ui/ia.js [dossier captures]
const { _electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert');
const { startFake } = require('../test/fake-ollama');

const APP = path.join(__dirname, '..');
const shots = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'ia-shots-'));

function makeMp4(file) {
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:d=14:r=30', '-f', 'lavfi', '-i', 'sine=f=220:d=14',
    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac_mf', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ffmpeg : ' + r.stderr);
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-ui-'));
  const proj = path.join(tmp, 'projet louvre');
  for (const d of ['source', 'assets/images', 'output']) fs.mkdirSync(path.join(proj, d), { recursive: true });
  fs.copyFileSync(path.join(APP, 'test/data/spec-louvre.txt'), path.join(proj, 'source/spec.js'));
  fs.copyFileSync(path.join(APP, 'test/data/timeline-louvre.json'), path.join(proj, 'assets/timeline.json'));
  const mp4 = path.join(tmp, 'clip.mp4');
  makeMp4(mp4);
  fs.copyFileSync(mp4, path.join(proj, 'output', 'short.mp4'));

  const fake = await startFake({ reply: req => /LOCAL/.test(req.messages[1].content)
    ? { etat: 'fait', ops: [{ outil: 'zoom', t: 3, force: 1.2 }], confiance: 0.9 }
    : { etat: 'inconnu', ops: [], raison: 'il me manque un outil pour les cartes animées', confiance: 0.9 } });
  const iaDir = path.join(tmp, 'ia-locale');
  fs.mkdirSync(iaDir);
  fs.writeFileSync(path.join(iaDir, 'reglages.json'), JSON.stringify({ base: fake.base, embed: null }));
  const ud = path.join(tmp, 'ud'); fs.mkdirSync(ud);
  fs.writeFileSync(path.join(ud, 'state.json'), JSON.stringify({ lastProject: proj }));

  const app = await _electron.launch({ args: ['.'], cwd: APP, env: { ...process.env,
    MONTAGE_USERDATA: ud, MONTAGE_IA_DIR: iaDir, MONTAGE_CLAUDE: path.join(__dirname, 'fake-claude.cmd'),
    MONTAGE_ENGINE: path.join(APP, 'test'), MONTAGE_ENGINE_FILE: 'fake-short.mjs', FAKE_MODE: 'recette', FAKE_MP4: mp4 } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  const shot = n => page.screenshot({ path: path.join(shots, n + '.png') });
  try {
    await page.waitForFunction(() => document.getElementById('player').readyState >= 2, null, { timeout: 120000 });
    for (const text of ['LOCAL zoom ici', 'CLAUDE carte animée']) {
      await page.click('#btn-general');
      await page.fill('#composer-text', text);
      await page.press('#composer-text', 'Enter');
      await page.waitForTimeout(300);
    }
    await page.waitForFunction(() => /Ollama|prête/.test(document.getElementById('ia-counter').textContent + document.getElementById('btn-ia').title), null, { timeout: 10000 });
    await page.click('#btn-send');
    await page.waitForFunction(() => /Nouvelle version/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
    await page.waitForTimeout(800);
    await shot('ia-1-envoye');
    const by = await page.$$eval('.note .by', els => els.map(e => e.textContent));
    assert.deepStrictEqual(by.sort(), ['Claude', 'IA locale']);
    assert.strictEqual(await page.$$eval('#version-select option', o => o.length), 2);
    assert.match(await page.textContent('#ia-counter'), /1 note faite/);
    assert.match(await page.textContent('#notes-list'), /il me manque un outil/);
    assert.match(await page.textContent('#job-log'), /IA locale : 1 note faite, 1 passée à Claude/);

    // 👎 avec une phrase : la note revient « à faire ».
    const iaNote = page.locator('.note', { hasText: 'LOCAL zoom ici' });
    await iaNote.locator('button.verdict-bad').click();
    await iaNote.locator('textarea.verdict-why').fill('un peu trop fort');
    await iaNote.locator('textarea.verdict-why').press('Enter');
    await page.waitForTimeout(500);
    assert.match(await iaNote.locator('.badge').textContent(), /à faire/);
    const claudeNote = page.locator('.note', { hasText: 'CLAUDE carte' });
    await claudeNote.locator('button.verdict-good').click();
    await page.waitForTimeout(300);
    assert.ok(await claudeNote.locator('button.verdict-good.on').count());
    await shot('ia-2-verdicts');

    // Panneau : couper l'IA, l'envoi suivant ne lui demande rien.
    await page.click('#btn-ia');
    await page.waitForSelector('#ia-panel:not([hidden])');
    await page.waitForFunction(() => /prête/i.test(document.getElementById('ia-etat').textContent), null, { timeout: 10000 });
    assert.match(await page.textContent('#ia-tools'), /zoom/);
    await shot('ia-3-panneau');
    await page.click('#ia-actif');
    await page.waitForFunction(() => /coupée/i.test(document.getElementById('ia-etat').textContent), null, { timeout: 10000 });
    await page.click('#ia-close');
    const before = fake.requests.length;
    await page.click('#btn-send');
    await page.waitForFunction(() => /Nouvelle version : v3/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
    assert.strictEqual(fake.requests.length, before);
    await shot('ia-4-coupee');
    assert.deepStrictEqual(errors, []);
    console.log('OK — captures :', shots);
  } finally {
    await app.close();
    await fake.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
