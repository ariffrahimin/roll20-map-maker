import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, frames, openApp, pixelAtGrid, pixelsAtGrid, pushForest, pushPath, type RGB } from './helpers';

type Pt = { x: number; y: number };
type PathIn = { id: string; points: Pt[]; style?: string; texture?: string; width?: number; edges?: number; bank?: boolean };

const STYLES = {
  'dirt-road': { style: 'dirt-road', texture: 'starter:dirt', width: 2, edges: 0.5, bank: false },
  'cobblestone-road': { style: 'cobblestone-road', texture: 'starter:cobblestone', width: 2, edges: 0.3, bank: false },
  trail: { style: 'trail', texture: 'starter:dirt', width: 1, edges: 0.7, bank: false },
  river: { style: 'river', texture: 'starter:water', width: 3, edges: 0.5, bank: true },
} as const;

// The presets use the starter textures (the panel tests check that); drawing tests swap in solid colours.
const SOLID: Record<string, string> = { 'starter:dirt': 'user:dirt', 'starter:cobblestone': 'user:cobblestone', 'starter:water': 'user:water' };

const path = (style: keyof typeof STYLES, p: PathIn) => ({ ...STYLES[style], texture: SOLID[STYLES[style].texture], ...p, style: p.style ?? (Object.keys(p).some((k) => k in STYLES[style] && k !== 'style') ? 'custom' : style) });

const close = (a: RGB, b: RGB, tol: number) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
const lum = (c: RGB) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
const show = (c: RGB) => `(${c.r}, ${c.g}, ${c.b})`;

/** A 20x20 map on solid green, grid hidden, one square = 70 px, with (gx, gy) near the canvas centre. */
async function setup(page: Page, gx = 10, gy = 10): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 20, height: 20 }));
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.renderer.setGridVisible(false);
  });
  await lookAt(page, gx, gy);
}

async function lookAt(page: Page, gx: number, gy: number): Promise<void> {
  await page.evaluate(async ([gx, gy]) => {
    const app = (window as any).__app;
    const { width, height } = app.renderer.screenSize;
    app.renderer.viewport.zoom = 1;
    app.renderer.viewport.offset = { x: Math.round(width / 2 - gx * 70), y: Math.round(height / 2 - gy * 70) };
    app.refresh();
    await app.renderer.settled();
  }, [gx, gy]);
  await frames(page);
}

async function clearPaths(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.paths = [];
    app.refresh();
  });
  await frames(page);
}

/** Paint squares x0..x1-1, y0..y1-1 of the ground solid with a texture (slot 1). */
async function paintGround(page: Page, texture: string, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  await page.evaluate(async ([texture, x0, y0, x1, y1]) => {
    const app = (window as any).__app;
    const doc = app.doc;
    doc.layers[0].ground.slots[1] = texture;
    const N = 16;
    const mw = doc.width * N;
    for (let my = (y0 as number) * N; my < (y1 as number) * N; my++) for (let mx = (x0 as number) * N; mx < (x1 as number) * N; mx++) {
      const i = (my * mw + mx) * 4;
      doc.layers[0].ground.weights[0][i] = 0;
      doc.layers[0].ground.weights[0][i + 1] = 255;
    }
    app.refresh();
    app.markGroundDirty();
    await app.renderer.settled();
  }, [texture, x0, y0, x1, y1] as const);
  await frames(page);
}

