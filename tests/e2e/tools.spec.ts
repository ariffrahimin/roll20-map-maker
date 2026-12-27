import { expect, test } from '@playwright/test';
import { addSolidGrounds, frames, openApp, pixelAtGrid, resetView } from './helpers';

async function screenOf(page: import('@playwright/test').Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}

test('drag-painting water turns the ground blue and undo reverts it', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.doc.layers[0].ground.slots[1] = 'user:water';
    app.renderer.refresh();
    app.setTool('brush');
    Object.assign(app.tools.brush, { mode: 'soft', slot: 1, radius: 1.5, strength: 1, hardness: 0.5 });
  });
  await resetView(page);
  const a = await screenOf(page, 3, 5), b = await screenOf(page, 8, 5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
  const p = await pixelAtGrid(page, 5.5, 5.2);
  expect(p.b).toBeGreaterThan(p.g * 0.9);
  expect(p.b).toBeGreaterThan(p.r);
  await page.keyboard.press('Control+z');
  const q = await pixelAtGrid(page, 5.5, 5.2);
  expect(q.g).toBeGreaterThan(q.b);
});

test('drawing a wall by clicks then Enter', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.keyboard.press('w');
  for (const [x, y] of [[2, 2], [6, 2], [6, 5]]) {
    const s = await screenOf(page, x, y);
    await page.mouse.click(s.x, s.y);
  }
  await page.keyboard.press('Enter');
  const walls = await page.evaluate(() => (window as any).__app.doc.walls);
  expect(walls).toHaveLength(1);
  expect(walls[0].points).toEqual([{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 5 }]);
});

test('placing an object, rotating with R and dragging it', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setTool('select');
    app.tools.select.placeAsset = 'starter:crate';
  });
  const s = await screenOf(page, 3.5, 3.5);
  await page.mouse.click(s.x, s.y);
  await page.keyboard.press('r');
  const t = await screenOf(page, 6.5, 4.5);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(t.x, t.y, { steps: 8 });
  await page.mouse.up();
  const objs = await page.evaluate(() => (window as any).__app.doc.objects);
  expect(objs).toHaveLength(1);
  expect(objs[0].pos).toEqual({ x: 6.5, y: 4.5 });
  expect(objs[0].rotation).toBe(15);
});

test('wheel zooms around the cursor', async ({ page }) => {
  await openApp(page);
  const s = await screenOf(page, 10, 10);
  const z0 = await page.evaluate(() => (window as any).__app.renderer.viewport.zoom);
  await page.mouse.move(s.x, s.y);
  await page.mouse.wheel(0, -300);
  await frames(page);
  const z1 = await page.evaluate(() => (window as any).__app.renderer.viewport.zoom);
  expect(z1).toBeGreaterThan(z0);
  const after = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const r = app.renderer.canvas.getBoundingClientRect();
    return app.renderer.viewport.screenToGrid({ x: x - r.left, y: y - r.top });
  }, [s.x, s.y]);
  expect(after.x).toBeCloseTo(10, 1);
  expect(after.y).toBeCloseTo(10, 1);
});

test('space-drag pans the view', async ({ page }) => {
  await openApp(page);
  const o0 = await page.evaluate(() => ({ ...(window as any).__app.renderer.viewport.offset }));
  await page.mouse.move(500, 400);
  await page.keyboard.down(' ');
  await page.mouse.down();
  await page.mouse.move(600, 450, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up(' ');
  const o1 = await page.evaluate(() => ({ ...(window as any).__app.renderer.viewport.offset }));
  expect(o1.x - o0.x).toBeCloseTo(100, 0);
  expect(o1.y - o0.y).toBeCloseTo(50, 0);
});


test('painting by squares through the panel gives hard edges on the grid', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.doc.layers[0].ground.slots[1] = 'user:water';
    app.renderer.refresh();
    app.tools.brush.slot = 1;
  });
  await page.keyboard.press('b');
  await page.click('[data-borders]');   // (the Map section) straight cuts are the Borders-off look
  await expect(page.locator('[data-paint-mode="squares"]')).toHaveClass(/active/);
  await expect(page.locator('[data-paint-mode="soft"]')).toHaveText('Soft brush');
  await page.click('[data-square-shape="rect"]');
  await expect(page.locator('[data-square-size="1"]')).toHaveCount(0);   // size is pencil-only
  const a = await screenOf(page, 3.5, 3.5), b = await screenOf(page, 6.5, 5.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  const inside = await pixelAtGrid(page, 6.9, 4.5), outside = await pixelAtGrid(page, 7.1, 4.5);
  expect(inside.b).toBeGreaterThan(inside.g);      // water up to the square's edge
  expect(outside.g).toBeGreaterThan(outside.b);    // grass right after it
  await page.click('[data-paint-mode="soft"]');
  await expect(page.locator('[data-square-shape="pencil"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.tools.brush.mode)).toBe('soft');
});

for (const scheme of ['light', 'dark'] as const) test(`the rectangle being dragged is clearly visible over the ground (${scheme} theme)`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: scheme });
  await openApp(page);
  await resetView(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[1] = 'starter:dirt';
    app.setTool('brush');
    Object.assign(app.tools.brush, { mode: 'squares', shape: 'rect', slot: 1 });
  });
  const before = await pixelAtGrid(page, 5.5, 4.5);
  const a = await screenOf(page, 3.5, 3.5), b = await screenOf(page, 7.5, 6.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  const during = await pixelAtGrid(page, 5.5, 4.5);
  // The box is tinted in the theme's accent, not just a thin line on the grid.
  const change = Math.hypot(during.r - before.r, during.g - before.g, during.b - before.b);
  expect(change).toBeGreaterThan(30);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const after = await pixelAtGrid(page, 5.5, 4.5);
  expect(Math.hypot(after.r - before.r, after.g - before.g, after.b - before.b)).toBeLessThan(6);
});

