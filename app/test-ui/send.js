module.exports = async ({ page, shot }) => {
  await page.waitForFunction(() => document.getElementById('player').readyState >= 2, null, { timeout: 120000 });
  await page.click('#btn-send');
  await page.waitForTimeout(400);
  await shot('4-running');
  await page.waitForFunction(() => document.getElementById('btn-stop').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await shot('5-done');
  // répondre à la question
  const ta = page.locator('.note-q textarea');
  await ta.fill('Sur le visage');
  await page.locator('.note-q button').click();
  await page.waitForTimeout(500);
  await shot('6-answered');
};
