import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

async function clickMap(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

/** A 10x8 map: base, "House floor" (paint), objects, "Props" (objects, a crate at 2.5,2.5), lights, walls (one wall). */
async function layeredMap(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ width: 10, height: 8 });
    doc.layers.splice(1, 0, { id: 'floor', kind: 'paint', name: 'House floor' });
    doc.layers.splice(3, 0, { id: 'props', kind: 'objects', name: 'Props' });
    doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'props' });
    doc.walls.push({ id: 'w1', points: [{ x: 6, y: 1 }, { x: 6, y: 6 }], kinds: ['wall'] });
    app.setDoc(doc);
  });
  await resetView(page);
}

const state = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app;
  return { layer: app.layerId as string, selected: [...app.selected()] as string[], notice: app.notice as string | null };
});

test('selecting an item selects its layer', async ({ page }) => {
  await layeredMap(page);
  expect((await state(page)).layer).toBe('objects');
  await clickMap(page, 2.5, 2.5);
  expect(await state(page)).toMatchObject({ layer: 'props', selected: ['crate'] });
  await clickMap(page, 6, 3);
  expect(await state(page)).toMatchObject({ layer: 'walls', selected: ['w1'] });
});

test('the Paint tool selects the last paint layer, the Walls tool the walls layer', async ({ page }) => {
  await layeredMap(page);
  const layerAfter = (fn: string) => page.evaluate((src) => {
    const app = (window as any).__app;
    new Function('app', src)(app);
    return app.layerId as string;
  }, fn);
  expect(await layerAfter("app.setTool('brush')")).toBe('base');
  expect(await layerAfter("app.selectLayer('floor')")).toBe('floor');
  expect(await layerAfter("app.setTool('wall')")).toBe('walls');
  expect(await layerAfter("app.setTool('light')")).toBe('lights');
  expect(await layerAfter("app.setTool('brush')")).toBe('floor');
  expect(await page.evaluate(() => (window as any).__app.layerTarget('objects').id)).toBe('objects');
});

test('the marked layer is the one the tool works on; Rooms still floors the paint layer used last', async ({ page }) => {
  await layeredMap(page);
  const after = (tool: string) => page.evaluate((t) => { const app = (window as any).__app; app.setTool(t); return app.layerId as string; }, tool);
  await page.evaluate(() => (window as any).__app.selectLayer('floor'));
  await page.evaluate(() => (window as any).__app.selectLayer('props'));
  expect(await after('room')).toBe('walls');
  expect(await page.evaluate(() => (window as any).__app.layerTarget('paint').id)).toBe('floor');
  expect(await after('scatter')).toBe('props');
  expect(await after('room')).toBe('walls');
  expect(await after('path')).toBe('props');
  // Select has no layer of its own.
  await after('room');
  expect(await after('select')).toBe('walls');
  const grid = await page.evaluate(() => {
    const app = (window as any).__app;
    app.setTool('room');
    app.tools.room.floor = 'starter:flagstone';
    const p = (x: number, y: number) => ({ grid: { x, y }, screen: { x: x * 70, y: y * 70 }, shift: false, alt: false, mod: false, button: 0 });
    app.tools.room.onPointerDown(p(2.5, 4.5)); app.tools.room.onPointerMove(p(3.5, 5.5)); app.tools.room.onPointerUp(p(3.5, 5.5));
    return app.doc.layers.map((l: any) => [l.id, !!l.ground?.slots.includes('starter:flagstone')]).filter((x: any) => x[1]).map((x: any) => x[0]);
  });
  expect(grid).toEqual(['floor']);
});

test('without an object layer, Scatter and Paths add none until one is needed', async ({ page }) => {
  await openApp(page);
  const got = await page.evaluate(() => {
    const app = (window as any).__app, doc = (window as any).__mapDoc.createMap({ width: 10, height: 8 });
    doc.layers = doc.layers.filter((l: any) => l.kind !== 'objects');
    app.setDoc(doc);
    app.setTool('scatter'); const a = app.layerId;
    app.setTool('path');
    return [a, app.layerId, app.doc.layers.map((l: any) => l.kind), app.history.canUndo()];
  });
  expect(got).toEqual([got[0], got[0], ['paint', 'lights', 'walls', 'roofs'], false]);
});

