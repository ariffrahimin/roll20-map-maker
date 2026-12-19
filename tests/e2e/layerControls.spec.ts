import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

const footer = (page: Page) => page.locator('aside.library p.library-footer[data-layer-status]');

async function clickMap(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

async function addPaintLayerAboveBase(page: Page): Promise<string> {
  await page.locator('li.layer-row[data-layer="base"]').click();
  await page.locator('section.layers-panel [data-action="add-layer"]').click();
  await page.locator('div.menu [data-action="add-paint-layer"]').click();
  return page.evaluate(() => (window as any).__app.doc.layers[1].id);
}

test('the Layer dropdown moves the selected object to another layer', async ({ page }) => {
  await openApp(page);
  await page.locator('section.layers-panel [data-action="add-layer"]').click();
  await page.locator('div.menu [data-action="add-object-layer"]').click();
  const upper: string = await page.evaluate(() => (window as any).__app.layerId);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
    app.refresh();
    app.select(['crate']);
  });
  const select = page.locator('aside.panel.properties select[data-layer-select]');
  await expect(select).toHaveValue('objects');
  // Object layers, top first.
  expect(await select.locator('option:not([disabled])').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).toEqual([upper, 'objects']);
  await select.selectOption(upper);
  expect(await page.evaluate(() => (window as any).__app.doc.objects[0].layer)).toBe(upper);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await page.evaluate(() => (window as any).__app.doc.objects[0].layer)).toBe('objects');
});

test('the Layer dropdown says "Several layers" for a mixed selection', async ({ page }) => {
  await openApp(page);
  await page.locator('section.layers-panel [data-action="add-layer"]').click();
  await page.locator('div.menu [data-action="add-object-layer"]').click();
  await page.evaluate(() => {
    const app = (window as any).__app;
    const upper = app.layerId;
    app.doc.objects.push(
      { id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' },
      { id: 'b', asset: 'starter:crate', pos: { x: 4.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 1, layer: upper });
    app.refresh();
    app.select(['a', 'b']);
  });
  const select = page.locator('aside.panel.properties select[data-layer-select]');
  await expect(select.locator('option:checked')).toHaveText('Several layers');
});

test('the library footer follows the target layer', async ({ page }) => {
  await openApp(page);
  await expect(footer(page)).toHaveText('Placing on Objects');
  await page.locator('aside.library [data-tab-button="ground"]').click();
  await expect(footer(page)).toHaveText('Painting on Base ground');
  await addPaintLayerAboveBase(page);
  await expect(footer(page)).toHaveText('Painting on Paint layer 2');
  await page.locator('aside.library [data-tab-button="object"]').click();
  await expect(footer(page)).toHaveText('Placing on Objects');
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.history.apply((window as any).__layerCommands.deleteLayer('objects'));
  });
  await expect(footer(page)).toHaveText('Placing on a new Objects layer');
});

test('a texture picked for an upper layer goes into that layer\'s slots', async ({ page }) => {
  await openApp(page);
  const baseSlots = await page.evaluate(() => [...(window as any).__app.doc.layers[0].ground.slots]);
  const upper = await addPaintLayerAboveBase(page);
  await page.locator('aside.library [data-tab-button="ground"]').click();
  await page.locator('aside.library .asset-tile[data-asset="starter:water"]').click();
  const r = await page.evaluate((id) => {
    const app = (window as any).__app;
    const l = app.doc.layers.find((x: any) => x.id === id);
    return { upper: l.ground?.slots, base: [...app.doc.layers[0].ground.slots], tool: app.activeTool.id, layer: app.layerId, slot: app.tools.brush.slot };
  }, upper);
  expect(r.base).toEqual(baseSlots);
  expect(r.upper?.[0]).toBe('starter:water');
  expect(r).toMatchObject({ tool: 'brush', layer: upper, slot: 0 });
  await expect(page.locator('aside.library .slots button.slot[data-slot="0"]')).toBeVisible();
  await expect(page.locator('aside.library .slots button.slot')).toHaveCount(1);
});

