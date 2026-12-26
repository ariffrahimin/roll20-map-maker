import { expect, test, type Page } from '@playwright/test';
import { frames, openApp } from './helpers';

const LABEL = '.preview-label';

async function go(page: Page, x: number, y: number, steps = 6) {
  const p = await page.evaluate(([x, y]) => {
    const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [x, y]);
  await page.mouse.move(p.x, p.y, { steps });
}
async function click(page: Page, x: number, y: number) {
  await go(page, x, y);
  await page.mouse.down();
  await page.mouse.up();
}
/** A 16x12 map, and the view so that a square is 70 pixels times `zoom`. */
async function blank(page: Page, zoom = 0.7) {
  await openApp(page);
  await page.evaluate(async (zoom) => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 16, height: 12 }));
    app.renderer.viewport.setView({ zoom, offset: { x: 20, y: 20 } });
    await app.renderer.settled();
  }, zoom);
}
const state = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, d = app.doc, ids: number[] = d.rooms ? [...d.rooms.ids] : [];
  const box = (id: number) => { const at = ids.flatMap((v, i) => (v === id ? [[i % d.width, Math.floor(i / d.width)]] : [])), xs = at.map((p) => p[0]), ys = at.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  return {
    rooms: [...new Set(ids.filter((v) => v))].sort().map(box),
    openings: d.walls.flatMap((w: any) => w.kinds.flatMap((k: string, i: number) => (k === 'wall' ? [] : [[k, (w.points[i].x + w.points[i + 1].x) / 2, (w.points[i].y + w.points[i + 1].y) / 2]]))),
    selected: app.selected(),
  };
});
/** What is drawn under the pointer: the wall or door, the dot, the box. */
const shown = (page: Page) => page.evaluate(() => {
  const r = (window as any).__app.renderer;
  return { wall: r.preview && [r.preview.kind, ...r.preview.points.map((p: any) => `${p.x},${p.y}`)].join(' '), dot: r.previewDotAt && `${r.previewDotAt.x},${r.previewDotAt.y}`, box: r.previewRectShape };
});
const nothing = { wall: null, dot: null, box: null };
const walls = (page: Page) => page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => w.points.map((p: any) => `${p.x},${p.y}`).join(' ')));
const bothThemes = async (page: Page, shoot: (theme: string) => Promise<unknown>) => {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => (window as any).__theme.set(t), theme);
    await frames(page);
    await shoot(theme);
  }
};

test('two rooms drawn side by side with sloppy starts are neighbours, and a door goes between them', async ({ page }, info) => {
  await blank(page);
  const label = page.locator(LABEL);
  await page.keyboard.press('o');
  await go(page, 2.3, 2.4);
  await page.mouse.down();
  await expect(label).toBeHidden();
  await go(page, 6.8, 6.7);
  await expect(label).toHaveText('5 × 5');
  await page.mouse.up();
  await expect(label).toBeHidden();
  // From just inside the first room's wall, from a little above its top to a little above its bottom.
  await go(page, 6.75, 1.7);
  await page.mouse.down();
  await go(page, 10.6, 6.8);
  await expect(label).toHaveText('4 × 5');
  expect((await shown(page)).box).toEqual({ x: 7, y: 2, w: 4, h: 5 });
  await bothThemes(page, (theme) => page.screenshot({ path: info.outputPath(`room-${theme}.png`) }));
  await page.mouse.up();
  expect((await state(page)).rooms).toEqual([[2, 2, 6, 6], [7, 2, 10, 6]]);

  await page.keyboard.press('w');
  await page.click('[data-kind="door"]');
  await expect(page.locator('aside.properties')).toContainText('Click a wall to put a door in it.');
  await go(page, 7.15, 4.3);
  expect(await shown(page)).toEqual({ wall: 'door 7,4 7,5', dot: null, box: null });
  await bothThemes(page, (theme) => page.screenshot({ path: info.outputPath(`door-${theme}.png`) }));
  await click(page, 7.15, 4.3);
  const now = await state(page);
  expect(now.openings).toEqual([['door', 7, 4.5]]);
  expect(now.selected).toHaveLength(1);
  await expect(page.locator('aside.properties').getByRole('heading', { name: 'Door', exact: true })).toBeVisible();
  expect((await shown(page)).wall).toBeNull();
  for (const kind of ['window', 'opening']) {
    await page.click(`[data-kind="${kind}"]`);
    await go(page, 4.5, 2.1);
    expect((await shown(page)).wall).toBe(`${kind} 4,2 5,2`);
    await bothThemes(page, (theme) => page.screenshot({ path: info.outputPath(`${kind}-${theme}.png`) }));
  }
  // On the grass it says what to do; with Wall chosen the door closes.
  await click(page, 13, 9);
  await expect(page.locator('footer.status-bar span.status-notice')).toHaveText('Click a wall to make an opening');
  await page.click('[data-kind="wall"]');
  await go(page, 7.1, 4.5);
  expect(await shown(page)).toEqual({ wall: 'wall 7,4 7,5', dot: null, box: null });
  await bothThemes(page, (theme) => page.screenshot({ path: info.outputPath(`close-${theme}.png`) }));
  await click(page, 7.1, 4.5);
  expect((await state(page)).openings).toEqual([]);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(now);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual({ rooms: [], openings: [], selected: [] });
});

