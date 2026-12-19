import { expect, test } from '@playwright/test';
import { addSolidGrounds, frames, openApp, pixelAtGrid } from './helpers';

test('fresh app shows a grass map', async ({ page }) => {
  await openApp(page);
  const c = await page.evaluate(() => {
    const app = (window as any).__app;
    return { w: app.doc.width, h: app.doc.height };
  });
  const p = await pixelAtGrid(page, c.w / 2 + 0.3, c.h / 2 + 0.3);
  expect(p.g).toBeGreaterThan(p.r);
  expect(p.g).toBeGreaterThan(p.b);
});

test('grass shows even when its texture arrives late', async ({ page }) => {
  await page.route(/grass/, async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  await openApp(page);
  const c = await page.evaluate(() => ({ w: (window as any).__app.doc.width, h: (window as any).__app.doc.height }));
  const p = await pixelAtGrid(page, c.w / 2 + 0.3, c.h / 2 + 0.3);
  expect(p.g).toBeGreaterThan(p.r);
  expect(p.g).toBeGreaterThan(p.b);
});

test('painted weights show the slot texture', async ({ page }) => {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = app.doc;
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.slots[1] = 'user:water';
    const mw = doc.width * 16;
    for (let my = 0; my < 4 * 16; my++) for (let mx = 0; mx < 4 * 16; mx++) {
      const i = (my * mw + mx) * 4;
      doc.layers[0].ground.weights[0][i] = 0;
      doc.layers[0].ground.weights[0][i + 1] = 255;
    }
    app.renderer.refresh();
    app.renderer.markGroundDirty();
  });
  const p = await pixelAtGrid(page, 2.3, 2.3);
  expect(p.b).toBeGreaterThan(p.r);
  expect(p.b).toBeGreaterThan(p.g * 0.9);
  const outside = await pixelAtGrid(page, 8.3, 8.3);
  expect(outside.g).toBeGreaterThan(outside.b);
});

test('grid overlay toggles', async ({ page }) => {
  await openApp(page);
  const onLine = async () => {
    await frames(page);
    const pt = await page.evaluate(() => {
      const app = (window as any).__app;
      const s = app.renderer.viewport.gridToScreen({ x: 5, y: 5.5 });
      const r = app.renderer.canvas.getBoundingClientRect();
      return { x: Math.round(r.left + s.x) - 2, y: Math.floor(r.top + s.y) };
    });
    return page.screenshot({ clip: { x: pt.x, y: pt.y, width: 5, height: 1 } });
  };
  await page.evaluate(() => (window as any).__app.renderer.setGridVisible(true));
  const withGrid = await onLine();
  await page.evaluate(() => (window as any).__app.renderer.setGridVisible(false));
  const withoutGrid = await onLine();
  expect(withGrid.equals(withoutGrid)).toBe(false);
});
