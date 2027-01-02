import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, frames, menuAction, openApp, openMapSwitcher, settingsSaved, pixelsAtGrid, resetView, type RGB } from './helpers';

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass), WATER = hex(SOLID_GROUNDS.water);

/** The map alone, for reading its colours. */
const withoutList = (page: Page) => page.addStyleTag({ content: '.floors-list { display: none !important; }' });

/** Opens a 10 x 6 map with grass in slot 0, open there, and water in slot 1 over squares 2..4 of row 2, thinner over 6..7. */
async function openFloor(page: Page): Promise<void> {
  await openApp(page);
  await withoutList(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const doc = (window as any).__mapDoc.createMap({ width: 10, height: 6, baseTexture: 'user:grass' });
    const g = doc.layers[0].ground;
    g.slots[1] = 'user:water';
    for (let my = 32; my < 48; my++) for (let mx = 32; mx < 128; mx++) {
      const i = (my * 160 + mx) * 4, water = mx < 80 ? 255 : mx < 96 ? 0 : 128;
      g.weights[0][i] = 255 - water;
      g.weights[0][i + 1] = water;
    }
    doc.floor = { building: 'b', level: 1, open: true };
    (window as any).__app.setDoc(doc);
  });
  await resetView(page);
}
const beneath = (page: Page, on: boolean) => page.evaluate((on) => {
  const { renderer } = (window as any).__app;
  renderer.app.renderer.background.color = 0xff00ff;
  renderer.below = on;
  renderer.refresh();
}, on);

test('ground that is open shows what lies beneath, and its own while nothing does', async ({ page }) => {
  await openFloor(page);
  const at: [number, number][] = [[0.5, 0.5], [3.5, 2.5], [7.5, 2.5], [2.3, 1.7]];
  await beneath(page, false);
  const own = await pixelsAtGrid(page, at);
  expect([near(own[0], GRASS), near(own[1], WATER)]).toEqual([true, true]);
  await beneath(page, true);
  const open = await pixelsAtGrid(page, at), PINK = { r: 255, g: 0, b: 255 };
  expect([near(open[0], PINK), near(open[1], WATER), near(open[3], PINK)]).toEqual([true, true, true]);
  // Half water, half open.
  expect(near(open[2], { r: (WATER.r + 255) / 2, g: WATER.g / 2, b: (WATER.b + 255) / 2 }, 16)).toBe(true);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.floor = { building: 'b', level: 1 }; app.refresh(); });
  expect(await pixelsAtGrid(page, at)).toEqual(own);
});

test('the panel says what lies around a floor, one step each time', async ({ page }) => {
  await openFloor(page);
  const row = page.locator('[data-around]'), chosen = page.locator('[data-around].active');
  await expect(chosen).toHaveText('Floor beneath');
  await page.locator('[data-tab-button="ground"]').click();
  const slots = page.locator('.slots [data-slot]');
  await expect(slots).toHaveCount(1);
  await expect(slots).toHaveAttribute('data-slot', '1');
  await row.getByText('Own ground').or(row.filter({ hasText: 'Own ground' })).first().click();
  await expect(chosen).toHaveText('Own ground');
  await expect(slots).toHaveCount(2);
  expect(await page.evaluate(() => (window as any).__app.doc.floor)).toEqual({ building: 'b', level: 1 });
  await page.keyboard.press('Control+z');
  await expect(chosen).toHaveText('Floor beneath');
  const shown = (floor: unknown) => page.evaluate((floor) => { const app = (window as any).__app; app.doc.floor = floor; app.settingsChanged(); }, floor).then(() => row.count());
  expect(await shown({ building: 'b', level: 0 })).toBe(0);
  expect(await shown({ building: 'b', level: -1 })).toBe(0);
  expect(await shown({ building: 'b', level: -1, open: true })).toBe(2);
  expect(await shown(undefined)).toBe(0);
});

test('Paint erases on an open floor', async ({ page }) => {
  await openFloor(page);
  await page.locator('[data-tool="brush"]').click();
  await expect(page.locator('[data-brush-op]')).toHaveCount(2);
  await page.locator('[data-brush-op="erase"]').click();
  const at = await page.evaluate(() => {
    const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x: 3.5, y: 2.5 }), r = renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(at.x, at.y);
  expect(await page.evaluate(() => Array.from((window as any).__app.doc.layers[0].ground.weights[0].slice((40 * 160 + 56) * 4, (40 * 160 + 56) * 4 + 2)))).toEqual([255, 0]);
});

/**
 * Adds a building and opens its first floor. `make` gives its floors, highest first, from the builder: each with a
 * `floor` of its own. Solid grounds are there as user:grass and so on.
 */
async function building(page: Page, make: string, ground: number): Promise<string[]> {
  await openApp(page);
  await withoutList(page);
  await addSolidGrounds(page);
  const ids = await page.evaluate(async ([make, ground]) => {
    const w = window as any, docs = new Function('MapBuilder', 'createMap', make as string)(w.__templates.MapBuilder, w.__mapDoc.createMap), { session } = w.__shell.actions;
    docs.forEach((d: any, i: number) => (d.floor = { building: 'b', level: (ground as number) - i, ...(i < (ground as number) && { open: true }) }));
    session.addBuilding(docs, ground);
    const ids = session.building().map((m: any) => m.id);
    session.switchTo(ids[0]);
    w.__app.setGridVisible(false);
    return ids;
  }, [make, ground] as const);
  await resetView(page);
  return ids;
}
const switchTo = (page: Page, id: string, at?: string) => page.evaluate(async ([id, at]) => { const w = window as any; w.__shell.actions.session.switchTo(id, at); await w.__app.renderer.settled(); }, [id, at] as const);
/** The picture of the open floor: its size, a hash of its pixels, and the colours at these squares. */
const picture = (page: Page, ppg: number, at: [number, number][] = [], opts = {}) => page.evaluate(async ([ppg, at, opts]) => {
  const w = window as any, p = await w.__export.prepareExport(w.__app, { kind: 'image', ppg, format: 'png', ...(opts as object) });
  const bmp = await createImageBitmap(new Blob([p.data])), c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height), hash = await crypto.subtle.digest('SHA-256', data);
  return {
    size: [bmp.width, bmp.height], hash: [...new Uint8Array(hash)].slice(0, 8).join(),
    colors: (at as [number, number][]).map(([x, y]) => { const i = (Math.floor(y * (ppg as number)) * bmp.width + Math.floor(x * (ppg as number))) * 4; return { r: data[i], g: data[i + 1], b: data[i + 2] }; }),
  };
}, [ppg, at, opts] as const);
const dim = (c: RGB, times = 1): RGB => { const k = 0.55 ** times; return { r: c.r * k, g: c.g * k, b: c.b * k }; };

