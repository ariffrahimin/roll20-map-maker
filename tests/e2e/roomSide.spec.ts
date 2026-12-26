import { expect, test, type Page } from '@playwright/test';
import { addSolidGrounds, decodePng, frames, openApp } from './helpers';

const LABEL = '.preview-label';

/** Where a grid point is on the page. */
const at = (page: Page, gx: number, gy: number) => page.evaluate(([x, y]) => {
  const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [gx, gy]);
async function go(page: Page, gx: number, gy: number, steps = 8) {
  const p = await at(page, gx, gy);
  await page.mouse.move(p.x, p.y, { steps });
}
async function hold(page: Page, from: [number, number], to: [number, number]) {
  await go(page, ...from, 1);
  await page.mouse.down();
  await go(page, ...to);
  await frames(page);
}

/** A stone hall 5 wide and a wooden bedroom 4 wide, 5 deep, on grass: the wall between them is at x = 7. Select is chosen. */
async function twoRooms(page: Page, zoom = 1) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(async (zoom) => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 14, height: 10, baseTexture: 'user:grass' }));
    app.renderer.viewport.setView({ zoom, offset: { x: 10, y: 10 } });
    app.setTool('room');
    const t = app.activeTool, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0, shift: false, alt: false, mod: false });
    for (const [floor, x0, x1] of [['user:cobblestone', 2.5, 6.5], ['starter:wood-planks', 7.5, 10.5]]) {
      t.floor = floor;
      t.onPointerDown(e(x0 as number, 2.5)); t.onPointerMove(e(x1 as number, 6.5)); t.onPointerUp(e(x1 as number, 6.5));
    }
    app.setTool('select');
    app.select([]);
    await app.renderer.settled();
  }, zoom);
  await frames(page);
}
const state = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, d = app.doc, row = [...d.rooms.ids.slice(3 * d.width, 4 * d.width)];
  return { widths: [1, 2].map((room) => row.filter((n) => n === room).length), wall: d.walls.filter((w: any) => app.selected().includes(w.id)).map((w: any) => w.points.map((p: any) => p.x)), outline: app.renderer.copyOutline !== null, canUndo: app.history.canUndo() };
});
/** The colour in the middle of each square, from one picture. */
async function colours(page: Page, squares: [number, number][]) {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const spots = await Promise.all(squares.map(([x, y]) => at(page, x + 0.5, y + 0.5))), png = decodePng(await page.screenshot());
  return spots.map((p) => { const i = (Math.floor(p.y) * png.width + Math.floor(p.x)) * 4; return [...png.data.subarray(i, i + 3)]; });
}
const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

for (const zoom of [1, 0.4]) {
  test(`the wall between two rooms is dragged at ${zoom * 100} % zoom: both floors change, and the size shows on the way`, async ({ page }, info) => {
    await twoRooms(page, zoom);
    const label = page.locator(LABEL), before = await state(page);
    const [hall, bed] = await colours(page, [[5, 4], [8, 4]]);
    expect(apart(hall, bed)).toBeGreaterThan(30);
    await expect(label).toBeHidden();

    await hold(page, [7, 4.5], [9.2, 4.8]);
    await expect(label).toHaveText('7 × 5');
    const pointer = await at(page, 9.2, 4.8), box = (await label.boundingBox())!;
    expect(box.x - pointer.x).toBeGreaterThan(5);
    expect(box.x - pointer.x).toBeLessThan(30);
    expect(Math.abs(box.y - pointer.y)).toBeLessThan(30);
    expect(await state(page)).toEqual({ ...before, wall: [[7, 7]], outline: true });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => (window as any).__theme.set(t), theme);
      await frames(page);
      await page.screenshot({ path: info.outputPath(`drag-${zoom}-${theme}.png`) });
    }

    await page.mouse.up();
    await expect(label).toBeHidden();
    expect(await state(page)).toEqual({ widths: [7, 2], wall: [[9, 9]], outline: false, canUndo: true });
    const [grown, kept] = await colours(page, [[8, 4], [10, 4]]);
    expect(apart(grown, hall)).toBeLessThan(6);
    expect(apart(kept, hall)).toBeGreaterThan(30);

    await page.keyboard.press('Control+z');
    expect(await state(page)).toEqual({ ...before, wall: [[7, 7]] });
    expect(apart((await colours(page, [[8, 4]]))[0], bed)).toBeLessThan(6);
  });
}

