module.exports = async ({ page, shot }) => {
  await page.waitForSelector('.rush img[src]', { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.locator('.rush').nth(1).click();
  await page.fill('#first-edit textarea', 'Fais-moi un short vlog dynamique avec ça');
  await shot('7-first');
  await page.click('#first-edit button.primary');
  await page.waitForFunction(() => !document.getElementById('editor').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  await shot('8-first-done');
};
