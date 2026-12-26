import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function drag(page: Page, from: [number, number], to: [number, number], end = true) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  if (end) await page.mouse.up();
}
const selected = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()].sort());

/** A walled room with a table, two chairs and a light in it. */
async function furnish(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const put = (id: string, asset: string, x: number, y: number) => app.doc.objects.push({ id, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: app.doc.objects.length });
    put('table', 'table', 6, 5); put('chair-1', 'chair', 5.6, 6.1); put('chair-2', 'chair', 6.4, 6.1); put('outside', 'crate', 12.5, 5.5);
    app.doc.lights.push({ id: 'lamp', pos: { x: 7.5, y: 4 }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.doc.walls.push({ id: 'room', points: [[3, 2], [10, 2], [10, 8], [3, 8], [3, 2]].map(([x, y]) => ({ x, y })), kinds: ['wall', 'wall', 'wall', 'wall'] });
    app.setTool('select');
    app.refresh();
  });
}

test('a box in a room picks the furniture, and dragging one piece moves it all', async ({ page }) => {
  await furnish(page);
  await drag(page, [3.5, 2.5], [9.5, 7.5]);
  expect(await selected(page)).toEqual(['chair-1', 'chair-2', 'lamp', 'table']);
  await expect(page.locator('[data-selection-summary]')).toHaveText('3 objects, 1 light');
  await drag(page, [6, 5], [7, 5.5]);
  const now = await page.evaluate(() => { const d = (window as any).__app.doc; return [...d.objects, ...d.lights].map((o: any) => [o.id, o.pos.x, o.pos.y]); });
  expect(now).toEqual([['table', 7, 5.5], ['chair-1', 6.6, 6.6], ['chair-2', 7.4, 6.6], ['outside', 12.5, 5.5], ['lamp', 8.5, 4.5]]);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await page.evaluate(() => (window as any).__app.doc.objects[1].pos)).toEqual({ x: 5.6, y: 6.1 });
});

test('Delete in the panel removes everything selected, in one step', async ({ page }) => {
  await furnish(page);
  await drag(page, [1, 1], [11, 9]);
  await expect(page.locator('aside.properties h2', { hasText: '5 things selected' })).toBeVisible();
  await expect(page.locator('[data-selection-summary]')).toHaveText('3 objects, 1 wall, 1 light');
  await page.locator('aside.properties [data-action="delete-selection"]').click();
  const left = () => page.evaluate(() => { const d = (window as any).__app.doc; return [d.objects.length, d.walls.length, d.lights.length]; });
  expect(await left()).toEqual([1, 0, 0]);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await left()).toEqual([4, 1, 1]);
});

test('Escape drops a box; Shift adds one', async ({ page }) => {
  await furnish(page);
  const o = await at(page, 12.5, 5.5);
  await page.mouse.click(o.x, o.y);
  await drag(page, [3.5, 2.5], [9.5, 7.5], false);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await selected(page)).toEqual(['outside']);
  await page.keyboard.down('Shift');
  await drag(page, [3.5, 5.6], [9.5, 7.5]);
  await page.keyboard.up('Shift');
  expect(await selected(page)).toEqual(['chair-1', 'chair-2', 'outside']);
});

/** Two rooms side by side, (3, 3) to (7, 7) and (7, 3) to (12, 7), with a table and a lamp in the left one and a chest in the right. */
async function house(page: Page) {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    app.setDoc(w.__mapDoc.createMap({ width: 24, height: 16 }));
    for (const [x0, x1] of [[3.5, 6.5], [7.5, 11.5]]) {
      Object.assign(t, { floor: 'starter:wood-planks', roof: null });
      t.onPointerDown(e(x0, 3.5)); t.onPointerMove(e(x1, 6.5)); t.onPointerUp(e(x1, 6.5));
    }
    const put = (id: string, asset: string, x: number, y: number) => app.doc.objects.push({ id, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 });
    put('table', 'table', 5, 4); put('chest', 'chest', 9.5, 4.5);
    app.doc.lights.push({ id: 'lamp', pos: { x: 6.5, y: 5.5 }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.setTool('select');
    app.refresh();
    await app.renderer.settled();
  });
}
const places = (page: Page) => page.evaluate(() => {
  const { doc: d } = (window as any).__app, on = (x: number, y: number) => d.rooms.ids[y * d.width + x];
  return { left: on(4, 5) > 0, right: on(9, 5) > 0, lower: on(4, 13) > 0, things: Object.fromEntries([...d.objects, ...d.lights].map((o: any) => [o.id, [o.pos.x, o.pos.y]])) };
});

