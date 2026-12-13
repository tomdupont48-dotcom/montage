// Constat de la relecture : répondre à une question redessine l'écran et re-cochait tous les rushes.
module.exports = async ({ page, shot }) => {
  await page.waitForSelector('.rush img[src]', { timeout: 60000 });
  await page.locator('.rush').nth(1).click();
  await page.fill('#first-edit textarea', 'texte en cours');
  await page.click('#btn-general');
  await page.keyboard.type('note générale');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const offs = await page.locator('.rush.off').count();
  const text = await page.inputValue('#first-edit textarea');
  console.log('rushes décochés après redessin :', offs, '| texte gardé :', JSON.stringify(text));
  if (offs !== 1 || text !== 'texte en cours') process.exitCode = 1;
};