test('what lies beneath is at the same place in every picture, also when the maps begin elsewhere', async ({ page }) => {
  // The ground floor has 3 squares more on the left and 2 fewer at the top: its water in the middle of 7,2 is at 4,4 upstairs.
  await building(page, `
    const top = createMap({ width: 10, height: 7, baseTexture: 'user:grass' }), ground = createMap({ width: 13, height: 5, baseTexture: 'user:grass' });
    const thing = (asset, x, y) => ({ id: asset, asset: 'user:' + asset, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 });
    top.objects.push(thing('dirt', 4, 1.5));
    ground.objects.push(thing('water', 7, 2));
    ground.origin = { x: 3, y: -2 };
    return [top, ground];`, 1);
  for (const ppg of [70, 140, 175]) {
    const edges = await page.evaluate(async (ppg) => {
      const w = window as any, p = await w.__export.prepareExport(w.__app, { kind: 'image', ppg, format: 'png' }), bmp = await createImageBitmap(new Blob([p.data]));
      const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      /** Where a line of pixels changes most, going from its start and from its end. */
      const edge = (x: number, y: number, wide: number, high: number) => {
        const { data } = ctx.getImageData(x, y, wide, high), n = wide * high, at = (i: number) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], a = at(0), b = at(n - 1), far = (p: number[], q: number[]) => p.reduce((s, v, k) => s + Math.abs(v - q[k]), 0);
        for (let i = 0; i < n; i++) if (far(at(i), a) > far(at(i), b)) return i;
        return -1;
      };
      // Both are 2 squares wide: left edges of the dirt upstairs and of the water beneath, and the water's upper edge.
      return [edge(2.5 * ppg, 1.5 * ppg, ppg, 1), edge(2.5 * ppg, 4 * ppg, ppg, 1), edge(4 * ppg, 2.5 * ppg, 1, ppg)].map((e) => Math.abs(e - ppg / 2));
    }, ppg);
    expect(Math.max(...edges), `${ppg}: ${edges}`).toBeLessThanOrEqual(1.5);
  }
  const at: [number, number][] = [[4, 1.5], [4, 4], [1, 5.5], [1, 1]];
  const { colors, size } = await picture(page, 70, at), screen = await pixelsAtGrid(page, at);
  expect(size).toEqual([700, 490]);
  for (const c of [colors, screen]) {
    expect(near(c[0], hex(SOLID_GROUNDS.dirt)), JSON.stringify(c)).toBe(true);
    expect(near(c[1], dim(WATER)), JSON.stringify(c)).toBe(true);
    expect(near(c[2], dim(GRASS)), JSON.stringify(c)).toBe(true);
    // The ground floor's map doesn't reach up there: dark stone.
    expect(Math.max(c[3].r, c[3].g, c[3].b), JSON.stringify(c)).toBeLessThan(70);
    expect(near(c[3], dim(GRASS))).toBe(false);
  }
});

