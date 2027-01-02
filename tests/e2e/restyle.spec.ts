import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('scatter picker is one row per prop with a thumbnail', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="scatter"]').click();
  const rows = page.locator('label.scatter-pick-row');
  const n = await rows.count();
  expect(n).toBeGreaterThan(5);
  const boxes = await rows.evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, img: !!el.querySelector('img'), box: !!el.querySelector('input[type="checkbox"][data-scatter-pick]'), more: !!el.querySelector('[data-scatter-more]') };
  }));
  for (const b of boxes) expect(b).toMatchObject({ img: true, box: true, more: true });
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 0.5);
  // Clicking a row's name ticks its box.
  // It is the row of one object: ticking moves it in the list.
  const id = await rows.first().locator('input').getAttribute('data-scatter-pick');
  const first = page.locator('label.scatter-pick-row', { has: page.locator(`[data-scatter-pick="${id}"]`) });
  const was = await first.locator('input').isChecked();
  await first.locator('.pick-name').click();
  expect(await first.locator('input').isChecked()).toBe(!was);
});

test('start screen shows the brand', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell);
  await expect(page.locator('section.start-screen .start-brand h1')).toHaveText('Cartogrim');
  await expect(page.locator('section.start-screen .start-brand svg.logo')).toHaveCount(1);
  await expect(page.locator('.top-bar .brand svg.logo')).toHaveCount(1);
});

for (const [scheme, font] of [['light', 'EB Garamond'], ['dark', 'IBM Plex Sans Condensed']] as const) {
  test(`panel headings use the ${scheme} theme heading font`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);
    const family = await page.locator('aside.properties section h2').first().evaluate((el) => getComputedStyle(el).fontFamily);
    expect(family).toContain(font);
  });
}
