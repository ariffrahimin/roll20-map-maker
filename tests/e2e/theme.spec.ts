import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, menuAction, openApp, pixelsAtGrid, type RGB } from './helpers';

/** Whether a bundled font face of `family` has really loaded (fonts.check alone is true for undeclared fonts). */
const loaded = (page: Page, font: string, family: string) => page.evaluate(async ([font, family]) => {
  await document.fonts.load(font);
  return [...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.status === 'loaded');
}, [font, family]);

test('light theme uses the bundled journal fonts and colours', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Source Sans 3');
  expect(await loaded(page, 'italic 600 20px "EB Garamond"', 'EB Garamond')).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panel').trim())).toBe('#f6efdf');
});

test('dark theme follows the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('IBM Plex Sans');
});

test('fonts load with the internet blocked', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await loaded(page, '600 12px "IBM Plex Sans Condensed"', 'IBM Plex Sans Condensed')).toBe(true);
});

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const dist = (a: RGB, b: RGB) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/**
 * How close the pixel nearest to `want` is, on a short strip across the selected object's left edge.
 * The outline is one pixel wide, so where it falls between pixels it is blended a little with what is under it.
 */
async function nearestOnOutline(page: Page, want: RGB): Promise<number> {
  const pts: [number, number][] = Array.from({ length: 21 }, (_, i) => [4.4 + i * 0.01, 5]);
  const px = await pixelsAtGrid(page, pts);
  return Math.min(...px.map((p) => dist(p, want)));
}

test('selection outline uses the theme accent', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await addSolidAsset(page, 'user:block', '#204060');
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'o', asset: 'user:block', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
    app.refresh();
    await app.renderer.settled();
    app.select(['o']);
  });
  expect(await nearestOnOutline(page, hex('#9c2e1b'))).toBeLessThanOrEqual(60);
  await menuAction(page, 'theme-dark');
  expect(await nearestOnOutline(page, hex('#f08c4e'))).toBeLessThanOrEqual(60);
  expect(await nearestOnOutline(page, hex('#4da3ff'))).toBeGreaterThan(90);
});

test('backdrop follows the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  const [light] = await pixelsAtGrid(page, [[-0.4, -0.4]]);
  expect(dist(light, hex('#d8ccb0'))).toBeLessThanOrEqual(6);
  await menuAction(page, 'theme-dark');
  const [dark] = await pixelsAtGrid(page, [[-0.4, -0.4]]);
  expect(dist(dark, hex('#0b0d10'))).toBeLessThanOrEqual(6);
});