test('nothing secret or written beneath reaches the picture of the floor above', async ({ page }) => {
  await building(page, `const top = new MapBuilder('Up', 12, 9, 'grass').room(7, 5, 10, 7, { floor: 'wood-planks' }).doc, b = new MapBuilder('Down', 12, 9, 'grass').room(2, 2, 6, 5, { floor: 'wood-planks', roof: 'thatch' });
    b.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 9, y: 2 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    return [top, b.doc];`, 1);
  const before = await picture(page, 70), gm = await picture(page, 70, [], { audience: 'gm' });
  await page.evaluate(() => {
    const w = window as any, d = w.__app.floors()[1];
    d.walls.push({ id: 's', points: [{ x: 1, y: 7 }, { x: 5, y: 7 }], kinds: ['wall'] });
  });
  const wall = await picture(page, 70);
  expect(wall.hash).not.toBe(before.hash);
  expect(gm.hash).toBe(before.hash);
  await page.evaluate(() => {
    const d = (window as any).__app.floors()[1];
    d.walls.at(-1).kinds = ['secret'];
    d.layers.push({ id: 'gm', kind: 'objects', name: 'GM', gm: true });
    d.objects.push({ id: 'x', layer: 'gm', asset: 'starter:barrel', pos: { x: 9, y: 4 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    d.names = { items: [{ id: 'n', text: 'Below', pos: { x: 9, y: 3 }, size: 1, style: 'plain', color: '#ffffff', rotation: 0 }] };
    d.notes = { items: [{ id: 'o', pos: { x: 9, y: 1 }, text: 'Secret' }] };
    d.lights.push({ id: 'l', pos: { x: 9, y: 2 }, radius: 4, color: '#ffcc88', intensity: 1 });
  });
  expect((await picture(page, 70)).hash).toBe(wall.hash);
  expect((await picture(page, 70, [], { audience: 'gm' })).hash).toBe(wall.hash);
});

/** The screen's colours, one square of 70 pixels after the other, as an export has them. */
const screenIs = (page: Page) => page.evaluate(async () => {
  const w = window as any, { renderer, doc } = w.__app;
  await renderer.settled();
  await new Promise((r) => setTimeout(r, 400));
  const read = (b: CanvasImageSource) => { const c = new OffscreenCanvas(700, 490), ctx = c.getContext('2d')!; ctx.drawImage(b, 0, 0); return ctx.getImageData(0, 0, 700, 490).data; };
  // Read before the export draws with the same graphics card.
  const a = read(renderer.canvas), p = await w.__export.prepareExport(w.__app, { kind: 'image', ppg: 70, format: 'png' }), b = read(await createImageBitmap(new Blob([p.data])));
  let sum = 0, worst = 0;
  for (let sy = 0; sy < 7; sy++) for (let sx = 0; sx < 10; sx++) {
    let d = 0;
    for (let y = 0; y < 70; y++) for (let x = 0; x < 70; x++) for (let k = 0; k < 3; k++) { const i = ((sy * 70 + y) * 700 + sx * 70 + x) * 4 + k; d += Math.abs(a[i] - b[i]); }
    d /= 70 * 70 * 3;
    sum += d;
    worst = Math.max(worst, d);
  }
  return { mean: sum / 70, worst, size: [doc.width, doc.height] };
});
const YARD = `const yard = () => { const b = new MapBuilder('Down', 10, 7, 'grass').room(1, 1, 4, 3, { floor: 'wood-planks', roof: 'thatch' }).room(6, 1, 8, 3, { floor: 'flagstone', style: 'masonry' });
  b.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 7.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  b.doc.paths = [{ id: 'p', points: [{ x: 0, y: 5 }, { x: 5, y: 6 }, { x: 10, y: 5 }], ...window.__pathDefaults() }];
  const mask = new Uint8Array(80 * 56); for (let y = 32; y < 56; y++) mask.fill(1, y * 80 + 40, y * 80 + 80);
  b.doc.scatter = [{ id: 'f', preset: 'forest', picks: [{ asset: 'starter:bush', more: true }], density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask }];
  return b.doc; };`;

test('the screen shows what lies beneath as the picture has it, darker with each floor', async ({ page }) => {
  await building(page, `${YARD}
    const open = () => createMap({ width: 10, height: 7, baseTexture: 'user:grass' });
    return [open(), new MapBuilder('Mid', 10, 7, 'grass').room(2, 2, 4, 4, { floor: 'wood-planks' }).doc, yard()];`, 2);
  const two = await screenIs(page);
  expect(two.mean, JSON.stringify(two)).toBeLessThan(3);
  expect(two.worst, JSON.stringify(two)).toBeLessThan(8);
  const ids = await page.evaluate(() => (window as any).__shell.actions.session.building().map((m: any) => m.id)), light = (c: RGB) => c.r + c.g + c.b;
  // Grass that none of the floors above has anything on.
  const at: [number, number][] = [[5.5, 0.5]], sum = async () => light((await picture(page, 35, at)).colors[0]), deep = await sum();
  await switchTo(page, ids[1]);
  await resetView(page);
  const one = await screenIs(page), mid = await sum();
  expect(one.mean, JSON.stringify(one)).toBeLessThan(3);
  await switchTo(page, ids[2]);
  const own = await sum();
  expect([mid / own, deep / own].map((v) => Math.round(v * 20) / 20)).toEqual([0.55, 0.3]);
});

const drawn = (page: Page) => page.evaluate(() => ({ ...(window as any).__app.renderer.beneath.drawn }));
/** Past the moment the view has to rest. */
const rested = async (page: Page) => { await page.evaluate(() => (window as any).__app.renderer.settled()); await page.waitForTimeout(350); await frames(page); };

test('the screen follows a room above, a change beneath and other art', async ({ page }) => {
  const [up, down] = await building(page, `const b = new MapBuilder('Down', 10, 7, 'grass').room(1, 1, 4, 3, { floor: 'wood-planks', roof: 'thatch' });
    b.doc.layers[0].ground.slots[0] = 'user:grass';
    b.doc.objects.push({ id: 'c', asset: 'user:water', pos: { x: 8, y: 2 }, rotation: 0, scale: 0.5, flipX: false, z: 0 });
    return [createMap({ width: 10, height: 7, baseTexture: 'user:grass' }), b.doc];`, 1);
  await rested(page);
  const at: [number, number][] = [[2.6, 2.4], [8, 2], [6, 5]], [roof, water, grass] = await pixelsAtGrid(page, at);
  expect([near(water, dim(WATER)), near(grass, dim(GRASS))], JSON.stringify([water, grass])).toEqual([true, true]);
  // At rest nothing is drawn again, whatever else happens on this floor.
  const n = await drawn(page);
  await page.evaluate(() => { const { __app: app } = window as any; app.history.apply({ label: 'x', do: (d: any) => (d.lights = []), undo: () => {} }); app.refresh(); });
  await rested(page);
  expect(await drawn(page)).toEqual(n);
  // A room up here takes the roof under it away: its own floor would cover it, so it is looked at without one.
  await page.evaluate(() => {
    const { __app: app } = window as any, ids = new Uint16Array(70), was = app.doc.rooms;
    ids.fill(1, 11, 15); ids.fill(1, 21, 25); ids.fill(1, 31, 35);
    app.history.apply({ label: 'Room', do: (d: any) => (d.rooms = { ids, looks: was?.looks ?? [] }), undo: (d: any) => (d.rooms = was) });
  });
  await rested(page);
  const [inside] = await pixelsAtGrid(page, at);
  expect(near(inside, roof, 8), JSON.stringify([inside, roof])).toBe(false);
  await page.evaluate(() => (window as any).__app.undo());
  await rested(page);
  expect(near((await pixelsAtGrid(page, at))[0], roof, 3)).toBe(true);
  // Painted beneath, and up again.
  await switchTo(page, down);
  await page.evaluate(() => {
    const { __app: app } = window as any, g = app.doc.layers[0].ground;
    g.slots[1] = 'user:dirt';
    for (let y = 72; y < 88; y++) for (let x = 88; x < 104; x++) { const i = (y * 160 + x) * 4; g.weights[0][i] = 0; g.weights[0][i + 1] = 255; }
    app.refresh();
    app.markGroundDirty();
  });
  await switchTo(page, up);
  await resetView(page);
  await rested(page);
  expect(near((await pixelsAtGrid(page, at))[2], dim(hex(SOLID_GROUNDS.dirt)))).toBe(true);
  // Another size for a picture only the floor beneath has.
  await page.evaluate(async () => {
    const { __app: app } = window as any, bytes = app.library.bytes('user:water', 0);
    app.library.addEmbedded('user:water', { ...app.library.get('user:water'), pxPerSquare: 32 }, bytes);
    app.swapArt(['user:water']);
  });
  await rested(page);
  expect(near((await pixelsAtGrid(page, [[9.5, 3.5]]))[0], dim(WATER))).toBe(true);
});

test('the view moves over what lies beneath without drawing it each time', async ({ page }) => {
  await building(page, `${YARD} return [createMap({ width: 10, height: 7, baseTexture: 'user:grass' }), yard()];`, 1);
  await page.evaluate(() => (window as any).__app.renderer.viewport.setView({ zoom: 6, offset: { x: -900, y: -700 } }));
  await rested(page);
  const n = await drawn(page);
  expect(n.part).toBeGreaterThan(0);
  const pan = (dx: number, dy: number) => page.evaluate(([dx, dy]) => (window as any).__app.renderer.viewport.panBy(dx, dy), [dx, dy]);
  // Within half a screen it is there already.
  await pan(-60, 40);
  await rested(page);
  expect(await drawn(page)).toEqual(n);
  await pan(-900, -700);
  await rested(page);
  // A slow computer takes its time to see that the view rests.
  await expect.poll(() => drawn(page)).toEqual({ whole: n.whole, part: n.part + 1 });
  await page.evaluate(() => (window as any).__app.fitView());
  await rested(page);
  await rested(page);
  expect((await drawn(page)).whole).toBe(n.whole);
  // A lost card: all of it anew.
  const lost = await page.evaluate(() => { const r = (window as any).__app.renderer; r.beneath.forgetDrawn(); r.wake(); return r.beneath.drawn.whole; });
  await rested(page);
  expect((await drawn(page)).whole).toBe(lost + 1);
});

const list = (page: Page) => page.locator('nav.floors-list');
const rowsOf = (page: Page) => list(page).locator('.floor-row');
/** The Crossing Inn's ground floor as a project of one map, shown whole. */
async function inn(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, { session } = w.__shell.actions, doc = new w.__templates.MapBuilder('The Inn', 24, 16, 'grass').room(9, 7, 16, 12, { floor: 'wood-planks', roof: 'thatch' }).room(17, 8, 20, 12, { floor: 'wood-planks', roof: 'slate' }).room(2, 2, 5, 5, { floor: 'flagstone' }).doc;
    session.addMap(doc);
    session.deleteMap(session.maps[0].id);
    await w.__app.renderer.settled();
  });
}
const openName = (page: Page) => page.evaluate(() => (window as any).__app.doc.name);
const at = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => { const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);

test('floors are added from the Edit menu and the list, and opened with a click or a key', async ({ page }) => {
  await inn(page);
  await expect(list(page)).toBeHidden();
  await page.keyboard.press('PageUp');
  expect(await openName(page)).toBe('The Inn');
  await page.locator('[data-tool="light"]').click();
  await page.evaluate(() => (window as any).__app.renderer.viewport.setView({ zoom: 0.4, offset: { x: 33, y: 21 } }));
  await page.locator('[data-menu="edit"]').click();
  await expect(page.locator('div.menu [data-action="floor-below"]')).toHaveText('Floor below');
  await page.locator('div.menu [data-action="floor-above"]').click();
  await expect(rowsOf(page)).toHaveText(['Upper floor', 'Ground floor']);
  await expect(list(page).locator('[aria-current]')).toHaveText('Upper floor');
  expect(await page.evaluate(() => { const { __app: app } = window as any; return [app.renderer.viewport.view(), app.activeTool.id, app.doc.walls.length > 0]; })).toEqual([{ zoom: 0.4, offset: { x: 33, y: 21 } }, 'light', true]);
  await list(page).locator('[data-add-floor="below"]').click();
  await expect(rowsOf(page)).toHaveText(['Upper floor', 'Second upper floor', 'Ground floor']);
  await rowsOf(page).nth(2).click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  await page.keyboard.press('PageDown');
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  for (const name of ['Second upper floor', 'Upper floor', 'Upper floor']) {
    await page.keyboard.press('PageUp');
    await expect(list(page).locator('[aria-current]')).toHaveText(name);
  }
  // In a box the key is the box's.
  await page.locator('aside.library input[type="search"]').focus();
  await page.keyboard.press('PageDown');
  await frames(page);
  await expect(list(page).locator('[aria-current]')).toHaveText('Upper floor');
});

test('what is half done stays on its floor', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => (window as any).__app.addFloor('above'));
  await expect(rowsOf(page)).toHaveCount(2);
  const counts = () => page.evaluate(() => (window as any).__app.floors().map((d: any) => [d.walls.length, d.notes?.items.length ?? 0, d.objects.length]));
  const click = async (x: number, y: number) => { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); };
  const [up, down] = await counts();
  // A wall half drawn upstairs is finished there.
  await page.locator('[data-tool="wall"]').click();
  await click(2, 2);
  await click(6, 2);
  await page.keyboard.press('PageDown');
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  expect(await counts()).toEqual([[up[0] + 1, 0, 0], down]);
  await click(8, 3);
  await page.keyboard.press('Escape');
  expect(await counts()).toEqual([[up[0] + 1, 0, 0], down]);
  // A note being typed.
  await page.locator('[data-tool="text"]').click();
  await page.evaluate(() => { const { __app: app } = window as any; app.tools.text.kind = 'note'; app.settingsChanged(); });
  await click(7, 14);
  await page.keyboard.type('Rats');
  await rowsOf(page).first().click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Upper floor');
  expect(await counts()).toEqual([[up[0] + 1, 0, 0], [down[0], 1, 0]]);
  expect(await page.evaluate(() => (window as any).__app.floors()[1].notes.items[0].title)).toBe('Rats');
  // Something in the hand, and something on its way.
  await page.locator('[data-tool="select"]').click();
  await page.evaluate(() => { const { __app: app } = window as any; app.history.apply({ label: 'Crate', do: (d: any) => d.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 6, y: 14 }, rotation: 0, scale: 1, flipX: false, z: 0 }), undo: () => {} }); app.refresh(); });
  const a = await at(page, 6, 14), b = await at(page, 9, 14);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.keyboard.press('PageDown');
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  await page.mouse.move(b.x + 40, b.y, { steps: 3 });
  await page.mouse.up();
  expect(await counts()).toEqual([[up[0] + 1, 0, 1], [down[0], 1, 0]]);
  // Dropped up there, as one step of that floor.
  const crate = () => page.evaluate(() => (window as any).__app.floors()[0].objects[0].pos);
  expect(await crate()).toEqual({ x: 9, y: 14 });
  await page.keyboard.press('PageUp');
  await page.keyboard.press('Control+z');
  expect(await crate()).toEqual({ x: 6, y: 14 });
  await page.keyboard.press('PageDown');
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  // A saved room in the hand is let go of.
  await page.locator('[data-tab-button="saved"]').click();
  await page.locator('[data-part="ready"] .room-tile').first().click();
  await expect.poll(() => page.evaluate(() => (window as any).__app.roomInHand)).not.toBeNull();
  await page.keyboard.press('PageUp');
  await expect(list(page).locator('[aria-current]')).toHaveText('Upper floor');
  expect(await page.evaluate(() => (window as any).__app.roomInHand)).toBeNull();
  await click(3, 14);
  expect(await counts()).toEqual([[up[0] + 1, 0, 1], [down[0], 1, 0]]);
});

