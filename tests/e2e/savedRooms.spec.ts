import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, addSolidAsset, addSolidGround, decodePng, frames, menuAction, openApp, pixelsAtGrid, pushForest, resetView, type RGB } from './helpers';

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
  return (await app.saved.add([map], app.library.userAssets(), { name, w: map.width - 2, h: map.height - 2 }, await r.drawRoom(app.renderer, map, app.library))).key as string;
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
async function savedRoom(page: Page, more: () => void = () => {}) {
  await redBlueRoom(page);
  await page.evaluate(more);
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
  // With that one still picked, the panel is about the next one in the hand.
  await expect(page.locator('aside [data-action="save-room"]').first()).toBeVisible();
  await take(page, key);
  await expect(page.locator('[data-set-down]')).toBeVisible();
  await expect(page.locator('aside [data-action="save-room"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('aside [data-action="save-room"]').first()).toBeVisible();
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

const saveButton = (page: Page) => page.locator('aside.properties [data-action="save-room"]');
const nameBox = (page: Page) => page.locator('dialog[open] input[name="name"]');
const noticeText = (page: Page) => page.locator('.map-notice .notice-text');
const savedNames = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__app.saved.list().map((r: any) => r.name));
/** A room of 6 × 4 with a table and a chair in it and a forest beside it, picked; nothing to undo and nothing unsaved. */
async function furnished(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    t.floor = 'starter:wood-planks';
    t.onPointerDown(e(3.5, 3.5)); t.onPointerMove(e(8.5, 6.5)); t.onPointerUp(e(8.5, 6.5));
    for (const [id, x] of [['table', 5], ['chair', 7]] as const) app.doc.objects.push({ id, asset: `starter:${id}`, pos: { x, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
    app.setTool('select');
  });
  await pushForest(page, 'forest', 12, 3, 15, 6);
  await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  await actionsIdle(page);
  await pickRoom(page);
}
const pickRoom = (page: Page, ...more: string[]) => page.evaluate((more) => { const app = (window as any).__app; app.select([...app.doc.walls.map((x: any) => x.id), 'table', 'chair', ...more]); }, more);
const pickOnly = (page: Page, ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);

test('Save to Library… stands under the size of a room, above Layer, and with several things', async ({ page }) => {
  await furnished(page);
  await expect(saveButton(page)).toHaveText('Save to Library…');
  const y = async (sel: string) => (await page.locator(`aside.properties ${sel}`).boundingBox())!.y;
  const order = [await y('[data-room-size]'), await y('[data-action="save-room"]'), await y('[data-layer-select]'), await y('[data-room-floor-now]')];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await pickOnly(page, ['table', 'chair']);
  await expect(saveButton(page)).toBeVisible();
  await page.evaluate(() => { const app = (window as any).__app; app.doc.lights.push({ id: 'lamp', pos: { x: 5, y: 5 }, radius: 4, color: '#ffcc88', intensity: 1 }); app.doc.walls.push({ id: 'loose', points: [{ x: 1, y: 1 }, { x: 1, y: 2 }], kinds: ['wall'] }); });
  const menuItem = page.locator('div.menu [data-action="save-room"]');
  for (const [ids, can] of [[['table'], true], [['loose'], true], [['lamp'], true], [['forest'], true], [[], false]] as const) {
    await pickOnly(page, [...ids]);
    await expect(saveButton(page), ids.join()).toHaveCount(0);
    await page.locator('[data-menu="edit"]').click();
    if (can) await expect(menuItem, ids.join()).toBeEnabled();
    else await expect(menuItem, ids.join()).toBeDisabled();
    await page.keyboard.press('Escape');
  }
  await pickOnly(page, ['lamp', 'forest']);
  await expect(saveButton(page)).toBeVisible();
});

test('a room is saved under its name, and Show goes there', async ({ page }) => {
  await furnished(page);
  await saveButton(page).click();
  await expect(nameBox(page)).toHaveValue('Room');
  expect(await nameBox(page).evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([0, 4]);
  await page.keyboard.type('Tavern bar');
  await page.keyboard.press('Enter');
  await expect(noticeText(page)).toHaveText('Tavern bar is saved in the Library');
  const shown = await page.evaluate(() => { const r = (window as any).__app.saved.list()[0]; return [r.name, r.w, r.h]; });
  expect(shown).toEqual(['Tavern bar', 6, 4]);
  await page.locator('[data-tab-button="saved"]').click();
  await page.locator('[data-library-search]').fill('zzz');
  await page.locator('[data-tab-button="object"]').click();
  await page.locator('.map-notice [data-notice-button]').click();
  await expect(page.locator('[data-tab-button="saved"]')).toHaveClass(/active/);
  await expect(page.locator('[data-part="own"] .room-tile', { hasText: 'Tavern bar' })).toBeInViewport({ ratio: 1 });
  await expect(noticeText(page)).toHaveText('');
  // Names: one that is free is suggested, and a blank one takes the suggestion.
  await saveButton(page).click();
  await nameBox(page).fill('   ');
  await page.keyboard.press('Enter');
  await expect.poll(() => savedNames(page)).toEqual(['Room', 'Tavern bar']);
  await menuAction(page, 'save-room');
  await expect(nameBox(page)).toHaveValue('Room 2');
  await page.keyboard.press('Escape');
  await pickOnly(page, ['table', 'chair']);
  await saveButton(page).click();
  await expect(nameBox(page)).toHaveValue('Group');
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
  await actionsIdle(page);
  expect(await savedNames(page)).toEqual(['Room', 'Tavern bar']);
  // A message about a layer has its own button again.
  await page.evaluate(() => { const w = window as any; w.__app.history.apply(w.__layerCommands.setLayerLocked('walls', true)); w.__app.notify('Walls is locked', 'walls'); });
  await expect(page.locator('.map-notice [data-notice-button]')).toBeHidden();
  await expect(page.locator('.map-notice [data-open-layer]')).toBeVisible();
});

for (const alone of [false, true]) test(`${alone ? 'a scatter area saved by itself' : 'a saved room with rubble in it and a wood beside it'} comes to another map with the same trees`, async ({ page }) => {
  await furnished(page);
  await page.evaluate(() => { (window as any).__app.doc.scatter = []; });
  await pushForest(page, 'wood', 12, 2, 18, 8);
  await pushForest(page, 'rubble', 5, 3, 9, 7);
  /** The areas, their places against the first one's upper left corner, and their trees against their own. */
  const areas = () => page.evaluate(async () => {
    const app = (window as any).__app, cols = app.doc.width * 8;
    await app.renderer.settled();
    const all = app.doc.scatter.map((a: { id: string; mask: Uint8Array }) => {
      const set = [...a.mask.keys()].filter((k) => a.mask[k]), x = Math.min(...set.map((k) => k % cols)) / 8, y = Math.floor(set[0] / cols) / 8;
      return { x, y, trees: app.renderer.scatter.instancesOf(a.id).map((i: any) => `${i.asset} ${(i.pos.x - x).toFixed(4)} ${(i.pos.y - y).toFixed(4)}`).sort() };
    });
    return all.map((a: any) => ({ ...a, x: a.x - all[0].x, y: a.y - all[0].y }));
  });
  const was = await areas();
  expect(was.map((a: any) => a.trees.length > 3)).toEqual([true, true]);
  if (alone) await pickOnly(page, ['wood']);
  else await pickRoom(page, 'rubble', 'wood');
  await menuAction(page, 'save-room');
  await expect(nameBox(page)).toHaveValue(alone ? 'Group' : 'Room');
  await page.keyboard.press('Enter');
  await expect(noticeText(page)).toHaveText(`${alone ? 'Group' : 'Room'} is saved in the Library`);
  await useTake(page);
  await newMap(page, 40, 30);
  expect(await take(page, await page.evaluate(() => (window as any).__app.saved.list()[0].key))).toBe(true);
  await click(page, 12, 9);
  expect(await areas()).toEqual(alone ? was.slice(0, 1) : was);
});

/**
 * Has the app save what is picked as a house: beside it a terrace with a crate and a lamp, above it a floor of 4 × 3
 * with a chest, and a cellar of 2 × 2. `all`: whether "All its floors" is ticked.
 */
const asHouse = (page: Page, all: boolean) => page.evaluate((all) => {
  const w = window as any, app = w.__app, map = () => new w.__templates.MapBuilder('x', 20, 16, 'grass'), of = (b: any) => w.__rooms.clipOfMap(b.doc);
  // What the app itself gives, also the second time.
  delete app.clipToSave;
  const { clip } = app.clipToSave(), terrace = new w.__templates.MapBuilder('x', 20, 16, 'solid-rock').paint(12, 4, 15, 7, 'wood-planks').obj('crate', 13.5, 5.5).light(14, 5, 3);
  terrace.doc.floor = { building: 'x', level: 1, open: true };
  const { boards, objects, lights } = of(terrace), open = { ...clip, boards, objects: [...clip.objects, ...objects], lights: [...clip.lights, ...lights] };
  const others = [{ by: 1, shift: { x: 0, y: 0 }, clip: of(map().obj('chest', 5.5, 5.5).room(4, 4, 7, 6)) }, { by: -1, shift: { x: 0, y: 0 }, clip: of(map().room(4, 4, 5, 5)) }];
  app.clipToSave = () => ({ clip, leftOut: false, house: { clip: { ...open, others }, says: ['What is on Lights was left out on Upper floor.'], all } });
}, all);
const which = (page: Page) => page.locator('dialog[open] [data-floors]');
const lit = (page: Page) => which(page).locator('button[aria-pressed="true"]').allTextContents();
const savedFloors = (page: Page) => page.evaluate(() => (window as any).__app.saved.list().map((r: any) => [r.name, r.w, r.h, r.floors]));

test('a house is saved with all its floors, or only the one that is open', async ({ page }) => {
  await furnished(page);
  await saveButton(page).click();
  await expect(nameBox(page)).toHaveValue('Room');
  await expect(which(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await asHouse(page, true);
  await saveButton(page).click();
  await expect(nameBox(page)).toHaveValue('House');
  await expect(which(page).locator('> span')).toHaveText('Which floors');
  await expect(which(page).getByRole('group', { name: 'Which floors' }).getByRole('button')).toHaveText(['All 3 floors', 'Only this one']);
  expect(await lit(page)).toEqual(['All 3 floors']);
  // The name is still what is typed at once.
  await page.keyboard.type('Mill');
  await page.keyboard.press('Enter');
  await expect(noticeText(page)).toHaveText('Mill is saved in the Library. What is on Lights was left out on Upper floor.');
  expect(await savedFloors(page)).toEqual([['Mill', 6, 4, 3]]);
  await saveButton(page).click();
  await which(page).getByRole('button', { name: 'Only this one' }).click();
  expect(await lit(page)).toEqual(['Only this one']);
  await page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => savedFloors(page)).toEqual([['House', 6, 4, 1], ['Mill', 6, 4, 3]]);
  await expect(noticeText(page)).toHaveText('House is saved in the Library');
  // With the tick box off it is the other way round.
  await asHouse(page, false);
  await saveButton(page).click();
  await expect(nameBox(page)).toHaveValue('House 2');
  expect(await lit(page)).toEqual(['Only this one']);
  await page.keyboard.press('Escape');
  await actionsIdle(page);
  expect(await savedFloors(page)).toHaveLength(2);
  // What was saved is whole: the terrace has its things, and the chest is on the floor above. One floor alone has neither the terrace nor what is on it.
  const back = (floors: number) => page.evaluate(async (floors) => {
    const w = window as any, app = w.__app, { key } = app.saved.list().find((r: any) => r.floors === floors), { lost, clip } = await w.__rooms.readyRoom(key, await app.saved.open(key), null, app.library);
    return { lost, things: clip.objects.length, lights: clip.lights.length, boards: !!clip.boards, wide: clip.from.width, others: clip.others?.map((o: any) => [o.by, o.clip.objects.map((x: any) => x.asset)]) };
  }, floors);
  const { objects, lights } = await page.evaluate(() => (window as any).__app.doc);
  expect(await back(3)).toEqual({ lost: 0, things: objects.length + 1, lights: lights.length + 1, boards: true, wide: 14, others: [[1, ['starter:chest']], [-1, []]] });
  expect(await back(1)).toEqual({ lost: 0, things: objects.length, lights: lights.length, boards: false, wide: 8, others: undefined });
});

test('saving changes nothing on the map', async ({ page }) => {
  await furnished(page);
  await pickOnly(page, ['chair']);
  await page.keyboard.press('Control+c');
  await pickRoom(page);
  const state = () => page.evaluate(() => { const app = (window as any).__app; return JSON.stringify([app.doc.walls, app.doc.objects, app.doc.layers.map((l: any) => l.id), app.history.revision, app.selected()]); });
  const before = await state();
  await saveButton(page).click();
  await page.keyboard.press('Enter');
  await expect(noticeText(page)).toHaveText('Room is saved in the Library');
  expect(await state()).toBe(before);
  await expect(page.locator('[data-save-status]')).toHaveText('All changes saved');
  await page.keyboard.press('Control+v');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.asset))).toEqual(['starter:table', 'starter:chair', 'starter:chair']);
});

test('a drag still going on is part of it; pressed twice there is one window and one room', async ({ page }) => {
  await furnished(page);
  await pickOnly(page, ['table', 'chair']);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.select, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0 });
    t.onPointerDown(e(5, 5)); t.onPointerMove(e(5, 9)); t.onPointerMove(e(5, 9));
    app.saveToLibrary();
    app.saveToLibrary();
  });
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.pos.y))).toEqual([9, 9]);
  await page.keyboard.press('Enter');
  await expect.poll(() => savedNames(page)).toEqual(['Group']);
  await actionsIdle(page);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await savedNames(page)).toEqual(['Group']);
});