test('the label stays by its point when the map is zoomed, and inside the view at its edge', async ({ page }) => {
  await twoRooms(page);
  const label = page.locator(LABEL);
  await hold(page, [7, 4.5], [8.2, 4.5]);
  const size = async () => { const b = (await label.boundingBox())!; return [b.width, b.height]; }, was = await size();
  await page.mouse.wheel(0, 300);
  await frames(page);
  const beside = async () => {
    const p = await page.evaluate(() => { const r = (window as any).__app.renderer, s = r.viewport.gridToScreen({ x: 8.2, y: 4.5 }), b = r.canvas.getBoundingClientRect(); return { x: b.left + s.x, y: b.top + s.y }; });
    const box = (await label.boundingBox())!;
    return [box.x - p.x, box.y - p.y].map(Math.abs);
  };
  expect(await page.evaluate(() => (window as any).__app.renderer.viewport.zoom)).not.toBe(1);
  expect(await size()).toEqual(was);
  for (const d of await beside()) expect(d).toBeLessThan(20);
  const stage = (await page.locator('main.stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width - 3, stage.y + stage.height - 3);
  const box = (await label.boundingBox())!;
  expect(box.x).toBeGreaterThan(stage.x);
  expect(box.x + box.width).toBeLessThan(stage.x + stage.width - 3);
  expect(box.y + box.height).toBeLessThan(stage.y + stage.height - 3);
  await page.keyboard.press('Escape');
  await expect(label).toBeHidden();
  await page.mouse.up();
  expect((await state(page)).widths).toEqual([5, 4]);
});

test('Undo, Save, another tool, another size and another map during the drag leave nothing behind', async ({ page }) => {
  await twoRooms(page);
  const label = page.locator(LABEL);
  const during = async (act: () => Promise<unknown>) => {
    await hold(page, [7, 4.5], [9.2, 4.5]);
    await expect(label).toBeVisible();
    await act();
    await expect(label).toBeHidden();
    const now = await state(page);
    await go(page, 10.3, 4.5);
    await page.mouse.up();
    expect(await state(page)).toEqual(now);
    await expect(label).toBeHidden();
    return [now.widths, now.outline];
  };
  // Undo lands it and takes it back.
  expect(await during(() => page.keyboard.press('Control+z'))).toEqual([[5, 4], false]);
  expect(await during(() => page.evaluate(() => (window as any).__app.finishPending()))).toEqual([[7, 2], false]);
  await page.keyboard.press('Control+z');
  expect(await during(() => page.keyboard.press('w'))).toEqual([[7, 2], false]);
  await page.evaluate(() => (window as any).__app.setTool('select'));
  await page.keyboard.press('Control+z');
  expect(await during(() => page.evaluate(() => {
    const app = (window as any).__app, view = app.currentView();
    app.changeMapSize({ width: 16, height: 10, keepX: 0, keepY: 0 });
    app.renderer.viewport.setView(view);
  }))).toEqual([[5, 4], false]);
  const other = await during(() => page.evaluate(() => {
    const w = window as any, app = w.__app;
    w.__first = app.doc;
    const next = w.__mapDoc.createMap({ width: 14, height: 10 });
    next.rooms = { ids: app.doc.rooms.ids.slice(0, 140).fill(0), h: new Uint8Array(154), v: new Uint8Array(150) };
    app.setDoc(next);
  }));
  expect(other).toEqual([[0, 0], false]);
  expect(await page.evaluate(() => { const w = window as any, d = w.__first; return [w.__app.doc.walls.length, [...d.rooms.ids.slice(3 * d.width, 4 * d.width)].filter((n) => n === 1).length]; })).toEqual([0, 5]);
});

test('the panel says that a room’s wall can be dragged', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('aside.properties')).toContainText("Drag a room's wall to make the room larger or smaller.");
});
