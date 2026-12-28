import { expect, test, type Page } from '@playwright/test';
import { addSolidGrounds, openApp, pixelAtGrid, resetView } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function click(page: Page, gx: number, gy: number) {
  const p = await at(page, gx, gy);
  await page.mouse.click(p.x, p.y);
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}
const roomWalls = (page: Page) => page.evaluate(() => (window as any).__app.doc.walls.filter((w: any) => w.room).length);
const sum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;

test('dragging a box with the Rooms tool makes a floored, walled room that exports to Roll20', async ({ page }) => {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.tools.room.floor = 'user:cobblestone';
    app.refresh();
  });
  await resetView(page);
  const before = await pixelAtGrid(page, 4, 3.5);
  await page.keyboard.press('o');
  await drag(page, [2.5, 2.5], [5.5, 4.5]);
  expect(await roomWalls(page)).toBe(4);
  await resetView(page);
  const after = await pixelAtGrid(page, 4, 3.5);
  expect(Math.abs(sum(after) - sum(before))).toBeGreaterThan(20);
  const runs = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    return JSON.parse(new TextDecoder().decode(r.data)).line_of_sight;
  });
  expect(runs).toHaveLength(4);
});

test('a box dragged from grid corner to grid corner says 6 × 4 and is 6 × 4, as a room and as paint', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  const at = (x: number, y: number) => page.evaluate(([x, y]) => { const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect(); return [r.left + s.x, r.top + s.y] as const; }, [x, y]);
  for (const tool of ['room', 'brush']) {
    await page.click(`[data-tool="${tool}"]`);
    if (tool === 'brush') { await page.click('[data-square-shape="rect"]'); await page.locator('aside.library [data-asset="starter:dirt"]').click(); }
    await page.mouse.move(...await at(4, 4));
    await page.mouse.down();
    await page.mouse.move(...await at(7, 7), { steps: 3 });
    await page.mouse.move(...await at(10, 8));
    await expect.poll(() => page.evaluate(() => document.querySelector('.preview-label')?.textContent)).toBe('6 × 4');
    await page.mouse.up();
  }
  const got = await page.evaluate(() => { const { doc } = (window as any).__app, all = [...doc.rooms.ids].flatMap((v: number, i: number) => (v ? [[i % doc.width, Math.floor(i / doc.width)]] : [])); return [all.length, all[0], all.at(-1)]; });
  expect(got).toEqual([24, [4, 4], [9, 7]]);
});

test('a corridor across two rooms keeps the door between them', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="room"]');
  await drag(page, [2.5, 2.5], [4.5, 4.5]);
  await drag(page, [5.5, 2.5], [7.5, 4.5]);
  await page.click('[data-tool="wall"]');
  await page.click('[data-kind="door"]');
  await click(page, 5, 2.5);
  expect(await page.evaluate(() => (window as any).__app.doc.walls.some((w: any) => w.kinds.includes('door')))).toBe(true);
  const doorSegments = () => page.evaluate(() => JSON.stringify((window as any).__app.doc.walls.flatMap((w: any) => w.kinds.flatMap((k: string, i: number) => (k === 'door' ? [[w.points[i], w.points[i + 1]]] : [])))));
  const doorBefore = await doorSegments();
  await page.click('[data-tool="room"]');
  await drag(page, [3.5, 4.5], [6.5, 4.5]);
  expect(await page.evaluate(() => (window as any).__app.doc.walls.some((w: any) => w.kinds.includes('door')))).toBe(true);
  expect(await doorSegments()).toBe(doorBefore);
});

test('shape mode and undo', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="room"]');
  await page.click('[data-room-shape="shape"]');
  for (const [x, y] of [[2, 2], [6, 2], [6, 4], [4, 4], [4, 6], [2, 6]]) await click(page, x, y);
  await page.keyboard.press('Enter');
  expect(await roomWalls(page)).toBe(6);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await roomWalls(page)).toBe(0);
});

test('the panel offers floors and warns when slots are full', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="room"]');
  await expect(page.locator('[data-room-floor]')).toHaveValue('starter:flagstone');
  await page.evaluate(() => {
    const app = (window as any).__app;
    ['grass', 'dirt', 'cobblestone', 'wood-planks', 'sand', 'water', 'cave-rock', 'mud'].forEach((k, i) => (app.doc.layers[0].ground.slots[i] = `starter:${k}`));
    app.refresh();
  });
  await page.selectOption('[data-room-floor]', { label: 'Snow' });
  await expect(page.locator('p.warning')).toContainText("already has 8 textures");
  await drag(page, [2.5, 2.5], [4.5, 4.5]);
  await expect(page.locator('p.warning')).toContainText("already has 8 textures");
  await page.selectOption('[data-room-floor]', '');
  await expect(page.locator('p.warning')).toHaveCount(0);
});

for (const k of ['r', 'ControlOrMeta+x']) test(`${k} while a room is dragged out leaves a picked wall alone, and the new room has all its walls`, async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.keyboard.press('o');
  await drag(page, [2.5, 2.5], [5.5, 7.5]);
  const east = await page.evaluate(() => {
    const app = (window as any).__app, w = app.doc.walls.find((w: any) => w.points.every((p: any) => p.x === 6));
    app.select([w.id]);
    return JSON.stringify(w.points);
  });
  const a = await at(page, 9.5, 2.5), mid = await at(page, 8, 5), b = await at(page, 6.4, 7.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y, { steps: 4 });
  await page.keyboard.press(k);
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => JSON.stringify((window as any).__app.doc.walls.find((w: any) => w.points.every((p: any) => p.x === 6))?.points))).toBe(east);
  // The two rooms share the picked wall, so the second one adds three.
  expect(await roomWalls(page)).toBe(7);
});