test('a click with the Rooms tool makes nothing', async ({ page }) => {
  await blank(page);
  await page.keyboard.press('o');
  await click(page, 4.5, 4.5);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
  await expect(page.locator(LABEL)).toBeHidden();
});

test('a dot shows where a wall’s point lands; Backspace and Undo take points back; the first point closes it', async ({ page }, info) => {
  await blank(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.lights.push({ id: 'l', pos: { x: 14, y: 10 }, radius: 3, color: '#ffffff', intensity: 1 }); app.refresh(); app.select(['l']); });
  await page.keyboard.press('w');
  await go(page, 2.4, 2.6);
  expect(await shown(page)).toEqual({ ...nothing, dot: '2,3' });
  await click(page, 2.4, 2.6);
  await click(page, 8.4, 2.7);
  await go(page, 8.3, 7.4);
  expect(await shown(page)).toEqual({ wall: 'wall 2,3 8,3 8,7', dot: '8,7', box: null });
  await bothThemes(page, (theme) => page.screenshot({ path: info.outputPath(`dot-${theme}.png`) }));
  await page.keyboard.press('Backspace');
  expect((await shown(page)).wall).toBe('wall 2,3 8,7');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Backspace');
  expect(await shown(page)).toEqual({ ...nothing, dot: '8,7' });
  expect(await page.evaluate(() => (window as any).__app.doc.lights.length)).toBe(1);
  for (const [x, y] of [[2, 3], [8, 3], [8, 7], [2, 7], [2.3, 2.8]]) await click(page, x, y);
  expect(await walls(page)).toEqual(['2,3 8,3 8,7 2,7 2,3']);
  await page.keyboard.press('Control+z');
  expect(await walls(page)).toEqual([]);
});

test('Undo takes back the last point of a road and of a room outline, and leaves the map alone until none is left', async ({ page }) => {
  await blank(page);
  await page.keyboard.press('o');
  await go(page, 1.5, 8.5);
  await page.mouse.down();
  await go(page, 3.5, 10.5);
  await page.mouse.up();
  await page.click('[data-room-shape="shape"]');
  for (const [x, y] of [[6, 2], [9, 2]]) await click(page, x, y);
  await page.keyboard.press('Control+z');
  expect((await shown(page)).wall).toBe('wall 6,2 9,2'); // the pointer still is by the corner taken back
  await page.keyboard.press('Control+z');
  expect(await shown(page)).toEqual(nothing);
  expect((await state(page)).rooms).toHaveLength(1);
  await page.keyboard.press('p');
  for (const [x, y] of [[6, 5], [9, 5]]) await click(page, x, y);
  const draft = () => page.evaluate(() => (window as any).__app.renderer.previewPath?.points.length ?? 0);
  expect(await draft()).toBe(3);
  await page.keyboard.press('Control+z');
  expect(await draft()).toBe(2);
  await page.keyboard.press('Control+z');
  expect(await draft()).toBe(0);
  expect((await state(page)).rooms).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect((await state(page)).rooms).toHaveLength(0);
});

