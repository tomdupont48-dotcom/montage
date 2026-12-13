module.exports = async ({ page, shot }) => {
  await page.waitForTimeout(1500);
  await shot('1-chooser');
  await page.getByText('output\\short-louvre.mp4', { exact: true }).last().click();
  await page.waitForFunction(() => document.getElementById('player').readyState >= 2, null, { timeout: 120000 });
  await page.waitForTimeout(1000);
  await shot('2-editor');
  const box = await page.locator('#timeline').boundingBox();
  // glisser pour un passage
  await page.mouse.move(box.x + box.width * 0.20, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.30, box.y + 80, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.type('zoom plus fort sur le visage');
  await page.keyboard.press('Enter');
  // clic simple pour un instant
  await page.mouse.click(box.x + box.width * 0.6, box.y + 80);
  await page.keyboard.type('change ça');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  // zoom
  await page.mouse.move(box.x + box.width * 0.25, box.y + 80);
  for (let i = 0; i < 6; i++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control'); }
  await page.waitForTimeout(500);
  await shot('3-notes-zoom');
};