test("what can't be saved is told", async ({ page }) => {
  await furnished(page);
  const roof = await page.evaluate(() => {
    const w = window as any, t = w.__app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    t.roof = 'thatch';
    t.onPointerDown(e(13.5, 9.5)); t.onPointerMove(e(15.5, 11.5)); t.onPointerUp(e(15.5, 11.5));
    return w.__roofs.roofGroups(w.__app.doc).at(-1).id;
  });
  await page.evaluate((roof) => { const app = (window as any).__app; app.select([...app.doc.walls.filter((x: any) => x.points.every((p: any) => p.y < 8)).map((x: any) => x.id), 'table', 'chair', roof]); }, roof);
  await saveButton(page).click();
  await nameBox(page).fill('Tavern bar');
  await page.keyboard.press('Enter');
  await expect(noticeText(page)).toHaveText("Tavern bar is saved in the Library. Roofs without their house can't be saved.");
  await expect(page.locator('.map-notice [data-notice-button]')).toHaveText('Show');
  await page.evaluate(() => { (window as any).__app.platform.appDataWrite = async () => { throw new Error('The disk is full.'); }; });
  await saveButton(page).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] h2')).toHaveText('Could not save the room');
  await expect(page.locator('dialog[open] p')).toHaveText('The room was not saved. Your map is as it was. The disk is full.');
  await page.keyboard.press('Escape');
  expect(await savedNames(page)).toEqual(['Tavern bar']);
});