test('Erase shows only for upper layers and clears paint', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.evaluate(() => (window as any).__app.setTool('brush'));
  await expect(page.locator('[data-brush-op]')).toHaveCount(0);
  const upper = await addPaintLayerAboveBase(page);
  await page.locator('aside.library [data-tab-button="ground"]').click();
  await page.locator('aside.library .asset-tile[data-asset="starter:water"]').click();
  await page.evaluate(() => {
    const b = (window as any).__app.tools.brush;
    b.mode = 'squares'; b.shape = 'pencil';
  });
  await clickMap(page, 3.5, 3.5);
  // Slot 0's weight at the centre of square (3, 3).
  const weight = () => page.evaluate((id) => {
    const app = (window as any).__app;
    const l = app.doc.layers.find((x: any) => x.id === id);
    const m = 3 * 16 + 8;
    return l.ground.weights[0][(m * app.doc.width * 16 + m) * 4];
  }, upper);
  expect(await weight()).toBe(255);
  await page.evaluate(() => (window as any).__app.setTool('select'));
  await page.evaluate(() => (window as any).__app.setTool('brush'));
  await expect(page.locator('[data-brush-op="paint"]')).toHaveClass(/active/);
  await page.locator('[data-brush-op="erase"]').click();
  expect(await page.evaluate(() => (window as any).__app.tools.brush.erase)).toBe(true);
  await clickMap(page, 3.5, 3.5);
  expect(await weight()).toBe(0);
  await page.locator('li.layer-row[data-layer="base"]').click();
  await expect(page.locator('[data-brush-op]')).toHaveCount(0);
});

test('a locked layer\'s notice appears in the status bar and goes away', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.locator('li.layer-row[data-layer="base"] [data-action="toggle-locked"]').click();
  await page.evaluate(() => (window as any).__app.setTool('brush'));
  await clickMap(page, 3.5, 3.5);
  const notice = page.locator('footer.status-bar span.status-notice[role="status"]');
  await expect(notice).toHaveText('Base ground is locked');
  await expect(notice).toHaveText('', { timeout: 6000 });
});

test('the library footer stays in view, and the selected layer row scrolls into view', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await openApp(page);
  await page.locator('aside.library [data-tab-button="ground"]').click();
  await expect(footer(page)).toBeInViewport();
  await page.locator('li.layer-row[data-layer="base"]').click();
  for (let i = 0; i < 3; i++) {
    await page.locator('section.layers-panel [data-action="add-layer"]').click();
    await page.locator('div.menu [data-action="add-object-layer"]').click();
  }
  await page.evaluate(() => {
    const app = (window as any).__app;
    for (let i = 0; i < 6; i++) app.doc.objects.push({ id: 'c' + i, asset: 'starter:crate', pos: { x: 1.5 + i, y: 1.5 }, rotation: 0, scale: 1, flipX: false, z: i, layer: 'objects' });
    app.refresh();
    app.select(['c0']);
    app.setTool('brush');
  });
  const panel = page.locator('section.layers-panel');
  const row = page.locator('li.layer-row.selected');
  await expect(row).toHaveAttribute('data-layer', 'base');
  const p = (await panel.boundingBox())!, r = (await row.boundingBox())!;
  expect(r.y).toBeGreaterThanOrEqual(p.y - 1);
  expect(r.y + r.height).toBeLessThanOrEqual(p.y + p.height + 1);
});

test('moving the selection onto a locked layer drops it from the selection', async ({ page }) => {
  await openApp(page);
  await page.locator('section.layers-panel [data-action="add-layer"]').click();
  await page.locator('div.menu [data-action="add-object-layer"]').click();
  const upper: string = await page.evaluate(() => (window as any).__app.layerId);
  await page.evaluate((up) => {
    const app = (window as any).__app;
    app.history.apply((window as any).__layerCommands.setLayerLocked(up, true));
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
    app.refresh();
    app.select(['crate']);
  }, upper);
  const select = page.locator('aside.panel.properties select[data-layer-select]');
  await select.selectOption(upper);
  expect(await page.evaluate(() => (window as any).__app.doc.objects[0].layer)).toBe(upper);
  // It sits on a locked layer now, so nothing can act on it.
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);
});