test('the list of maps keeps a building together', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => { const w = window as any; w.__shell.actions.session.addMap(w.__mapDoc.createMap({ name: 'Woods' })); });
  await openMapSwitcher(page);
  const maps = page.locator('section.map-switcher li.map'), more = (i: number) => maps.nth(i).locator('button.map-menu').click(), item = (name: string) => page.locator(`div.menu button[data-item="${name}"]`);
  await more(0);
  await item('Floor below').click();
  await expect(rowsOf(page)).toHaveText(['Ground floor', 'Cellar']);
  await expect(maps.locator('button.map-name')).toHaveText(['The Inn', 'The Inn, cellar', 'Woods']);
  await openMapSwitcher(page);
  await more(0);
  await expect(item('Move up')).toBeDisabled();
  await item('Move down').click();
  await expect(maps.locator('button.map-name')).toHaveText(['The Inn, cellar', 'The Inn', 'Woods']);
  await more(1);
  await expect(item('Move down')).toBeDisabled();
  await item('Delete').click();
  await page.click('dialog button[data-value="ok"]');
  await expect(maps).toHaveCount(2);
  await expect(list(page)).toBeHidden();
  expect(await page.evaluate(() => (window as any).__app.doc.floor)).toBeUndefined();
});

test('a floor that cannot be read is in both lists', async ({ page }) => {
  await inn(page);
  await page.evaluate(async () => {
    const w = window as any, { actions } = w.__shell, { session } = actions;
    await actions.addFloor('above');
    const e = session.entries[1];
    Object.assign(e, { doc: null, history: null, floor: { building: session.maps[0].floor.building, level: 0 }, raw: {}, problem: 'This map is damaged.' });
    session.renameProject('Broken');
  });
  await expect(rowsOf(page)).toHaveCount(2);
  await expect(rowsOf(page).nth(1)).toHaveAttribute('title', 'This map is damaged.');
  await rowsOf(page).nth(1).click({ force: true });
  await page.keyboard.press('PageDown');
  await frames(page);
  await expect(rowsOf(page).first()).toHaveAttribute('aria-current', 'true');
  await openMapSwitcher(page);
  await expect(page.locator('section.map-switcher li.map.broken')).toHaveCount(1);
});