/** On-screen pixels down a column at grid x, from gy0 to gy1 (one per screen pixel). */
async function column(page: Page, gx: number, gy0: number, gy1: number): Promise<RGB[]> {
  await frames(page);
  const clip = await page.evaluate(([x, y0, y1]) => {
    const app = (window as any).__app;
    const a = app.renderer.viewport.gridToScreen({ x, y: y0 });
    const b = app.renderer.viewport.gridToScreen({ x, y: y1 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: Math.floor(r.left + a.x), y: Math.floor(r.top + a.y), width: 1, height: Math.floor(b.y - a.y) };
  }, [gx, gy0, gy1]);
  const png = decodePng(await page.screenshot({ clip }));
  const out: RGB[] = [];
  for (let i = 0; i < png.height; i++) out.push({ r: png.data[i * 4], g: png.data[i * 4 + 1], b: png.data[i * 4 + 2] });
  return out;
}

const straightRoad = (id = 'road', extra: Partial<PathIn> = {}) => path('dirt-road', { id, points: [{ x: 2, y: 10 }, { x: 18, y: 10 }], edges: 0, ...extra });

test('a dirt road draws dirt that lines up with painted dirt', async ({ page }) => {
  await setup(page, 7.3, 10);
  const grass = await pixelAtGrid(page, 7.3, 10);
  await pushPath(page, straightRoad());
  const road = await pixelAtGrid(page, 7.3, 10);
  await clearPaths(page);
  await paintGround(page, 'user:dirt', 2, 5, 15, 15);
  const dirt = await pixelAtGrid(page, 7.3, 10);
  expect(close(grass, dirt, 6), 'grass and dirt differ').toBe(false);
  expect(close(road, dirt, 6), `${show(road)} vs painted ${show(dirt)}`).toBe(true);
});

test('the edge is soft', async ({ page }) => {
  await setup(page, 7.3, 10);
  await pushPath(page, straightRoad());
  const edge = await pixelAtGrid(page, 7.3, 11.0);
  const beyond = await pixelAtGrid(page, 7.3, 11.15);
  await clearPaths(page);
  const grassEdge = await pixelAtGrid(page, 7.3, 11.0);
  const grassBeyond = await pixelAtGrid(page, 7.3, 11.15);
  await paintGround(page, 'user:dirt', 2, 5, 15, 15);
  const dirtEdge = await pixelAtGrid(page, 7.3, 11.0);
  // Grass and dirt are about as bright as each other, so compare the channel they differ in most.
  const ch = (['r', 'g', 'b'] as const).reduce((a, k) => (Math.abs(grassEdge[k] - dirtEdge[k]) > Math.abs(grassEdge[a] - dirtEdge[a]) ? k : a), 'r' as 'r' | 'g' | 'b');
  const [lo, hi] = [grassEdge[ch], dirtEdge[ch]].sort((a, b) => a - b);
  expect(hi - lo, 'grass and dirt differ').toBeGreaterThan(20);
  expect(edge[ch], `${show(edge)} between grass ${show(grassEdge)} and dirt ${show(dirtEdge)}`).toBeGreaterThan(lo + 2);
  expect(edge[ch]).toBeLessThan(hi - 2);
  expect(close(beyond, grassBeyond, 6), `${show(beyond)} vs grass ${show(grassBeyond)}`).toBe(true);
});

test('the same path drawn twice looks like one', async ({ page }) => {
  await setup(page, 7.3, 10);
  const river = (id: string) => path('river', { id, style: 'river', points: [{ x: 2, y: 9 }, { x: 8, y: 10 }, { x: 18, y: 10.5 }] });
  await pushPath(page, river('a'));
  const one = await column(page, 7.3, 8, 12);
  await pushPath(page, river('b'));
  const two = await column(page, 7.3, 8, 12);
  // The column runs from grass through the soft edge and bank into the water.
  expect(one.some((c) => c.b > c.r + 40), 'the river is drawn').toBe(true);
  one.forEach((c, i) => expect(close(c, two[i], 2), `row ${i}: ${show(c)} vs ${show(two[i])}`).toBe(true));
});

test('crossing rivers show no bank across the crossing', async ({ page }) => {
  await setup(page, 10, 10);
  await pushPath(page, path('river', { id: 'h', style: 'river', points: [{ x: 2, y: 10 }, { x: 18, y: 10 }] }));
  await pushPath(page, path('river', { id: 'v', style: 'river', points: [{ x: 10, y: 2 }, { x: 10, y: 18 }] }));
  // The centre, and spots in one river's bank band that lie well inside the other river.
  const spots: [number, number][] = [[10, 10], [10, 11.4], [11.4, 10], [10, 8.6]];
  const got: RGB[] = [];
  for (const [x, y] of spots) got.push(await pixelAtGrid(page, x, y));
  await clearPaths(page);
  await paintGround(page, 'user:water', 4, 4, 16, 16);
  for (let i = 0; i < spots.length; i++) {
    const ref = await pixelAtGrid(page, ...spots[i]);
    expect(close(got[i], ref, 6), `at ${spots[i]}: ${show(got[i])} vs water ${show(ref)}`).toBe(true);
  }
});

test('a river bank is darker near the edge', async ({ page }) => {
  await setup(page, 7.3, 10);
  // Edges 0 so the edge is exactly 1.5 squares from the centre line.
  await pushPath(page, path('river', { id: 'r', points: [{ x: 2, y: 10 }, { x: 18, y: 10 }], edges: 0 }));
  const bank = await pixelAtGrid(page, 7.3, 11.4);
  const mid = await pixelAtGrid(page, 7.3, 10);
  await clearPaths(page);
  await paintGround(page, 'user:water', 2, 5, 15, 15);
  const waterBank = await pixelAtGrid(page, 7.3, 11.4);
  const waterMid = await pixelAtGrid(page, 7.3, 10);
  expect(lum(bank), `${show(bank)} vs water ${show(waterBank)}`).toBeLessThan(0.8 * lum(waterBank));
  expect(close(mid, waterMid, 6), `${show(mid)} vs water ${show(waterMid)}`).toBe(true);
});

test('a later texture draws over an earlier one', async ({ page }) => {
  await setup(page, 10, 10);
  await pushPath(page, path('dirt-road', { id: 'dirt', style: 'dirt-road', points: [{ x: 2, y: 10 }, { x: 18, y: 10 }] }));
  await pushPath(page, path('cobblestone-road', { id: 'cobble', style: 'cobblestone-road', points: [{ x: 10, y: 2 }, { x: 10, y: 18 }] }));
  const crossing = await pixelAtGrid(page, 10, 10);
  await clearPaths(page);
  await paintGround(page, 'user:dirt', 4, 4, 16, 16);
  const dirt = await pixelAtGrid(page, 10, 10);
  await paintGround(page, 'user:cobblestone', 4, 4, 16, 16);
  const cobble = await pixelAtGrid(page, 10, 10);
  expect(close(dirt, cobble, 6), 'dirt and cobblestone differ').toBe(false);
  expect(close(crossing, cobble, 6), `${show(crossing)} vs cobblestone ${show(cobble)}`).toBe(true);
});

test("editing one end doesn't change the other end", async ({ page }) => {
  await setup(page, 15, 10);
  const pts = Array.from({ length: 10 }, (_, i) => ({ x: 2 + i * 1.8, y: 10 + (i % 2 ? 0.8 : -0.8) }));
  await pushPath(page, path('trail', { id: 't', points: pts, edges: 1 }));
  const last = pts[pts.length - 1];
  const offsets = [-0.35, 0, 0.35];
  const grid = () => pixelsAtGrid(page, offsets.flatMap((dy) => offsets.map((dx): [number, number] => [last.x + dx, last.y + dy])));
  const before = await grid();
  await page.evaluate(async () => {
    const app = (window as any).__app;
    const p = app.doc.paths[0];
    // A new path object with a new points array, as commands do.
    app.doc.paths = [{ ...p, points: [{ x: p.points[0].x + 1, y: p.points[0].y }, ...p.points.slice(1)] }];
    app.refresh();
    await app.renderer.settled();
  });
  const after = await grid();
  before.forEach((c, i) => expect(close(c, after[i], 2), `pixel ${i}: ${show(c)} vs ${show(after[i])}`).toBe(true));
  // And the moved end did change.
  await lookAt(page, 4, 10);
  const moved = await pixelAtGrid(page, 1.8, 9.2);
  await page.evaluate(async (pts) => {
    const app = (window as any).__app;
    app.doc.paths = [{ ...app.doc.paths[0], points: pts }];
    app.refresh();
    await app.renderer.settled();
  }, pts);
  expect(close(moved, await pixelAtGrid(page, 1.8, 9.2), 6)).toBe(false);
});

test('paths draw below scatter props and hand-placed props', async ({ page }) => {
  await setup(page, 10, 10);
  // A forest just below the road: props whose centres are off the road but whose art reaches over it.
  await pushForest(page, 'f', 2, 11, 18, 13);
  const inst: { asset: string; pos: Pt }[] = await page.evaluate(() => (window as any).__app.renderer.scatter.instancesOf('f'));
  const tree = inst.filter((i) => i.asset === 'starter:tree' && i.pos.x > 4 && i.pos.x < 16).sort((a, b) => a.pos.y - b.pos.y)[0];
  expect(tree && tree.pos.y > 11 && tree.pos.y < 11.5, 'a tree just below the road').toBe(true);
  const spot: [number, number] = [tree.pos.x, 10.9];
  const forestOnly = await pixelAtGrid(page, ...spot);
  await pushPath(page, straightRoad());
  const both = await pixelAtGrid(page, ...spot);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.scatter = [];
    app.refresh();
  });
  const roadOnly = await pixelAtGrid(page, ...spot);
  expect(close(forestOnly, roadOnly, 6), 'the spot is on the tree').toBe(false);
  expect(close(both, forestOnly, 6), `forest over road ${show(both)} vs forest ${show(forestOnly)}`).toBe(true);

  // A prop placed on the road covers it (a solid one, so the test doesn't depend on the crate art).
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'user:red', pos: { x: 7.5, y: 10 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    await app.renderer.settled();
  });
  const crateOnRoad = await pixelAtGrid(page, 7.5, 10);
  await clearPaths(page);
  const crate = await pixelAtGrid(page, 7.5, 10);
  expect(close(crate, roadOnly, 6), 'the crate differs from the road').toBe(false);
  expect(close(crateOnRoad, crate, 6), `crate on road ${show(crateOnRoad)} vs crate ${show(crate)}`).toBe(true);
});

