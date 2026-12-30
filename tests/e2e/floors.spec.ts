import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, openApp, pixelsAtGrid, resetView, type RGB } from './helpers';

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass), WATER = hex(SOLID_GROUNDS.water);

/** Opens a 10 x 6 map with grass in slot 0, open there, and water in slot 1 over squares 2..4 of row 2, thinner over 6..7. */
async function openFloor(page: Page): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const doc = (window as any).__mapDoc.createMap({ width: 10, height: 6, baseTexture: 'user:grass' });
    const g = doc.layers[0].ground;
    g.slots[1] = 'user:water';
    for (let my = 32; my < 48; my++) for (let mx = 32; mx < 128; mx++) {
      const i = (my * 160 + mx) * 4, water = mx < 80 ? 255 : mx < 96 ? 0 : 128;
      g.weights[0][i] = 255 - water;
      g.weights[0][i + 1] = water;
    }
    doc.floor = { building: 'b', level: 1, open: true };
    (window as any).__app.setDoc(doc);
  });
  await resetView(page);
}
const beneath = (page: Page, on: boolean) => page.evaluate((on) => {
  const { renderer } = (window as any).__app;
  renderer.app.renderer.background.color = 0xff00ff;
  renderer.stack.seeThrough = on;
  renderer.refresh();
}, on);

test('ground that is open shows what lies beneath, and its own while nothing does', async ({ page }) => {
  await openFloor(page);
  const at: [number, number][] = [[0.5, 0.5], [3.5, 2.5], [7.5, 2.5], [2.3, 1.7]];
  await beneath(page, false);
  const own = await pixelsAtGrid(page, at);
  expect([near(own[0], GRASS), near(own[1], WATER)]).toEqual([true, true]);
  await beneath(page, true);
  const open = await pixelsAtGrid(page, at), PINK = { r: 255, g: 0, b: 255 };
  expect([near(open[0], PINK), near(open[1], WATER), near(open[3], PINK)]).toEqual([true, true, true]);
  // Half water, half open.
  expect(near(open[2], { r: (WATER.r + 255) / 2, g: WATER.g / 2, b: (WATER.b + 255) / 2 }, 16)).toBe(true);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.floor = { building: 'b', level: 1 }; app.refresh(); });
  expect(await pixelsAtGrid(page, at)).toEqual(own);
});

test('the panel says what lies around a floor, one step each time', async ({ page }) => {
  await openFloor(page);
  const row = page.locator('[data-around]'), chosen = page.locator('[data-around].active');
  await expect(chosen).toHaveText('Floor beneath');
  await page.locator('[data-tab-button="ground"]').click();
  const slots = page.locator('.slots [data-slot]');
  await expect(slots).toHaveCount(1);
  await expect(slots).toHaveAttribute('data-slot', '1');
  await row.getByText('Own ground').or(row.filter({ hasText: 'Own ground' })).first().click();
  await expect(chosen).toHaveText('Own ground');
  await expect(slots).toHaveCount(2);
  expect(await page.evaluate(() => (window as any).__app.doc.floor)).toEqual({ building: 'b', level: 1 });
  await page.keyboard.press('Control+z');
  await expect(chosen).toHaveText('Floor beneath');
  const shown = (floor: unknown) => page.evaluate((floor) => { const app = (window as any).__app; app.doc.floor = floor; app.settingsChanged(); }, floor).then(() => row.count());
  expect(await shown({ building: 'b', level: 0 })).toBe(0);
  expect(await shown({ building: 'b', level: -1 })).toBe(0);
  expect(await shown({ building: 'b', level: -1, open: true })).toBe(2);
  expect(await shown(undefined)).toBe(0);
});

test('Paint erases on an open floor', async ({ page }) => {
  await openFloor(page);
  await page.locator('[data-tool="brush"]').click();
  await expect(page.locator('[data-brush-op]')).toHaveCount(2);
  await page.locator('[data-brush-op="erase"]').click();
  const at = await page.evaluate(() => {
    const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x: 3.5, y: 2.5 }), r = renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(at.x, at.y);
  expect(await page.evaluate(() => Array.from((window as any).__app.doc.layers[0].ground.weights[0].slice((40 * 160 + 56) * 4, (40 * 160 + 56) * 4 + 2)))).toEqual([255, 0]);
});