test('eight floors in a small window with large letters: it scrolls, folds, and leaves the messages free', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await inn(page);
  await page.evaluate(async () => { const w = window as any; for (let i = 0; i < 7; i++) await w.__shell.actions.addFloor('above'); await w.__settings.set({ textSize: 'large' }); w.__app.notify('This message is a long one about something that takes more than a single line to say, so that it stands as high as it ever will.'); });
  await expect(rowsOf(page)).toHaveCount(8);
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const nav = await box('nav.floors-list'), note = await box('.map-notice');
  expect(nav.y + nav.height).toBeLessThanOrEqual(note.y);
  expect(await page.evaluate(() => { const r = document.querySelector('.floor-rows')!; return r.scrollHeight > r.clientHeight; })).toBe(true);
  await rowsOf(page).last().scrollIntoViewIfNeeded();
  await rowsOf(page).last().click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Ground floor');
  await page.setViewportSize({ width: 860, height: 520 });
  const width = await page.evaluate(() => document.querySelector('.stage')!.clientWidth);
  if (width < 420) {
    await expect(rowsOf(page).first()).toBeHidden();
    await list(page).locator('.floors-fold').click();
    await rowsOf(page).nth(6).click();
    await expect(list(page).locator('.floors-fold')).toHaveText('Upper floor');
    await expect(rowsOf(page).first()).toBeHidden();
  } else throw new Error(`The map area is ${width} px wide: too wide for this check`);
});

test('the list works with the keyboard alone', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => (window as any).__app.addFloor('above'));
  await rowsOf(page).nth(0).focus();
  await page.keyboard.press('Tab');
  await expect(rowsOf(page).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rowsOf(page).nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(rowsOf(page).nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(list(page).locator('[data-add-floor="below"]')).toBeFocused();
});

test('searching the Library for a floor offers one above and below', async ({ page }) => {
  await inn(page);
  const answer = page.locator('aside.library .library-answer');
  await page.fill('aside.library input[type="search"]', 'floor');
  await expect(answer.locator('button')).toHaveText(['Open Rooms', 'Floor above', 'Floor below'].map((t) => new RegExp(t)));
  await page.fill('aside.library input[type="search"]', 'cellar');
  await answer.locator('[data-add-floor="below"]').click();
  await expect(rowsOf(page)).toHaveText(['Ground floor', 'Cellar']);
});

