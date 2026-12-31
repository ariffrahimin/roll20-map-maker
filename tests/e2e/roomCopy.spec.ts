import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, addSolidGrounds, decodePng, frames, menuAction, openApp, pushForest } from './helpers';

const SQUARE = 35;
async function screen(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function hover(page: Page, gx: number, gy: number) { const p = await screen(page, gx, gy); await page.mouse.move(p.x, p.y); }
async function click(page: Page, gx: number, gy: number) { await hover(page, gx, gy); await page.mouse.down(); await page.mouse.up(); }
async function box(page: Page, from: [number, number], to: [number, number]) {
  await hover(page, ...from); await page.mouse.down();
  const b = await screen(page, ...to);
  await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
}
const notice = (page: Page): Promise<string | null> => page.evaluate(() => (window as any).__app.notice);
const waiting = (page: Page) => page.locator('[data-set-down]').count().then((n) => n === 1);
/** What the map holds, and whether there is something to undo. */
const state = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, d = app.doc;
  return JSON.stringify({ walls: d.walls, objects: d.objects, lights: d.lights, rooms: d.rooms && { ids: [...d.rooms.ids], roofs: [...(d.rooms.roofs ?? [])] },
    ground: d.layers[0].ground.slots, paint: d.layers[0].ground.weights[0].reduce((a: number, b: number, i: number) => (a * 31 + b * (i % 7)) % 1e9, 7), undo: app.history.canUndo() });
});
const facts = (page: Page) => page.evaluate(() => {
  const d = (window as any).__app.doc, first = d.rooms ? [...d.rooms.ids].findIndex((i: number) => i) : -1;
  return {
    // In squares: a wall with a door may be stored as one wall or several.
    walls: d.walls.reduce((sum: number, w: any) => sum + w.points.slice(1).reduce((s: number, p: any, i: number) => s + Math.hypot(p.x - w.points[i].x, p.y - w.points[i].y), 0), 0), objects: d.objects.length, doors: d.walls.flatMap((w: any) => w.kinds).filter((k: string) => k === 'door').length,
    squares: d.rooms ? [...d.rooms.ids].filter((i: number) => i).length : 0, roofed: [...(d.rooms?.roofs ?? [])].filter((i: number) => i).length,
    corner: first < 0 ? null : [first % d.width, Math.floor(first / d.width)],
  };
});
const setLayer = (page: Page, kind: string, patch: object) => page.evaluate(([kind, patch]) => {
  const app = (window as any).__app;
  Object.assign(app.doc.layers.find((l: any) => l.kind === kind), patch);
  app.refresh();
}, [kind, patch] as const);
const view = (page: Page) => page.evaluate(async (zoom) => {
  const app = (window as any).__app;
  app.renderer.viewport.zoom = zoom; app.renderer.viewport.offset = { x: 0, y: 0 };
  app.renderer.refresh();
  await app.renderer.settled();
}, SQUARE / 70);