test('a missing texture draws grey', async ({ page }) => {
  await setup(page, 10, 10);
  await pushPath(page, straightRoad('m', { texture: 'user:does-not-exist' }));
  const c = await pixelAtGrid(page, 10, 10);
  expect(close(c, { r: 128, g: 128, b: 128 }, 6), show(c)).toBe(true);
});

test('a path with repeated points draws without spikes', async ({ page }) => {
  await setup(page, 7.5, 5);
  const grass = [await pixelAtGrid(page, 7, 2), await pixelAtGrid(page, 7, 8)];
  await pushPath(page, path('dirt-road', { id: 'd', style: 'dirt-road', points: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5.001, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 5 }] }));
  expect(close(await pixelAtGrid(page, 7, 2), grass[0], 6)).toBe(true);
  expect(close(await pixelAtGrid(page, 7, 8), grass[1], 6)).toBe(true);
  // ...and it is drawn.
  expect(close(await pixelAtGrid(page, 7, 5), grass[0], 6)).toBe(false);
});

test('nothing is drawn outside the map', async ({ page }) => {
  await setup(page, 20, 10);
  const outside = await pixelAtGrid(page, 20.5, 10);
  const inside = await pixelAtGrid(page, 19.5, 10);
  await pushPath(page, straightRoad('long', { points: [{ x: -10, y: 10 }, { x: 30, y: 10 }] }));
  const outsideNow = await pixelAtGrid(page, 20.5, 10);
  expect(close(outsideNow, outside, 2), `${show(outsideNow)} vs ${show(outside)}`).toBe(true);
  expect(close(await pixelAtGrid(page, 19.5, 10), inside, 6), 'drawn inside').toBe(false);
});