test("the next floor's walls are a guide, on the screen only", async ({ page }) => {
  await openApp(page);
  await withoutList(page);
  await page.evaluate(() => {
    const w = window as any, { MapBuilder } = w.__templates;
    const g = new MapBuilder('Inn', 12, 9, 'grass').room(2, 2, 7, 6, { floor: 'wood-planks' }).doc, c = new MapBuilder('Inn, cellar', 12, 9, 'grass').fillRock().doc;
    g.objects.push({ id: 's', asset: 'starter:stairs-up', pos: { x: 5, y: 4 }, rotation: 30, scale: 1, flipX: false, z: 0 });
    g.floor = { building: 'b', level: 0 };
    c.floor = { building: 'b', level: -1 };
    const { session } = w.__shell.actions;
    session.addBuilding([g, c], 0);
    session.switchTo(session.building()[1].id);
    w.__app.setGridVisible(false);
  });
  /** How much of the wall at y = 2 from x 3 to 6 is in the accent's colour, and how thick it is there, in pixels. */
  const guide = () => page.evaluate(async () => {
    const { __app: app } = window as any, r = app.renderer;
    await r.settled();
    r.tick();
    r.app.render();
    const gl = r.pixi.gl, a = r.viewport.gridToScreen({ x: 3, y: 2 }), b = r.viewport.gridToScreen({ x: 6, y: 2 }), w = Math.round(b.x - a.x), px = new Uint8Array(w * 11 * 4);
    gl.readPixels(Math.round(a.x), gl.drawingBufferHeight - Math.round(a.y) - 5, w, 11, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const c = r.accent, is = (i: number) => [16, 8, 0].every((s, k) => Math.abs(px[i + k] - ((c >> s) & 255)) < 60);
    const cols = Array.from({ length: w }, (_, x) => Array.from({ length: 11 }, (_, y) => is((y * w + x) * 4)).filter(Boolean).length);
    return { part: cols.filter(Boolean).length / w, thick: Math.max(...cols) };
  });
  const seen = await guide();
  expect(seen.part).toBeGreaterThan(0.4);
  expect(seen.part).toBeLessThan(0.75);
  expect(seen.thick).toBeLessThanOrEqual(3);
  await page.evaluate(() => (window as any).__app.zoomBy(2));
  expect((await guide()).thick).toBeLessThanOrEqual(3);
  await page.evaluate(() => (window as any).__app.fitMap());
  // In no picture, and nothing to click.
  const pictures = () => page.evaluate(async () => {
    const w = window as any, p = await w.__export.prepareExport(w.__app, { kind: 'image', ppg: 70, format: 'png' });
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', p.data))].join();
  });
  const withGuide = await pictures();
  await page.locator('[data-tool="select"]').click();
  const p = await at(page, 4, 2);
  await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);

  const item = page.locator('div.menu [data-action="floor-guide"]');
  await page.locator('[data-menu="view"]').click();
  await expect(item).toContainText("Show the next floor's walls");
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await item.click();
  expect((await guide()).part).toBe(0);
  expect(await pictures()).toBe(withGuide);
  // The setting stays.
  await settingsSaved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__settings);
  expect(await page.evaluate(() => (window as any).__settings.get().floorGuide)).toBe(false);
});

test('the View menu has no guide on a map without floors', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-menu="view"]').click();
  await expect(page.locator('div.menu [data-action="grid"]')).toBeVisible();
  await expect(page.locator('div.menu [data-action="floor-guide"]')).toHaveCount(0);
});

/** Picks what is put on the open map: a starter piece at x,y. */
const setDown = (page: Page, asset: string, x: number, y: number, rotation = 0) => page.evaluate(([asset, x, y, rotation]) => {
  const { __app: app } = window as any, o = { id: `${asset}${x}`, asset: `starter:${asset}`, pos: { x, y }, rotation, scale: 1, flipX: false, z: 0 };
  app.setTool('select');
  app.history.apply({ label: 'Place', do: (d: any) => d.objects.push(o), undo: (d: any) => d.objects.splice(d.objects.indexOf(o), 1) });
  app.refresh();
  app.select([o.id]);
}, [asset, x, y, rotation] as const);
const stairsPart = (page: Page) => page.locator('aside.properties .stairs-part');
const picked = (page: Page) => page.evaluate(() => { const { __app: app } = window as any; return app.doc.objects.filter((o: any) => app.selected().includes(o.id)).map((o: any) => [o.asset, o.pos.x, o.pos.y, o.rotation, o.scale]); });

test('stairs are put on the next floor, and lead there and back', async ({ page }) => {
  await inn(page);
  await page.evaluate(async () => { const w = window as any; await w.__shell.actions.addFloor('below'); w.__shell.actions.stepFloor(1); await w.__shell.actions.idle(); });
  await setDown(page, 'stairs-down', 12, 9, 90);
  await page.evaluate(() => (window as any).__shell.actions.session.markSaved(null));
  await expect(stairsPart(page)).toContainText('Nothing matches them on Cellar yet.');
  await stairsPart(page).getByRole('button', { name: 'Put stairs there' }).click();
  await expect(stairsPart(page)).toContainText('They lead to Cellar.');
  expect(await page.evaluate(() => { const w = window as any; return [w.__shell.actions.session.dirty, w.__app.history.dirty, w.__app.floors()[1].objects.length]; })).toEqual([true, false, 1]);
  await page.evaluate(() => (window as any).__app.renderer.viewport.setView({ zoom: 0.5, offset: { x: 40, y: 30 } }));
  await stairsPart(page).getByRole('button', { name: 'Go there' }).click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Cellar');
  expect(await picked(page)).toEqual([['starter:stairs-up', 12, 9, 270, 1]]);
  expect(await page.evaluate(() => (window as any).__app.renderer.viewport.view())).toEqual({ zoom: 0.5, offset: { x: 40, y: 30 } });
  await expect(stairsPart(page)).toContainText('They lead to Ground floor.');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(0);
});

test('the other floor shows at once what was put on it, and a file saved then holds it', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => (window as any).__app.addFloor('above'));
  await expect(rowsOf(page)).toHaveCount(2);
  await rested(page);
  const before = await drawn(page), guided = () => page.evaluate(() => (window as any).__app.renderer.guide.children[0].geometry.getIndex().data.length), lines = await guided();
  await setDown(page, 'stairs-down', 12, 9);
  await stairsPart(page).getByRole('button', { name: 'Put stairs there' }).click();
  await rested(page);
  expect((await drawn(page)).whole).toBeGreaterThan(before.whole);
  // The four sides of the stairs.
  expect(await guided()).toBe(lines + 4 * 6);
  const saved = await page.evaluate(() => { const { session } = (window as any).__shell.actions; return session.toArchive().maps.map((m: any) => m.doc.objects.map((o: any) => o.asset)); });
  expect(saved).toEqual([['starter:stairs-down'], ['starter:stairs-up']]);
});

