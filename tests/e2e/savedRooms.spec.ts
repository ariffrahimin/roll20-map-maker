import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGround, decodePng, frames, openApp, pixelsAtGrid, resetView, type RGB } from './helpers';

/** A 20 × 16 map with a 6 × 4 room at (3, 3), its floor red in the left half and blue in the right, under a thatched roof; everything picked. */
async function redBlueRoom(page: Page) {
  await openApp(page);
  await addSolidGround(page, 'user:red', '#d01010');
  await addSolidGround(page, 'user:blue', '#1010d0');
  await page.evaluate(() => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    app.setDoc(w.__mapDoc.createMap({ name: 'First', width: 20, height: 16 }));
    Object.assign(t, { floor: 'user:red', roof: 'thatch' });
    t.onPointerDown(e(3.5, 3.5)); t.onPointerMove(e(8.5, 6.5)); t.onPointerUp(e(8.5, 6.5));
    // The right half is painted over, as with Paint's Rectangle.
    const g = app.doc.layers[0].ground, red = g.slots.indexOf('user:red'), blue = g.slots.indexOf(null), mw = app.doc.width * 16;
    g.slots[blue] = 'user:blue';
    for (let y = 48; y < 112; y++) for (let x = 96; x < 144; x++) { const i = (y * mw + x) * 4; g.weights[red >> 2][i + (red & 3)] = 0; g.weights[blue >> 2][i + (blue & 3)] = 255; }
    app.markGroundDirty();
    app.refresh();
    app.select(app.doc.walls.map((x: any) => x.id));
  });
  await resetView(page);
  // The whole map is on the screen.
  await page.evaluate(() => { const r = (window as any).__app.renderer; r.viewport.fit((window as any).__app.doc, r.canvas.clientWidth, r.canvas.clientHeight); r.refresh(); });
}
const red = (c: RGB) => c.r > c.b + 40, blue = (c: RGB) => c.b > c.r + 40;

test("the browser keeps, lists and deletes the app's own files", async ({ page }) => {
  await openApp(page);
  const seen = await page.evaluate(async () => {
    const p = (window as any).__app.platform, one = new Uint8Array([1]);
    await p.appDataWrite('room-1', one);
    await p.appDataWrite('other', one);
    const before = await p.appDataList('room-');
    await p.appDataDelete('room-1');
    await p.appDataDelete('room-1');
    return { before, after: await p.appDataList('room-'), other: (await p.appDataRead('other'))?.length };
  });
  expect(seen).toEqual({ before: ['room-1'], after: [], other: 1 });
});

test("a room's picture shows it without its roof, and nothing beside it", async ({ page }) => {
  await redBlueRoom(page);
  const { b64, before, after } = await page.evaluate(async () => {
    const w = window as any, app = w.__app, r = w.__rooms;
    const state = () => JSON.stringify([app.doc.layers.map((l: any) => [l.id, l.hidden]), app.history.canUndo(), app.doc.walls]);
    const before = state(), map = r.mapOfClip(r.clipOfMap(app.doc), 'x', () => undefined), bytes = await r.drawRoom(app.renderer, map, app.library);
    const img = await createImageBitmap(new Blob([bytes])), c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return { b64: c.toDataURL('image/png').split(',')[1], before, after: state() };
  });
  expect(after).toBe(before);
  const png = decodePng(Buffer.from(b64, 'base64'));
  // 8 × 6 squares with the margin, 64 pixels each.
  expect([png.width, png.height]).toEqual([512, 384]);
  const at = (x: number, y: number) => { const i = (Math.floor(y * 64) * png.width + Math.floor(x * 64)) * 4; return { r: png.data[i], g: png.data[i + 1], b: png.data[i + 2], a: png.data[i + 3] }; };
  expect(at(0.2, 0.2).a).toBe(0);
  expect(at(7.8, 5.8).a).toBe(0);
  expect(red(at(2.5, 3)), JSON.stringify(at(2.5, 3))).toBe(true);
  expect(blue(at(5.5, 3)), JSON.stringify(at(5.5, 3))).toBe(true);
  expect(at(2.5, 3).a).toBe(255);
});