test('saved in one project, there in the next one after the app was closed, in two clicks', async ({ page }) => {
  await furnished(page);
  await saveButton(page).click();
  await page.keyboard.type('Tavern bar');
  await page.keyboard.press('Enter');
  await expect.poll(() => savedNames(page)).toEqual(['Tavern bar']);
  const was = await seen(page);
  await page.reload();
  await openApp(page);
  await page.locator('[data-tab-button="saved"]').click();
  await page.locator('[data-part="own"] .room-tile', { hasText: 'Tavern bar' }).click();
  await expect(page.locator('[data-part="own"] .room-tile', { hasText: 'Tavern bar' })).toHaveClass(/active/);
  await expect(page.locator('[data-set-down]')).toBeVisible();
  await click(page, 12, 9);
  expect(await seen(page)).toEqual(was);
});

test('a trap only the GM sees is still secret in a saved room set down on a new map', async ({ page }) => {
  const key = await savedRoom(page, () => {
    const app = (window as any).__app;
    app.doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    app.doc.objects.push({ id: 'trap', asset: 'starter:trapdoor', pos: { x: 7.5, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 9, layer: 'gm' });
  });
  await newMap(page);
  expect(await take(page, key)).toBe(true);
  await click(page, 12, 9);
  const seen = await page.evaluate(() => { const app = (window as any).__app, gm = app.doc.layers.filter((l: any) => l.gm); return { gm: gm.map((l: any) => l.name), on: app.doc.objects.map((o: any) => [o.asset, o.layer === gm[0].id]), chosen: app.layerId === gm[0].id }; });
  expect(seen.gm).toEqual(['GM only']);
  expect(seen.on.filter(([, s]: [string, boolean]) => s)).toEqual([['starter:trapdoor', true]]);
  expect(seen.on.length).toBeGreaterThan(1);
  expect(seen.chosen).toBe(false);
});

for (const other of [true, false]) test(`a room set down while the GM's layer is chosen keeps its furniture for players${other ? '' : ', also when that is the only object layer'}`, async ({ page }) => {
  const key = await savedRoom(page);
  await newMap(page);
  await page.evaluate((other) => {
    const app = (window as any).__app;
    app.doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    if (!other) app.doc.layers = app.doc.layers.filter((l: any) => l.id !== 'objects');
    app.refresh();
    app.selectLayer('gm');
  }, other);
  expect(await take(page, key)).toBe(true);
  await click(page, 12, 9);
  const on = await page.evaluate(() => { const { doc } = (window as any).__app; return doc.objects.map((o: any) => !!doc.layers.find((l: any) => l.id === o.layer).gm); });
  expect(on.length).toBeGreaterThan(0);
  expect(on).not.toContain(true);
});

test('a saved room keeps its name and its notes; its picture has the name and no number', async ({ page }) => {
  const key = await savedRoom(page, () => {
    const { doc } = (window as any).__app, note = (number: number, x: number, y: number, title: string) => ({ id: `n${number}`, pos: { x, y }, number, title, text: '' });
    doc.names = { items: [{ id: 'inn', pos: { x: 6.5, y: 4 }, text: 'Inn', letters: 'plain', size: 1.5, color: '#00ff00', rotation: 0 }] };
    doc.notes = { items: [note(7, 4.5, 5.5, 'Kitchen'), note(3, 8, 5.5, 'Hall')] };
  });
  // Green letters are there, the violet of a note's mark isn't.
  const seen = await page.evaluate(async (key) => {
    const app = (window as any).__app, url = app.saved.list().find((r: any) => r.key === key).picture, img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let green = 0, violet = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3);
      if (g > 200 && r < 80 && b < 80) green++;
      if (b > 180 && b > g + 80 && r > g + 30 && b > r + 40) violet++;
    }
    return { green, violet };
  }, key);
  expect(seen.green).toBeGreaterThan(50);
  expect(seen.violet).toBe(0);
  await newMap(page);
  await page.evaluate(() => { (window as any).__app.doc.notes = { items: [{ id: 'own', pos: { x: 1, y: 1 }, number: 4, title: 'Gate', text: '' }] }; });
  expect(await take(page, key)).toBe(true);
  await click(page, 12, 9);
  const put = await page.evaluate(() => { const { names, notes } = (window as any).__app.doc; return [names.items.map((n: any) => n.text), notes.items.map((n: any) => `${n.number} ${n.title}`).sort()]; });
  expect(put).toEqual([['Inn'], ['4 Gate', '5 Hall', '6 Kitchen']]);
});