test('spiral stairs lead both ways; several things and other things lead nowhere', async ({ page }) => {
  await inn(page);
  await setDown(page, 'spiral-stairs', 12, 9);
  await expect(stairsPart(page).locator('button')).toHaveText(['Add a floor above', 'Add a floor below']);
  await stairsPart(page).getByRole('button', { name: 'Add a floor above' }).click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Upper floor');
  expect(await picked(page)).toEqual([['starter:spiral-stairs', 12, 9, 0, 1]]);
  await expect(stairsPart(page).locator('button')).toHaveText(['Add a floor above', 'Go there']);
  await stairsPart(page).getByRole('button', { name: 'Go there' }).click();
  await expect(stairsPart(page).locator('button')).toHaveText(['Go there', 'Add a floor below']);
  await page.evaluate(() => (window as any).__app.addFloor('below'));
  await page.keyboard.press('PageUp');
  await page.evaluate(() => (window as any).__app.select(['spiral-stairs12']));
  await expect(stairsPart(page).locator('p')).toHaveText(['They lead to Upper floor.', 'Nothing matches them on Cellar yet.']);
  await setDown(page, 'crate', 14, 9);
  await expect(page.locator('aside.properties .props h2')).toHaveText('Crate');
  await expect(stairsPart(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.select(['crate14', 'spiral-stairs12']));
  await expect(page.locator('aside.properties .props h2')).toHaveText('2 objects');
  await expect(stairsPart(page)).toHaveCount(0);
});

test('a trapdoor on a layer of the GM gets steps on one; why it cannot is said', async ({ page }) => {
  await inn(page);
  await setDown(page, 'trapdoor', 18.5, 10.5);
  await page.locator('[data-action="gm-only"]').click();
  await stairsPart(page).getByRole('button', { name: 'Add a floor below' }).click();
  await expect(list(page).locator('[aria-current]')).toHaveText('Cellar');
  expect(await picked(page)).toEqual([['starter:stairs-up', 18.5, 10.5, 0, 0.5]]);
  expect(await page.evaluate(() => { const { doc } = (window as any).__app; return doc.layers.find((l: any) => l.id === doc.objects[0].layer).gm; })).toBe(true);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('PageUp');
  await page.evaluate(() => { const w = window as any, cellar = w.__app.floors()[1]; cellar.layers.push({ id: 'g', kind: 'objects', name: 'GM only', gm: true, locked: true }); w.__app.select(['trapdoor18.5']); });
  await expect(stairsPart(page)).toContainText('Nothing matches it on Cellar yet.');
  await stairsPart(page).getByRole('button', { name: 'Put steps there' }).click();
  await expect(page.locator('.map-notice')).toContainText('GM only is locked on Cellar');
});

/** The inn with a cellar and an upper floor, secrets below and notes on two floors; what is saved lands in `__out`. */
async function innToExport(page: Page): Promise<void> {
  await inn(page);
  await page.evaluate(async () => {
    const w = window as any, { actions } = w.__shell, app = w.__app;
    await actions.addFloor('above');
    actions.stepFloor(-1);
    await actions.idle();
    await actions.addFloor('below');
    const [up, down, cellar] = app.floors(), note = (id: string, number: number, title: string) => ({ id, pos: { x: 3, y: 3 }, number, title, text: 'Text' });
    up.lights.push({ id: 'l', pos: { x: 11, y: 9 }, radius: 4, color: '#ffcc88', intensity: 1 });
    down.notes = { items: [note('a', 1, 'Bar')] };
    cellar.notes = { items: [note('b', 1, 'Rats')] };
    cellar.walls.push({ id: 'w', points: [{ x: 3, y: 3 }, { x: 6, y: 3 }, { x: 7, y: 3 }], kinds: ['wall', 'secret'] });
    app.refresh();
    w.__out = {}; w.__there = []; w.__asked = 0;
    app.platform.pickOutputFolder = async () => { w.__asked++; return w.__folder === null ? null : { label: 'Maps', has: async (n: string) => w.__there.includes(n), write: async (n: string, d: Uint8Array) => { if (n === w.__bad) throw 'The disk is full.'; w.__out[n] = d; } }; };
    app.platform.saveFile = async (n: string, d: Uint8Array) => { w.__out[n] = d; return n; };
  });
}
const out = (page: Page) => page.evaluate(() => Object.keys((window as any).__out));
const dialog = (page: Page) => page.locator('dialog[open]');
const answer = (page: Page, value: string) => page.click(`dialog[open] button[data-value="${value}"]`);

test('one export writes every floor, each with its own walls and lights', async ({ page }) => {
  await innToExport(page);
  await menuAction(page, 'export');
  const which = dialog(page).locator('[data-floors] button');
  await expect(which).toHaveText(['All 3 floors', 'Only this one']);
  await expect(which.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog(page).locator('[data-secrets="summary"]')).toHaveText('Hidden from players: 1 secret door, 2 notes.');
  await expect(dialog(page).locator('[data-roof-hint]')).toBeVisible();
  await expect(dialog(page).locator('.size')).toHaveText('Image size: 1680 × 1120 px (24 × 16 squares) for each floor');
  await which.last().click();
  await expect(dialog(page).locator('[data-secrets="summary"]')).toHaveText('Hidden from players: 1 secret door, 1 note.');
  await expect(dialog(page).locator('[data-roof-hint]')).toBeHidden();
  await which.first().click();
  await page.evaluate(() => { const w = window as any; w.__said = []; new MutationObserver(() => { const t = document.querySelector('[data-working]')?.textContent; if (t && w.__said.at(-1) !== t) w.__said.push(t); }).observe(document.body, { childList: true, subtree: true }); });
  await answer(page, 'ok');
  await expect(dialog(page)).toContainText('Export complete');
  await expect(dialog(page)).toContainText('Saved 3 maps to Maps. In Roll20, make a page for each floor, open its Page Menu and upload its file there. Squares lie the same on every page.');
  expect(await page.evaluate(() => [(window as any).__said, (window as any).__asked])).toEqual([['Floor 1 of 3', 'Floor 2 of 3', 'Floor 3 of 3'], 1]);
  expect(await out(page)).toEqual(['The Inn, upper floor.uvtt', 'The Inn.uvtt', 'The Inn (GM only).png', 'The Inn, cellar.uvtt', 'The Inn, cellar (GM only).png']);
  const each = await page.evaluate(() => { const w = window as any; return w.__app.floors().map((d: any) => { const u = JSON.parse(new TextDecoder().decode(w.__out[`${d.name}.uvtt`])); return [u.resolution.map_size, u.lights.length, u.line_of_sight.length > 0, u.portals.length]; }); });
  expect(each.map((e: any[]) => e[1])).toEqual([1, 0, 0]);
  expect(each.map((e: any[]) => e[0])).toEqual([1, 2, 3].map(() => ({ x: 24, y: 16 })));
  const lines = await page.evaluate(() => { const w = window as any, of = (n: string) => JSON.stringify(JSON.parse(new TextDecoder().decode(w.__out[n])).line_of_sight); return [of('The Inn, upper floor.uvtt'), of('The Inn.uvtt'), of('The Inn, cellar.uvtt')]; });
  expect(new Set(lines).size).toBe(3);
  await page.evaluate(() => { document.addEventListener('copy', () => {}, true); });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog(page).locator('[data-action="copy-notes"]').click();
  await expect(dialog(page).locator('[data-action="copy-notes"]')).toHaveText('Copied');
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '')).toBe('THE INN\n\n1. Bar\nText\n\n\nTHE INN, CELLAR\n\n1. Rats\nText');
});

