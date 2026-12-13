// Pilote l'appli avec Playwright pour les vérifications à la main.
// node test-ui/drive.js <dossier projet> <dossier captures> [script.js]
const { _electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
(async () => {
  const [projectDir, shots, extra] = process.argv.slice(2);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'montage-ud-'));
  fs.writeFileSync(path.join(ud, 'state.json'), JSON.stringify({ lastProject: projectDir }));
  fs.mkdirSync(shots, { recursive: true });
  const app = await _electron.launch({ args: ['.'], cwd: path.join(__dirname, '..'), env: { ...process.env, MONTAGE_USERDATA: ud } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.setViewportSize({ width: 1500, height: 920 }).catch(() => {});
  const ctx = { app, page, shots, shot: async n => page.screenshot({ path: path.join(shots, n + '.png') }) };
  if (extra) await require(path.resolve(extra))(ctx);
  else { await page.waitForTimeout(8000); await ctx.shot('main'); }
  console.log('erreurs console :', errors.length ? errors : 'aucune');
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