test('a selected path is outlined', async ({ page }) => {
  await setup(page, 7.3, 10);
  await pushPath(page, straightRoad());
  const before = await pixelAtGrid(page, 7.3, 10);
  await page.evaluate(() => (window as any).__app.select(['road']));
  const c = await pixelAtGrid(page, 7.3, 10);
  // The outline is the light theme's accent, #9c2e1b.
  const off = Math.max(Math.abs(c.r - 0x9c), Math.abs(c.g - 0x2e), Math.abs(c.b - 0x1b));
  expect(off <= 60, `${show(c)} (was ${show(before)})`).toBe(true);
});

test('redrawing around an edited path gives exactly the full redraw', async ({ page }) => {
  await setup(page, 10, 10);
  // Crossing dirt paths (one group) and a river (its own group, with a bank) crossing them.
  await pushPath(page, path('dirt-road', { id: 'a', points: [{ x: 2, y: 4 }, { x: 10, y: 9 }, { x: 18, y: 6 }] }));
  await pushPath(page, path('trail', { id: 'b', points: [{ x: 4, y: 15 }, { x: 9, y: 8 }, { x: 12, y: 2 }] }));
  await pushPath(page, path('dirt-road', { id: 'c', points: [{ x: 2, y: 17 }, { x: 18, y: 17 }] }));
  await pushPath(page, path('river', { id: 'r', points: [{ x: 15, y: 1 }, { x: 11, y: 10 }, { x: 16, y: 19 }] }));
  const r = await page.evaluate(async () => {
    const app = (window as any).__app;
    const r20 = app.renderer as any;
    const pixi = r20.pixi;
    const layer = r20.stack.views.get('objects').paths; // the bottom object layer's paths
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    const coverage = () => [...layer.groups.values()].map((g: any) => Array.from(pixi.extract.pixels(g.coverage).pixels as Uint8ClampedArray));
    const partial: boolean[] = [];
    const render = pixi.render.bind(pixi);
    pixi.render = (o: any) => {
      if (o?.target && o.clear === false) partial.push(true);
      return render(o);
    };
    const before = coverage();
    // Bend a and the river, as a point drag would (new objects, new point arrays).
    for (const [id, i, to] of [['a', 1, { x: 9, y: 11 }], ['r', 1, { x: 12.5, y: 9 }]] as const) {
      const k = app.doc.paths.findIndex((p: any) => p.id === id);
      const p = app.doc.paths[k];
      const points = p.points.slice();
      points[i] = to;
      app.doc.paths[k] = { ...p, points };
      app.refresh();
      await frame();
      await frame();
    }
    const edited = coverage();
    for (const g of layer.groups.values()) (g as any).drawnFor = '';
    await frame();
    await frame();
    pixi.render = render;
    const full = coverage();
    const diff = (x: number[][], y: number[][]) => x.reduce((n, a, gi) => n + a.reduce((m, v, i) => m + (v !== y[gi][i] ? 1 : 0), 0), 0);
    return { partial: partial.length, changed: diff(before, edited), mismatched: diff(edited, full), groups: full.length };
  });
  expect(r.groups).toBe(2);
  expect(r.partial, 'the edits were drawn by region').toBeGreaterThanOrEqual(2);
  expect(r.changed, 'the edits changed the coverage').toBeGreaterThan(1000);
  expect(r.mismatched, 'region redraws equal a full redraw').toBe(0);
});