test('the Borders checkbox switches texture borders and undo brings them back', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('b');
  const box = page.locator('[data-borders]');
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).__app.doc.layers[0].ground.borders)).toBe(false);
  expect(await page.evaluate(() => (window as any).__app.history.dirty)).toBe(true);
  await page.evaluate(() => (window as any).__app.undo());
  await expect(box).toBeChecked();
  await page.click('[data-paint-mode="soft"]');
  await expect(page.locator('[data-borders]')).toHaveCount(1);
});

test('Paint without a texture shows the textures and says so instead of painting white; the texture picked then paints', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  const tab = (t: string) => page.locator(`aside.library [data-tab-button="${t}"]`), notice = page.locator('footer.status-bar span.status-notice');
  const canUndo = () => page.evaluate(() => (window as any).__app.history.canUndo());
  const stroke = async () => {
    const a = await screenOf(page, 3.5, 3.5), b = await screenOf(page, 6.5, 3.5);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
  };
  await expect(tab('object')).toHaveClass(/active/);
  await page.keyboard.press('b');
  await expect(tab('ground')).toHaveClass(/active/);
  await expect(notice).toHaveText('');
  // Back among the objects, with a search that no texture answers to.
  await tab('object').click();
  await page.fill('[data-library-search]', 'barrel');
  const before = await pixelAtGrid(page, 5.5, 3.5);
  await stroke();
  await expect(notice).toHaveText('Choose a texture first');
  await expect(tab('ground')).toHaveClass(/active/);
  expect(await pixelAtGrid(page, 5.5, 3.5)).toEqual(before);
  expect(await canUndo()).toBe(false);
  // Textures is open, but a search hides them all: that goes; one that shows some stays.
  await page.fill('[data-library-search]', 'barrel');
  await expect(page.locator('aside.library .no-matches')).toBeVisible();
  await stroke();
  await expect(page.locator('aside.library .no-matches')).toBeHidden();
  await expect(page.locator('[data-library-search]')).toHaveValue('');
  await page.fill('[data-library-search]', 'dirt');
  await stroke();
  await expect(page.locator('[data-library-search]')).toHaveValue('dirt');
  await page.fill('[data-library-search]', '');
  // The one the map has already changes nothing on the map, but it is what paints now.
  const panel = page.locator('aside.properties');
  await page.locator('aside.library [data-asset="starter:grass"]').click();
  await expect(panel.locator('[data-painting]')).toHaveText('Grass');
  await page.locator('aside.library [data-asset="starter:dirt"]').click();
  await expect(panel.locator('[data-painting]')).toHaveText('Dirt');
  await stroke();
  await page.evaluate(() => (window as any).__app.renderer.settled());
  const painted = await pixelAtGrid(page, 5.5, 3.5);
  expect(painted).not.toEqual(before);
  expect(Math.min(painted.r, painted.g, painted.b)).toBeLessThan(200);
  // The button shows the textures as well, also when Paint is on; another layer or map only refuses the stroke.
  const upper = await page.evaluate(() => {
    const app = (window as any).__app;
    app.history.apply((window as any).__layerCommands.addLayer({ id: 'p2', kind: 'paint', name: 'Paint 2' }, 1));
    return 'p2';
  });
  await tab('object').click();
  await page.locator(`li.layer-row[data-layer="${upper}"]`).click();
  await expect(tab('object')).toHaveClass(/active/);
  await page.click('[data-tool="brush"]');
  await expect(tab('ground')).toHaveClass(/active/);
  await tab('object').click();
  await page.evaluate(() => { const app = (window as any).__app; app.setDoc((window as any).__mapDoc.createMap({ width: 10, height: 10 })); });
  await expect(tab('object')).toHaveClass(/active/);
  await stroke();
  await expect(tab('ground')).toHaveClass(/active/);
  expect(await canUndo()).toBe(false);
});