test('deleting the selected layer selects the one below', async ({ page }) => {
  await layeredMap(page);
  const after = await page.evaluate(() => {
    const app = (window as any).__app;
    const { deleteLayer } = (window as any).__layerCommands;
    app.selectLayer('props');
    app.history.apply(deleteLayer('props'));
    const deleted = app.layerId;
    app.undo();
    return { deleted, restored: app.doc.layers.map((l: any) => l.id), crate: app.doc.objects.length };
  });
  expect(after).toEqual({ deleted: 'objects', restored: ['base', 'floor', 'objects', 'props', 'lights', 'walls', 'roofs'], crate: 1 });
});

test('tools never target a deleted layer', async ({ page }) => {
  await layeredMap(page);
  const r = await page.evaluate(() => {
    const app = (window as any).__app;
    const { deleteLayer } = (window as any).__layerCommands;
    app.setTool('brush');
    app.selectLayer('floor');
    app.selectLayer('props');
    app.history.apply(deleteLayer('floor'));
    return { target: app.layerTarget('paint').id };
  });
  expect(r.target).toBe('base');
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[2] = 'starter:dirt';
    app.setTool('brush');
    app.tools.brush.mode = 'squares';
    app.tools.brush.shape = 'pencil';
    app.tools.brush.slot = 2;
  });
  await clickMap(page, 4.5, 4.5);
  const painted = await page.evaluate(() => {
    const app = (window as any).__app;
    return { layer: app.layerId, brush: app.tools.brush.layerId, w: app.doc.layers[0].ground.weights[0][((4 * 16 + 8) * 160 + 4 * 16 + 8) * 4 + 2] };
  });
  expect(painted).toEqual({ layer: 'base', brush: 'base', w: 255 });
  // Undo the stroke, then the delete: the floor layer is back, and nothing points at a missing id.
  const back = await page.evaluate(() => {
    const app = (window as any).__app;
    app.undo(); app.undo();
    return app.doc.layers.map((l: any) => l.id);
  });
  expect(back).toContain('floor');
});

test('hiding a layer drops its items from the selection', async ({ page }) => {
  await layeredMap(page);
  await clickMap(page, 2.5, 2.5);
  expect((await state(page)).selected).toEqual(['crate']);
  const r = await page.evaluate(() => {
    const app = (window as any).__app;
    const { setLayerHidden, setLayerLocked } = (window as any).__layerCommands;
    app.history.apply(setLayerHidden('props', true));
    const hidden = [...app.selected()];
    app.undo();
    app.select(['crate', 'w1']);
    app.history.apply(setLayerLocked('props', true));
    const locked = [...app.selected()];
    app.select(['crate']); // straight from a stale list: the tools still leave it alone
    return { hidden, locked };
  });
  expect(r).toEqual({ hidden: [], locked: ['w1'] });
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('a locked layer gives a notice', async ({ page }) => {
  await layeredMap(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.find((l: any) => l.id === 'walls').locked = true;
    app.setTool('wall');
  });
  await clickMap(page, 1, 1);
  expect((await state(page)).notice).toBe('Walls is locked');
});

test('setDoc resets the selected layer', async ({ page }) => {
  await layeredMap(page);
  const r = await page.evaluate(() => {
    const app = (window as any).__app;
    app.selectLayer('floor');
    app.selectLayer('props');
    app.setDoc((window as any).__mapDoc.createMap({ width: 6, height: 6 }));
    return { layer: app.layerId, paint: app.layerTarget('paint').id, objects: app.layerTarget('objects').id };
  });
  expect(r).toEqual({ layer: 'objects', paint: 'base', objects: 'objects' });
});

test("picking something only the GM sees doesn't put what comes next there; choosing its layer does", async ({ page }) => {
  await openApp(page);
  const chosen = () => page.evaluate(() => (window as any).__app.layerId);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    app.doc.objects.push({ id: 'trap', asset: 'starter:trapdoor', pos: { x: 5.5, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 9, layer: 'gm' });
    app.refresh();
    app.select(['trap']);
  });
  expect(await chosen()).toBe('objects');
  await page.evaluate(() => { const app = (window as any).__app; app.selectLayer('gm'); app.select(['trap']); });
  expect(await chosen()).toBe('gm');
});