/** A 22x20 map with a two-room house at (2, 2) to (10, 6): wood and stone floors, thatch, two doors, a table, a bed and a lamp. The roof starts hidden. */
async function village(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ name: 'First', width: 22, height: 20 }));
    const e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    const room = (floor: string, x0: number, x1: number) => {
      const t = app.tools.room;
      Object.assign(t, { floor, roof: 'thatch' });
      t.onPointerDown(e(x0 + 0.5, 2.5)); t.onPointerMove(e(x1 + 0.5, 6.5)); t.onPointerUp(e(x1 + 0.5, 6.5));
    };
    room('starter:wood-planks', 2, 6); room('starter:flagstone', 7, 10);
    app.tools.wall.kind = 'door';
    for (const [x, y] of [[7, 4.5], [4.5, 7]]) { app.tools.wall.onPointerDown(e(x, y)); app.tools.wall.onPointerUp(e(x, y)); }
    const put = (id: string, x: number, y: number) => app.doc.objects.push({ id, asset: `starter:${id}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: app.doc.objects.length });
    put('table', 4, 4); put('bed', 9, 4);
    app.doc.lights.push({ id: 'lamp', pos: { x: 5.5, y: 3.5 }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.history.clear?.();
    app.setTool('select');
  });
  await setLayer(page, 'roofs', { hidden: true });
  await view(page);
}
const HOUSE: [[number, number], [number, number]] = [[1.5, 1.5], [11.6, 7.6]];
async function copyHouse(page: Page) { await box(page, ...HOUSE); await page.keyboard.press('Control+c'); }
/** The 10x6 squares around a house whose corner is at (x, y), as the screen shows them. */
async function picture(page: Page, x: number, y: number) {
  await page.evaluate(() => (window as any).__app.select([]));
  await page.mouse.move(5, 5);
  await frames(page);
  const p = await screen(page, x - 0.5, y - 0.5);
  return decodePng(await page.screenshot({ clip: { x: p.x, y: p.y, width: 10 * SQUARE, height: 6 * SQUARE } }));
}
/** How far the average colours of two pictures are apart in the square where they differ most. The stones and straw of walls and roofs lie differently at every place, so single pixels don't tell. */
function apart(a: Awaited<ReturnType<typeof picture>>, b: Awaited<ReturnType<typeof picture>>): number {
  const sums = new Map<number, number[]>();
  for (let i = 0; i < a.data.length; i++) {
    if (i % 4 === 3) continue;
    const p = i >> 2, square = Math.floor(p / a.width / SQUARE) * 100 + Math.floor((p % a.width) / SQUARE);
    const s = sums.get(square) ?? sums.set(square, [0, 0, 0]).get(square)!;
    s[i % 4] += a.data[i] - b.data[i];
  }
  return Math.max(...[...sums.values()].flat().map((d) => Math.abs(d) / SQUARE ** 2));
}

test('a copied house waits for a click, then stands there exactly as the original does', async ({ page }) => {
  await village(page);
  // Plain colours, as a texture looks different from square to square.
  await addSolidGrounds(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers[0].ground.slots.splice(0, 3, 'user:grass', 'user:dirt', 'user:cobblestone'); app.markGroundDirty(); });
  await view(page);
  await copyHouse(page);
  const before = await state(page), was = await facts(page);
  expect(was).toMatchObject({ doors: 2, squares: 45, roofed: 45, corner: [2, 2] });
  await hover(page, 6.5, 14);
  const bare = await page.screenshot();
  await page.keyboard.press('Control+v');
  expect(await waiting(page)).toBe(true);
  await hover(page, 6.5, 12.6);
  await frames(page);
  expect((await page.screenshot()).equals(bare)).toBe(false);
  expect(await state(page)).toBe(before);
  await click(page, 6.5, 12.6);
  expect(await waiting(page)).toBe(false);
  expect(await facts(page)).toEqual({ ...was, walls: was.walls * 2, objects: 4, doors: 4, squares: 90, roofed: 90 });
  expect(await page.evaluate(() => (window as any).__app.doc.objects[2].pos)).toEqual({ x: 4, y: 12 });
  expect(apart(await picture(page, 2, 2), await picture(page, 2, 10))).toBeLessThan(12);
  await setLayer(page, 'roofs', { hidden: false });
  const roofed = await picture(page, 2, 10);
  expect(apart(await picture(page, 2, 2), roofed)).toBeLessThan(12);
  await setLayer(page, 'roofs', { hidden: true });
  expect(apart(await picture(page, 2, 10), roofed)).toBeGreaterThan(40);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toBe(before);
});

test('Esc, another tool, undo and another map drop the outline; a save keeps it', async ({ page }) => {
  await village(page);
  await copyHouse(page);
  const before = await state(page), up = async () => { await hover(page, 8, 13); await page.keyboard.press('Control+v'); expect(await waiting(page)).toBe(true); };
  for (const k of ['Escape', 'Control+z', 'v', 'b']) {
    await up();
    await page.keyboard.press(k);
    expect(await waiting(page), k).toBe(false);
    expect(await state(page), k).toBe(before);
  }
  await page.keyboard.press('v');
  await up();
  await page.locator('[data-tab="object"] .asset-tile').first().click();
  expect(await waiting(page)).toBe(false);
  await page.keyboard.press('v');
  await up();
  await page.evaluate(() => (window as any).__app.finishPending());
  expect(await waiting(page)).toBe(true);
  const first = await page.evaluate(() => {
    const s = (window as any).__shell.actions.session, first = s.activeId;
    s.addMap((window as any).__mapDoc.createMap({ name: 'Second', width: 20, height: 20 }));
    return first;
  });
  expect(await waiting(page)).toBe(false);
  await hover(page, 5, 5); await page.mouse.down(); await page.mouse.up();
  expect((await facts(page)).walls).toBe(0);
  await page.evaluate((id) => (window as any).__shell.actions.switchMap(id), first);
  await actionsIdle(page);
  expect(await state(page)).toBe(before);
});

test('a box inside the house copies the furniture only, at once', async ({ page }) => {
  await village(page);
  await box(page, [2.3, 2.3], [6.7, 6.7]);
  await page.keyboard.press('Control+c');
  await hover(page, 8, 13);
  await page.keyboard.press('Control+v');
  expect(await waiting(page)).toBe(false);
  expect(await facts(page)).toMatchObject({ objects: 3, squares: 45 });
});

test('cut on one map and set down on another', async ({ page }) => {
  await village(page);
  await box(page, ...HOUSE);
  const before = await state(page), was = await facts(page);
  await page.keyboard.press('Control+x');
  expect(await facts(page)).toMatchObject({ walls: 0, objects: 0, squares: 0, roofed: 0 });
  await page.evaluate(() => {
    const w = window as any;
    w.__first = w.__shell.actions.session.activeId;
    w.__shell.actions.session.addMap(w.__mapDoc.createMap({ name: 'Second', width: 20, height: 20, baseTexture: 'starter:sand' }));
  });
  await view(page);
  await hover(page, 10, 10);
  await page.keyboard.press('Control+v');
  await click(page, 10, 10);
  expect(await facts(page)).toEqual({ ...was, corner: [6, 8] });
  const slots = await page.evaluate(() => (window as any).__app.doc.layers[0].ground.slots.filter(Boolean));
  expect(slots).toEqual(['starter:sand', 'starter:wood-planks', 'starter:flagstone']);
  await page.evaluate(() => (window as any).__shell.actions.switchMap((window as any).__first));
  await actionsIdle(page);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toBe(before);
});

test('Duplicate from the menu waits in the middle of the view, then follows the pointer', async ({ page }) => {
  await village(page);
  await box(page, ...HOUSE);
  await menuAction(page, 'duplicate');
  expect(await waiting(page)).toBe(true);
  const at = () => page.evaluate(() => { const p = (window as any).__app.renderer.inHand.position; return [p.x, p.y]; });
  const mid = await page.evaluate(() => {
    const app = (window as any).__app, { width, height } = app.renderer.screenSize, p = app.renderer.viewport.screenToGrid({ x: width / 2, y: height / 2 });
    return [Math.min(p.x, 22) - 6.5, Math.min(p.y, 20) - 4.5];
  });
  const [x, y] = await at();
  expect(Math.abs(x - mid[0])).toBeLessThanOrEqual(5);
  expect(Math.abs(y - mid[1])).toBeLessThanOrEqual(3);
  await hover(page, 6.6, 13.4);
  expect(await at()).toEqual([0, 9]);
  await page.mouse.wheel(0, 200);
  await page.keyboard.press('Escape');
  expect((await facts(page)).squares).toBe(45);
  expect(await page.evaluate(() => (window as any).__app.canPaste())).toBe(false);
});

test('a hidden roof comes along and the notice says it is hidden; a locked one refuses', async ({ page }) => {
  await village(page);
  await copyHouse(page);
  await hover(page, 6.5, 12.5);
  await page.keyboard.press('Control+v');
  await click(page, 6.5, 12.5);
  expect(await notice(page)).toBe('Roofs is hidden');
  expect((await facts(page)).roofed).toBe(90);
  await setLayer(page, 'roofs', { hidden: false, locked: true });
  await hover(page, 16.5, 12.5);
  await page.keyboard.press('Control+v');
  expect(await waiting(page)).toBe(false);
  expect(await notice(page)).toBe('Roofs is locked');
});

test('the copy exports its walls and doors to Roll20', async ({ page }) => {
  await village(page);
  const uvtt = () => page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    const u = JSON.parse(new TextDecoder().decode(r.data));
    return { los: u.line_of_sight, doors: u.portals.length, lights: u.lights.length };
  });
  const one = await uvtt();
  await copyHouse(page);
  await hover(page, 6.5, 12.5);
  await page.keyboard.press('Control+v');
  await click(page, 6.5, 12.5);
  const two = await uvtt();
  expect(two.los).toHaveLength(one.los.length * 2);
  expect([two.doors, two.lights]).toEqual([one.doors * 2, one.lights * 2]);
});

test('one room of two is cut: the wall it shared stays, and is not left picked for the next Delete', async ({ page }) => {
  await village(page);
  await box(page, [1.4, 1.4], [7.4, 7.4]);
  await page.keyboard.press('Control+x');
  expect(await facts(page)).toMatchObject({ squares: 20, walls: 18 });
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);
  await page.keyboard.press('Delete');
  expect(await facts(page)).toMatchObject({ squares: 20, walls: 18 });
});

test('a house takes the rubble in it along: copied, duplicated and dragged', async ({ page }) => {
  await village(page);
  // Over most of the right-hand room, without a road or wall in it.
  await pushForest(page, 'rubble', 7, 2, 11, 7);
  await pushForest(page, 'woods', 14, 2, 18, 6);
  const areas = () => page.evaluate(() => {
    const app = (window as any).__app, cols = app.doc.width * 8;
    return app.doc.scatter.map((a: { id: string; mask: Uint8Array }) => {
      const first = a.mask.indexOf(1), x = [...a.mask.keys()].filter((k) => a.mask[k]).reduce((m, k) => Math.min(m, k % cols), cols) / 8, y = Math.floor(first / cols) / 8;
      return { at: [x, y], trees: app.renderer.scatter.instancesOf(a.id).map((i: any) => `${i.asset} ${(i.pos.x - x).toFixed(4)} ${(i.pos.y - y).toFixed(4)}`).sort() };
    });
  });
  const [own, woods] = await areas();
  expect(own.trees.length).toBeGreaterThan(5);
  await copyHouse(page);
  await page.keyboard.press('Control+v');
  await click(page, 7, 14);
  let all = await areas();
  const from = (await facts(page)).corner!;
  expect(all).toHaveLength(3);
  expect(from).toEqual([2, 2]);
  expect(all[2].at[1]).toBeGreaterThan(7);
  expect(all[2].trees).toEqual(own.trees);
  expect(all.slice(0, 2)).toEqual([own, woods]);
  // Nothing about scatter areas.
  expect(await notice(page)).toBe('Roofs is hidden');
  await page.keyboard.press('Control+z');
  expect(await areas()).toEqual([own, woods]);

  // The house itself, dragged by its floor.
  await box(page, ...HOUSE);
  await box(page, [3.5, 5.5], [5.5, 12.5]);
  all = await areas();
  expect(all).toEqual([{ at: [9, 9], trees: own.trees }, woods]);
  await page.keyboard.press('Control+z');
  expect(await areas()).toEqual([own, woods]);
});