test('a double-click on a floor picks the room, which then drags with its furniture; on the wall between, the side counts', async ({ page }) => {
  await house(page);
  const double = async (x: number, y: number) => { const p = await at(page, x, y); await page.mouse.dblclick(p.x, p.y); };
  const furniture = async () => (await selected(page)).filter((id) => ['table', 'chest', 'lamp'].includes(id));
  await double(7.15, 5.5);
  expect(await furniture()).toEqual(['chest']);
  await double(6.85, 5.5);
  expect(await furniture()).toEqual(['lamp', 'table']);
  await page.keyboard.press('Escape');

  // With the hand key held a click belongs to the map's view.
  await page.keyboard.down('Space');
  await double(4.5, 6.2);
  await page.keyboard.up('Space');
  expect(await selected(page)).toEqual([]);

  await double(4.5, 6.2);
  expect(await furniture()).toEqual(['lamp', 'table']);
  await drag(page, [4.5, 6.2], [4.5, 13.2]);
  expect(await places(page)).toEqual({ left: false, right: true, lower: true, things: { table: [5, 11], chest: [9.5, 4.5], lamp: [6.5, 12.5] } });
  await page.keyboard.press('Control+z');
  expect(await places(page)).toEqual({ left: true, right: true, lower: false, things: { table: [5, 4], chest: [9.5, 4.5], lamp: [6.5, 5.5] } });
});

test('a click and at once a drag is a box, though the page calls it a double-click', async ({ page }) => {
  await house(page);
  const a = await at(page, 8, 6.2), b = await at(page, 10.5, 3.5);
  await page.evaluate(() => { const w = window as any; w.doubles = 0; w.__app.renderer.canvas.addEventListener('dblclick', () => w.doubles++); });
  await page.mouse.click(a.x, a.y);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up({ clickCount: 2 });
  expect(await page.evaluate(() => (window as any).doubles)).toBe(1);
  expect(await selected(page)).toEqual(['chest']);
});

test('a box starts on a river, and three quick Alt-clicks go down through a pile', async ({ page }) => {
  await furnish(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.paths = [{ id: 'river', points: [{ x: 1, y: 11 }, { x: 16, y: 11 }], style: 'river', texture: 'starter:water', width: 3, edges: 0, bank: false }];
    app.doc.objects.push({ id: 'rug', asset: 'starter:round-rug', pos: { x: 6, y: 11 }, rotation: 0, scale: 1, flipX: false, z: 20 }, { id: 'crate', asset: 'starter:crate', pos: { x: 6, y: 11 }, rotation: 0, scale: 1, flipX: false, z: 21 });
    app.refresh();
  });
  await drag(page, [3, 10], [8, 12]);
  expect(await selected(page)).toEqual(['crate', 'rug']);
  const p = await at(page, 3, 11), q = await at(page, 6, 11);
  await page.mouse.click(p.x, p.y);
  expect(await selected(page)).toEqual(['river']);
  await drag(page, [3, 11], [3, 12]);
  expect(await page.evaluate(() => (window as any).__app.doc.paths[0].points)).toEqual([{ x: 1, y: 12 }, { x: 16, y: 12 }]);

  await page.evaluate(() => (window as any).__app.select([]));
  const got: string[][] = [];
  await page.keyboard.down('Alt');
  for (const clickCount of [1, 2, 3]) {
    await page.mouse.move(q.x, q.y);
    await page.mouse.down({ clickCount }); await page.mouse.up({ clickCount });
    got.push(await selected(page));
  }
  await page.keyboard.up('Alt');
  expect(got).toEqual([['rug'], ['river'], ['crate']]);
});