test('the picture in the hand lies on its outline, turned as it is', async ({ page }) => {
  await redBlueRoom(page);
  const empty = await pixelsAtGrid(page, [[14, 9], [16, 9]]);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, r = w.__rooms, clip = r.clipOfMap(r.mapOfClip(r.clipOfMap(app.doc), 'x', () => undefined));
    const map = clip.from, url = URL.createObjectURL(new Blob([await r.drawRoom(app.renderer, map, app.library)]));
    w.__show = async (ways: string[], d: { x: number; y: number }) => {
      const now = ways.reduce((c, way) => r.turnClip(c, way), clip);
      app.setPreviewCopy(r.outlineOf(now));
      app.setPreviewPicture({ url, w: map.width, h: map.height, turned: now.turned });
      app.movePreviewCopy(d);
      await app.renderer.settled();
      const b = now.rooms;
      return { x: b.x + d.x, y: b.y + d.y, w: b.w, h: b.h };
    };
  });
  const show = (ways: string[], d: { x: number; y: number }) => page.evaluate(([ways, d]) => (window as any).__show(ways, d), [ways, d] as const);
  /** The colours a little inside the four sides: left, right, top, bottom. */
  const sides = async (b: { x: number; y: number; w: number; h: number }) => {
    await frames(page);
    return pixelsAtGrid(page, [[b.x + 0.7, b.y + b.h / 2 + 0.3], [b.x + b.w - 0.7, b.y + b.h / 2 + 0.3], [b.x + b.w / 2 + 0.3, b.y + 0.7], [b.x + b.w / 2 + 0.3, b.y + b.h - 0.7]]);
  };
  let [l, r, t, b] = await sides(await show([], { x: 10, y: 7 }));
  expect([red(l), blue(r)], JSON.stringify([l, r])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['mirror'], { x: 9, y: 6 }));
  expect([blue(l), red(r)], JSON.stringify([l, r])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['right'], { x: 10, y: 5 }));
  expect([red(t), blue(b)], JSON.stringify([t, b])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['mirror', 'right'], { x: 10, y: 5 }));
  expect([blue(t), red(b)], JSON.stringify([t, b])).toEqual([true, true]);
  // Put away, also while its picture is still on its way.
  await page.evaluate(() => { const app = (window as any).__app; app.setPreviewCopy(null); app.setPreviewPicture(null); });
  await frames(page);
  expect(await pixelsAtGrid(page, [[14, 9], [16, 9]])).toEqual(empty);
  await page.evaluate(async () => {
    const w = window as any, late = w.__show([], { x: 10, y: 7 });
    w.__app.setPreviewCopy(null); w.__app.setPreviewPicture(null);
    await late;
    await new Promise((r) => setTimeout(r, 300));
  });
  expect(await pixelsAtGrid(page, [[14, 9], [16, 9]])).toEqual(empty);
});

/** Saves what is on the map as a room, as Save to Library does, and gives its key. */
const keep = (page: Page, name: string) => page.evaluate(async (name) => {
  const w = window as any, app = w.__app, r = w.__rooms, map = r.mapOfClip(r.clipOfMap(app.doc), name, () => undefined);
  return (await app.saved.add(map, app.library.userAssets(), { name, w: map.width - 2, h: map.height - 2 }, await r.drawRoom(app.renderer, map, app.library))).key as string;
}, name);
/** Takes a saved room in the hand, as a click in the tab does; true when it is there. */
const take = (page: Page, key: string) => page.evaluate((key) => (window as any).__take(key), key);
const useTake = (page: Page) => page.evaluate(() => {
  const w = window as any, app = w.__app;
  w.__take = (key: string) => app.takeRoom(key, async () => w.__rooms.readyRoom(key, await app.saved.open(key), app.saved.list().find((r: any) => r.key === key).picture, app.library));
});
const screen = (page: Page, gx: number, gy: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [gx, gy]);
async function click(page: Page, gx: number, gy: number) { const p = await screen(page, gx, gy); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); }
const newMap = (page: Page, width = 24, height = 18) => page.evaluate(([width, height]) => { const w = window as any; w.__app.setDoc(w.__mapDoc.createMap({ name: 'Second', width, height })); }, [width, height]);
const things = (page: Page) => page.evaluate(() => { const d = (window as any).__app.doc; return d.walls.length + d.objects.length + d.lights.length; });
const inHand = (page: Page): Promise<string | null> => page.evaluate(() => (window as any).__app.roomInHand);
const notice = (page: Page): Promise<string | null> => page.evaluate(() => (window as any).__app.notice);

/** The room of `redBlueRoom` with a door, a table and a lamp, saved; its key. */
async function savedRoom(page: Page) {
  await redBlueRoom(page);
  await useTake(page);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.wall, at = { grid: { x: 6, y: 7 }, screen: { x: 0, y: 0 }, button: 0 };
    t.kind = 'door'; t.onPointerDown(at); t.onPointerUp(at);
    app.doc.objects.push({ id: 'table', asset: 'starter:table', pos: { x: 5, y: 5 }, rotation: 90, scale: 1, flipX: false, z: 0, layer: 'objects' });
    app.doc.lights.push({ id: 'lamp', pos: { x: 7.5, y: 4.5 }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.refresh();
  });
  return keep(page, 'Hall');
}
/** What is on the map, as seen from its top-left room square. */
const seen = (page: Page) => page.evaluate(() => {
  const w = window as any, app = w.__app, c = w.__rooms.clipOfMap(app.doc), r = c.rooms, at = (p: any) => [p.x - r.x, p.y - r.y];
  return {
    size: [r.w, r.h], roofs: [...new Set(r.roofs)], floor: [...r.floor.textures].sort(), walls: r.walls.map((e: any) => `${e.dir}${e.x - r.x},${e.y - r.y} ${e.kind}`).sort(),
    objects: c.objects.map((o: any) => [o.asset, at(o.pos), o.rotation]), lights: c.lights.map((l: any) => [at(l.pos), l.radius, l.color]),
  };
});

