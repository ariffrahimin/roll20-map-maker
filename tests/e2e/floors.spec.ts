import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, frames, openApp, pixelsAtGrid, resetView, type RGB } from './helpers';

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass), WATER = hex(SOLID_GROUNDS.water);

/** Opens a 10 x 6 map with grass in slot 0, open there, and water in slot 1 over squares 2..4 of row 2, thinner over 6..7. */
async function openFloor(page: Page): Promise<void> {
  await openApp(page);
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
  expect(await drawn(page)).toEqual({ whole: n.whole, part: n.part + 1 });
  await page.evaluate(() => (window as any).__app.fitView());
  await rested(page);
  await rested(page);
  expect((await drawn(page)).whole).toBe(n.whole);
  // A lost card: all of it anew.
  const lost = await page.evaluate(() => { const r = (window as any).__app.renderer; r.beneath.forgetDrawn(); r.wake(); return r.beneath.drawn.whole; });
  await rested(page);
  expect((await drawn(page)).whole).toBe(lost + 1);
});