// ---- Toolbar and panel ----

const gridToPage = (page: Page, gx: number, gy: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app;
  const s = app.renderer.viewport.gridToScreen({ x, y });
  const r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [gx, gy]);

async function clickAt(page: Page, gx: number, gy: number): Promise<void> {
  const p = await gridToPage(page, gx, gy);
  await page.mouse.click(p.x, p.y);
}

/** Draws a road with three clicks and Enter, with the Paths tool. */
async function drawRoad(page: Page): Promise<void> {
  await page.keyboard.press('p');
  await clickAt(page, 5.5, 12.5);
  await clickAt(page, 9, 13.5);
  await clickAt(page, 14.5, 12.5);
  await page.keyboard.press('Enter');
  await frames(page);
}

const docPaths = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__app.doc.paths ?? [])));
const undo = async (page: Page) => { await page.evaluate(() => (window as any).__app.undo()); await frames(page); };
const slide = (page: Page, sel: string, v: string, release = true) => page.locator(sel).evaluate((el: HTMLInputElement, [v, release]) => {
  el.value = v as string;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  if (release) el.dispatchEvent(new Event('change', { bubbles: true }));
}, [v, release] as const);
/** Number of undo steps recorded (History keeps them in a private list). */
const historyLength = (page: Page) => page.evaluate(() => (window as any).__app.history.done.length);

test('the toolbar has Paths after Scatter', async ({ page }) => {
  await setup(page);
  const tools = await page.locator('.tool-rail [data-tool]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tool));
  expect(tools.indexOf('path')).toBe(tools.indexOf('scatter') + 1);
  await expect(page.locator('[data-tool="path"]')).toHaveAttribute('title', 'Paths (P)');
  await page.keyboard.press('p');
  await expect(page.locator('[data-tool="path"]')).toHaveClass(/active/);
});

test('drawing a road with clicks and Enter', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  const paths = await docPaths(page);
  expect(paths).toHaveLength(1);
  expect(paths[0].points).toHaveLength(3);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([paths[0].id]);
  await expect(page.locator('.properties h2', { hasText: /^Dirt road$/ })).toBeVisible();
  await expect(page.locator('.properties h2', { hasText: 'New road or river' })).toHaveCount(0);
});

test('choosing River sets its values in one undo step', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  const before = (await docPaths(page))[0];
  await page.locator('select[data-path-style]').selectOption('river');
  expect((await docPaths(page))[0]).toMatchObject(STYLES.river);
  await undo(page);
  const back = (await docPaths(page))[0];
  expect(back).toMatchObject(STYLES['dirt-road']);
  expect(back).toEqual(before);
});