test("a saved room goes on another project's map in one step", async ({ page }) => {
  const key = await savedRoom(page), was = await seen(page);
  expect(was.walls.filter((w: string) => w.endsWith('door'))).toHaveLength(1);
  await newMap(page);
  await page.evaluate(() => {
    const app = (window as any).__app, c = (window as any).__layerCommands;
    app.history.apply(c.addLayer({ id: 'top', kind: 'objects', name: 'Top' }, 2));
    app.selectLayer('top');
    app.setTool('room');
  });
  const steps = await page.evaluate(() => (window as any).__app.history.revision);
  expect(await take(page, key)).toBe(true);
  expect(await inHand(page)).toBe(key);
  await expect(page.locator('[data-set-down]')).toHaveText('Click to set it down, Shift-click to keep it in the hand. Esc puts it away.');
  await click(page, 14, 9);
  expect(await inHand(page)).toBeNull();
  expect(await seen(page)).toEqual(was);
  expect(await page.evaluate(() => { const a = (window as any).__app; return [a.doc.objects[0].layer, a.history.revision, [...a.doc.walls, ...a.doc.objects, ...a.doc.lights].every((x: any) => a.selected().includes(x.id))]; })).toEqual(['top', steps + 1, true]);
  await page.keyboard.press('Control+z');
  expect(await things(page)).toBe(0);
  expect(await page.evaluate(() => !(window as any).__app.doc.rooms?.ids.some((i: number) => i))).toBe(true);
});

test('a group without walls waits for the click too', async ({ page }) => {
  await openApp(page);
  await useTake(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    for (const [id, x] of [['barrel', 4], ['chest', 6]] as const) app.doc.objects.push({ id, asset: `starter:${id}`, pos: { x, y: 4 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
  });
  const key = await keep(page, 'Loot');
  await newMap(page);
  await take(page, key);
  expect([await things(page), await inHand(page)]).toEqual([0, key]);
  await click(page, 10, 8);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.pos))).toEqual([{ x: 9, y: 8 }, { x: 11, y: 8 }]);
  // Paste puts such a group down at once.
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  expect(await things(page)).toBe(4);
});