test('files that are there are replaced only when the GM says so; a folder that fails says what is in it', async ({ page }) => {
  await innToExport(page);
  await page.evaluate(() => { (window as any).__there = ['The Inn.uvtt', 'The Inn, cellar.uvtt', 'The Inn, upper floor.uvtt', 'Other.uvtt']; });
  const start = async () => { await menuAction(page, 'export'); await answer(page, 'ok'); };
  await start();
  await expect(dialog(page).locator('h2')).toHaveText('Replace 3 files in Maps?');
  await answer(page, 'cancel');
  await expect(dialog(page)).toHaveCount(0);
  expect(await out(page)).toEqual([]);
  await page.evaluate(() => { const w = window as any; w.__there = []; w.__bad = 'The Inn (GM only).png'; });
  await start();
  await expect(dialog(page)).toContainText('2 of 5 files were saved in Maps: The Inn, upper floor.uvtt, The Inn.uvtt. Then this went wrong: The disk is full.');
  await answer(page, 'ok');
  // No folder, no files; and "all" is chosen again.
  await page.evaluate(() => { const w = window as any; w.__out = {}; w.__folder = null; });
  await menuAction(page, 'export');
  await dialog(page).locator('[data-floors] button').last().click();
  await answer(page, 'ok');
  await expect(dialog(page)).toContainText('Saved The Inn, cellar.uvtt');
  await answer(page, 'ok');
  expect(await page.evaluate(() => (window as any).__asked)).toBe(2);
  await start();
  await expect(dialog(page)).toHaveCount(0);
  expect(await out(page)).toEqual(['The Inn, cellar.uvtt', 'The Inn, cellar (GM only).png']);
});

test('floors of other sizes, too large ones, and one that cannot be opened', async ({ page }) => {
  await innToExport(page);
  await page.evaluate(() => { const w = window as any, [up] = w.__app.floors(); const big = w.__mapDoc.createMap({ width: 100, height: 100 }); Object.assign(up, { width: 100, height: 100, layers: big.layers, rooms: undefined, walls: [], lights: [] }); });
  await menuAction(page, 'export');
  const error = dialog(page).locator('p.error'), hint = dialog(page).getByText("These floors have different sizes, so their squares won't match in Roll20.");
  await expect(hint).toBeVisible();
  await dialog(page).locator('select[name="ppg"]').selectOption('175');
  await expect(error).toContainText('The Inn, upper floor: This image would be 17500 × 17500 px');
  await expect(dialog(page).locator('button[data-value="ok"]')).toBeDisabled();
  await dialog(page).locator('[data-floors] button').last().click();
  await expect(error).toHaveCount(0);
  await dialog(page).locator('[data-floors] button').first().click();
  await dialog(page).locator('[data-fix]').click();
  await expect(dialog(page).locator('select[name="ppg"]')).toHaveValue('140');
  await answer(page, 'cancel');
  await page.evaluate(() => {
    const w = window as any, { session } = w.__shell.actions, e = session.entries[0];
    Object.assign(e, { doc: null, history: null, floor: { building: session.maps[1].floor.building, level: 1 }, raw: {}, problem: 'Damaged.' });
    session.renameProject('Broken');
  });
  await menuAction(page, 'export');
  await expect(dialog(page).locator('[data-floors] button').first()).toHaveText('All 2 floors');
  await expect(dialog(page).locator('[data-left-out]')).toHaveText('The Inn, upper floor can’t be opened, so it is left out.');
  await answer(page, 'ok');
  await expect(dialog(page)).toContainText('Saved 2 maps to Maps.');
  await expect(dialog(page)).toContainText('The Inn, upper floor can’t be opened, so it was left out.');
});

test('a file over the free limit is told of by floor before the folder is asked for', async ({ page }) => {
  await innToExport(page);
  await page.evaluate(() => {
    const to = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, type, q) { to.call(this, (b) => done(b && type === 'image/png' ? new Blob([b, new Uint8Array(21 * 1024 * 1024)], { type }) : b), type, q); };
  });
  await menuAction(page, 'export');
  await answer(page, 'ok');
  await expect(dialog(page).locator('h2')).toHaveText('These files are large for a Free Roll20 account');
  await expect(dialog(page)).toContainText('The Inn, cellar: This file is ');
  expect(await page.evaluate(() => (window as any).__asked)).toBe(0);
  await answer(page, 'webp');
  await expect(dialog(page)).toContainText('Saved 3 maps to Maps.');
  expect(await out(page)).toEqual(['The Inn, upper floor.uvtt', 'The Inn.uvtt', 'The Inn (GM only).webp', 'The Inn, cellar.uvtt', 'The Inn, cellar (GM only).webp']);
});

test('a map without floors is exported as before', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => { const w = window as any; w.__saves = []; w.__app.platform.saveFile = async (n: string) => { w.__saves.push(n); return n; }; });
  await menuAction(page, 'export');
  await expect(dialog(page).locator('[data-floors]')).toHaveCount(0);
  await answer(page, 'ok');
  await expect(dialog(page)).toContainText('Saved The Inn.uvtt');
  expect(await page.evaluate(() => (window as any).__saves)).toEqual(['The Inn.uvtt']);
});