test('changing width by hand shows Custom', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  await slide(page, '[data-path-width]', '4');
  expect((await docPaths(page))[0]).toMatchObject({ width: 4, style: 'custom' });
  await expect(page.locator('select[data-path-style]')).toHaveValue('custom');
  await page.locator('[data-path-bank]').check();
  expect((await docPaths(page))[0]).toMatchObject({ bank: true, style: 'custom' });
  await page.locator('select[data-path-texture]').selectOption('starter:water');
  expect((await docPaths(page))[0]).toMatchObject({ texture: 'starter:water', style: 'custom' });
});

test('a width slider drag is one undo step', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  const steps = await historyLength(page);
  await slide(page, '[data-path-width]', '3', false);
  await slide(page, '[data-path-width]', '5', false);
  // Live preview: the document shows the dragged width before release.
  expect((await docPaths(page))[0].width).toBe(5);
  await slide(page, '[data-path-width]', '5');
  expect((await docPaths(page))[0]).toMatchObject({ width: 5, style: 'custom' });
  expect(await historyLength(page)).toBe(steps + 1);
  await undo(page);
  expect((await docPaths(page))[0]).toMatchObject({ width: 2, style: 'dirt-road' });
  // A release at the starting value records nothing.
  const n = await historyLength(page);
  await slide(page, '[data-path-width]', '2.5', false);
  await slide(page, '[data-path-width]', '2', true);
  expect(await historyLength(page)).toBe(n);
  expect((await docPaths(page))[0]).toMatchObject({ width: 2, style: 'dirt-road' });
});

test("the panel for a new road edits the next path's settings and never the defaults", async ({ page }) => {
  await setup(page);
  await page.keyboard.press('p');
  await expect(page.locator('.properties h2', { hasText: 'New road or river' })).toBeVisible();
  await expect(page.locator('[data-action="delete-selection"]')).toHaveCount(0);
  await expect(page.getByText('Click to add points. Double-click or Enter to finish. Esc cancels.')).toBeVisible();
  await page.locator('select[data-path-style]').selectOption('stream');
  await slide(page, '[data-path-edges]', '0.9');
  await drawRoad(page);
  const [p] = await docPaths(page);
  expect(p).toMatchObject({ texture: 'starter:water', width: 1, edges: 0.9, bank: true, style: 'custom' });
  const defaults = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__pathDefaults())));
  expect(defaults).toEqual(STYLES['dirt-road']);
});

test('Delete removes a road', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  await page.locator('[data-action="delete-selection"]').click();
  expect(await docPaths(page)).toHaveLength(0);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);
  await undo(page);
  expect(await docPaths(page)).toHaveLength(1);
});

test('the panel lists imported ground textures', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  await expect(page.locator('select[data-path-texture] option[value="user:mud"]')).toHaveCount(0);
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    c.getContext('2d')!.fillRect(0, 0, 256, 256);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    const lib = (window as any).__app.library;
    lib.addEmbedded('user:mud', { id: 'user:mud', name: 'Mud', category: 'ground', group: '', pxPerSquare: 256, width: 256, height: 256 }, new Uint8Array(await blob.arrayBuffer()));
    // importFolder announces new assets like this; addEmbedded alone doesn't.
    for (const cb of lib.listeners) cb();
  });
  await expect(page.locator('select[data-path-texture] option[value="user:mud"]')).toHaveText('Mud');
  await page.locator('select[data-path-texture]').selectOption('user:mud');
  expect((await docPaths(page))[0]).toMatchObject({ texture: 'user:mud', style: 'custom' });
});

test('the New path section hides while any selected id is a path', async ({ page }) => {
  await setup(page);
  await drawRoad(page);
  const id = (await docPaths(page))[0].id;
  await page.evaluate(() => { const a = (window as any).__app; a.doc.objects.push({ id: 'o1', asset: 'starter:crate', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 0 }); });
  await page.evaluate((id) => (window as any).__app.select(['o1', id]), id);
  await expect(page.locator('.properties h2', { hasText: 'New road or river' })).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.select(['o1']));
  await expect(page.locator('.properties h2', { hasText: 'New road or river' })).toBeVisible();
});