test('its own pictures come along', async ({ page }) => {
  await openApp(page);
  await useTake(page);
  await addSolidAsset(page, 'user:mine', '#ff00ff');
  await page.evaluate(() => (window as any).__app.doc.objects.push({ id: 'a', asset: 'user:mine', pos: { x: 4, y: 4 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' }));
  const key = await keep(page, 'Mine');
  await page.reload();
  await openApp(page);
  await useTake(page);
  await page.evaluate(() => (window as any).__app.saved.load());
  const known = () => page.evaluate(() => !!(window as any).__app.library.get('user:mine'));
  expect(await known()).toBe(false);
  await take(page, key);
  await page.keyboard.press('Escape');
  expect([await inHand(page), await known()]).toEqual([null, false]);
  await take(page, key);
  await click(page, 6, 5);
  expect(await known()).toBe(true);
  // Saved with the project, and there when that is opened where nobody knows it.
  const kept = await page.evaluate(() => {
    const w = window as any, p = w.__project.loadProject(w.__project.saveProject(w.__app.doc, w.__app.library.userAssets()));
    return [[...p.userAssets.keys()], p.missing];
  });
  expect(kept).toEqual([['user:mine'], []]);
});

test('the last wish counts', async ({ page }) => {
  const a = await savedRoom(page), b = await keep(page, 'Other');
  await newMap(page);
  await page.evaluate(() => {
    const w = window as any, p = w.__app.platform, read = p.appDataRead.bind(p);
    p.appDataRead = async (k: string) => { if (w.__slow) await new Promise<void>((go) => { (w.__go ??= []).push(go); }); return read(k); };
    w.__slow = true;
  });
  /** Takes `key`, does something else, and only then lets the file be read. */
  const meanwhile = async (key: string, act: () => Promise<unknown>) => {
    await page.evaluate((key) => { const w = window as any; w.__go = []; w.__late = w.__take(key); }, key);
    expect(await inHand(page)).toBe(key);
    await act();
    await page.evaluate(async () => { const w = window as any; for (let i = 0; i < 3; i++) { w.__go.splice(0).forEach((go: () => void) => go()); await new Promise((r) => setTimeout(r, 30)); } await w.__late; });
    return page.evaluate(() => { const app = (window as any).__app; return [app.roomInHand, !!app.tools.select.setDown, app.activeTool.id]; });
  };
  expect(await meanwhile(a, async () => {})).toEqual([a, true, 'select']);
  expect(await meanwhile(b, () => page.evaluate((a) => { const w = window as any; w.__first = w.__late; w.__late = w.__take(a); }, a))).toEqual([a, true, 'select']);
  await page.keyboard.press('Escape');
  expect(await meanwhile(a, () => page.evaluate((a) => void (window as any).__take(a), a))).toEqual([null, false, 'select']);
  expect(await meanwhile(a, () => page.keyboard.press('Escape'))).toEqual([null, false, 'select']);
  expect(await meanwhile(a, () => page.evaluate(() => (window as any).__app.pickTool('wall')))).toEqual([null, false, 'wall']);
  expect(await meanwhile(a, () => newMap(page))).toEqual([null, false, 'wall']);
  expect(await meanwhile(a, () => page.evaluate(() => { const app = (window as any).__app; app.setTool('select'); app.tools.select.startPlacing('starter:chest'); }))).toEqual([null, false, 'select']);
  expect(await page.evaluate(() => (window as any).__app.tools.select.placeAsset)).toBe('starter:chest');
  expect(await things(page)).toBe(0);
  // Let go over the map before it was read: it lands there.
  await page.evaluate(() => (window as any).__app.tools.select.stopPlacing());
  const at = await screen(page, 14, 9);
  expect(await meanwhile(a, () => page.evaluate((at) => (window as any).__app.dropRoom(at), at))).toEqual([null, false, 'select']);
  expect(await things(page)).toBeGreaterThan(2);
});

test("a room that can't be read says so and isn't taken", async ({ page }) => {
  await openApp(page);
  const got = await page.evaluate(async () => { const app = (window as any).__app; return [await app.takeRoom('x', async () => { throw new Error('damaged'); }), app.roomInHand, app.notice]; });
  expect(got).toEqual([false, null, "This room can't be read"]);
});

test('a locked layer, a larger room and a full floor layer say what Paste says', async ({ page }) => {
  const key = await savedRoom(page);
  const refused = async () => [await take(page, key), await inHand(page), await notice(page), await things(page)];
  await newMap(page, 5, 5);
  expect(await refused()).toEqual([false, null, 'The copy is bigger than this map', 0]);
  await newMap(page);
  await page.evaluate(() => { (window as any).__app.doc.layers.find((l: any) => l.kind === 'walls').locked = true; });
  expect(await refused()).toEqual([false, null, 'Walls is locked', 0]);
  await newMap(page);
  await page.evaluate(() => { const g = (window as any).__app.doc.layers[0].ground; g.slots = ['grass', 'dirt', 'mud', 'sand', 'snow', 'gravel', 'water', 'cobblestone'].map((t) => `starter:${t}`); for (let i = 1; i < 8; i++) { g.weights[0][0] = 0; g.weights[i >> 2][i * 400 * 4 + (i & 3)] = 255; g.weights[0][i * 400 * 4] = 0; } });
  expect(await refused()).toEqual([false, null, 'There is no room on Base ground for the textures of this floor', 0]);
});

test('pictures that are lost are left out, and it says so once it is set down', async ({ page }) => {
  await savedRoom(page);
  await page.evaluate(() => { const app = (window as any).__app; for (const id of ['user:x', 'user:y']) app.doc.objects.push({ ...app.doc.objects[0], id, asset: id }); });
  const key = await keep(page, 'Lost');
  await newMap(page);
  expect(await take(page, key)).toBe(true);
  await click(page, 14, 9);
  expect(await notice(page)).toBe("2 pictures of this room can't be read and are left out");
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('Shift-click keeps rooms in the hand, saved or pasted', async ({ page }) => {
  const key = await savedRoom(page);
  await newMap(page);
  const rooms = () => page.evaluate(() => new Set([...((window as any).__app.doc.rooms?.ids ?? [])].filter(Boolean)).size);
  await take(page, key);
  await page.keyboard.down('Shift');
  await click(page, 5, 5);
  await click(page, 14, 5);
  await page.keyboard.up('Shift');
  expect([await rooms(), await inHand(page)]).toEqual([2, key]);
  await click(page, 5, 13);
  expect([await rooms(), await inHand(page)]).toEqual([3, null]);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.keyboard.down('Shift');
  await click(page, 14, 13);
  await page.keyboard.up('Shift');
  expect([await rooms(), await page.locator('[data-set-down]').count(), await inHand(page)]).toEqual([4, 1, null]);
  await page.keyboard.press('Escape');
  expect(await page.locator('[data-set-down]').count()).toBe(0);
});