test('what shows under the pointer goes with the pointer, another tool, map or size, a closed layer and Undo, and is in no export', async ({ page }) => {
  await blank(page);
  await page.keyboard.press('o');
  await go(page, 2.5, 2.5);
  await page.mouse.down();
  await go(page, 6.5, 6.5);
  await page.mouse.up();
  const picture = () => page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 35, format: 'png' });
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', r.data))).join();
  });
  const door = async () => { await page.click('[data-kind="door"]'); await go(page, 7, 4.5); expect((await shown(page)).wall).toBe('door 7,4 7,5'); };
  const dot = async () => { await page.click('[data-kind="wall"]'); await go(page, 9, 4); expect((await shown(page)).dot).toBe('9,4'); };
  await page.keyboard.press('w');
  await go(page, 40, 4);
  const plain = await picture();
  for (const show of [door, dot]) {
    await show();
    expect(await picture()).toBe(plain);
    await page.hover('footer.status-bar');
    expect(await shown(page)).toEqual(nothing);
    await show();
    await page.keyboard.press('v');
    expect(await shown(page)).toEqual(nothing);
    await page.keyboard.press('w');
    await show();
    await page.evaluate(() => { const app = (window as any).__app, v = app.currentView(); app.changeMapSize({ width: app.doc.width + 2, height: 12, keepX: 0, keepY: 0 }); app.renderer.viewport.setView(v); });
    expect(await shown(page)).toEqual(nothing);
    await page.evaluate(() => { const app = (window as any).__app, v = app.currentView(); app.undo(); app.renderer.viewport.setView(v); });
    const lock = (locked: boolean) => page.evaluate((locked) => { const app = (window as any).__app, w = app.doc.layers.find((l: any) => l.kind === 'walls'); if (locked) w.locked = true; else delete w.locked; }, locked);
    await lock(true);
    await go(page, 7, 4.4);
    expect(await shown(page)).toEqual(nothing);
    await lock(false);
  }
  await door();
  await page.keyboard.press('Control+z');
  expect(await shown(page)).toEqual(nothing);
  await page.keyboard.press('Control+y');
  await door();
  await page.evaluate(() => { const app = (window as any).__app; app.setDoc((window as any).__mapDoc.createMap({ width: 16, height: 12 })); });
  expect(await shown(page)).toEqual(nothing);
});

test('the door under the pointer is drawn anew only where it changes, and never the walls', async ({ page }) => {
  await blank(page);
  await page.keyboard.press('o');
  await go(page, 2.5, 2.5);
  await page.mouse.down();
  await go(page, 6.5, 6.5);
  await page.mouse.up();
  await page.keyboard.press('w');
  await page.click('[data-kind="door"]');
  await go(page, 7, 4.1);
  await page.evaluate(() => {
    const w = window as any, { renderer } = w.__app;
    w.__draws = { door: 0, walls: 0 };
    const clear = renderer.previewWall.clear.bind(renderer.previewWall), draw = renderer.walls.draw.bind(renderer.walls);
    renderer.previewWall.clear = () => { w.__draws.door++; return clear(); };
    renderer.walls.draw = (...a: unknown[]) => { w.__draws.walls++; draw(...a); };
  });
  const draws = () => page.evaluate(() => (window as any).__draws);
  await go(page, 7, 4.9, 12);
  expect(await draws()).toEqual({ door: 0, walls: 0 });
  await go(page, 7, 5.5);
  expect(await draws()).toEqual({ door: 1, walls: 0 });
});
