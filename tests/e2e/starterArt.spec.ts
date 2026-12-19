import { expect, test, type Page } from '@playwright/test';
import { addSolidGround, decodePng, frames, openApp, resetView } from './helpers';

const TEXTURES = ['grass', 'dirt', 'flagstone', 'cobblestone', 'wood-planks', 'sand', 'water', 'snow', 'cave-rock', 'mud'];
const PROPS: Record<string, [number, number]> = {
  crate: [1, 1], barrel: [1, 1], table: [2, 1], chair: [1, 1], bed: [1, 2], rock: [1, 1], tree: [2, 2], bush: [1, 1],
  chest: [1, 1], 'door-frame': [1, 1], bookshelf: [2, 1], 'torch-stand': [1, 1], well: [1, 1], campfire: [1, 1], statue: [1, 1],
};

type Shot = { data: Buffer; width: number; height: number };

/** Screenshot of the grid rectangle (x, y, w, h) in squares, at the current view. */
async function shotGrid(page: Page, x: number, y: number, w: number, h: number): Promise<Shot> {
  await frames(page);
  const clip = await page.evaluate(([x, y, w, h]) => {
    const app = (window as any).__app;
    const a = app.renderer.viewport.gridToScreen({ x, y });
    const b = app.renderer.viewport.gridToScreen({ x: x + w, y: y + h });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: Math.ceil(r.left + a.x), y: Math.ceil(r.top + a.y), width: Math.floor(b.x - a.x) - 1, height: Math.floor(b.y - a.y) - 1 };
  }, [x, y, w, h]);
  return decodePng(await page.screenshot({ clip }));
}

/** Screenshots of several grid rectangles at the current view, cut from one page screenshot. */
async function shotGrids(page: Page, rects: [number, number, number, number][]): Promise<Shot[]> {
  await frames(page);
  const clips: { x: number; y: number; width: number; height: number }[] = await page.evaluate((rects) => {
    const app = (window as any).__app;
    const r = app.renderer.canvas.getBoundingClientRect();
    return rects.map(([x, y, w, h]) => {
      const a = app.renderer.viewport.gridToScreen({ x, y });
      const b = app.renderer.viewport.gridToScreen({ x: x + w, y: y + h });
      return { x: Math.ceil(r.left + a.x), y: Math.ceil(r.top + a.y), width: Math.floor(b.x - a.x) - 1, height: Math.floor(b.y - a.y) - 1 };
    });
  }, rects);
  const x0 = Math.min(...clips.map((c) => c.x)), y0 = Math.min(...clips.map((c) => c.y));
  const x1 = Math.max(...clips.map((c) => c.x + c.width)), y1 = Math.max(...clips.map((c) => c.y + c.height));
  const all = decodePng(await page.screenshot({ clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }));
  return clips.map((c) => {
    const data = Buffer.alloc(c.width * c.height * 4);
    for (let y = 0; y < c.height; y++) {
      const from = ((c.y - y0 + y) * all.width + (c.x - x0)) * 4;
      all.data.copy(data, y * c.width * 4, from, from + c.width * 4);
    }
    return { data, width: c.width, height: c.height };
  });
}

const isMagenta = (s: Shot, i: number) => s.data[i] > 230 && s.data[i + 1] < 40 && s.data[i + 2] > 230;
const magentaCount = (s: Shot) => {
  let n = 0;
  for (let i = 0; i < s.data.length; i += 4) if (isMagenta(s, i)) n++;
  return n;
};
/** Spread of the green channel: a painted texture has detail, the blank placeholder has none. */
function spread(s: Shot): number {
  let lo = 255, hi = 0;
  for (let i = 1; i < s.data.length; i += 4) {
    lo = Math.min(lo, s.data[i]);
    hi = Math.max(hi, s.data[i]);
  }
  return hi - lo;
}

test('every starter texture and prop draws, none magenta', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 24, height: 12 }));
    app.renderer.setGridVisible(false);
  });
  await resetView(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.renderer.viewport.zoom = 0.5; // 35 px per square: the whole 24 x 12 map fits on screen
    app.renderer.refresh();
  });

  // Each texture over the whole map.
  for (const kind of TEXTURES) {
    await page.evaluate(async (id) => {
      const app = (window as any).__app;
      app.doc.layers[0].ground.slots[0] = id;
      app.refresh();
      await app.renderer.settled();
    }, `starter:${kind}`);
    const s = await shotGrid(page, 1, 1, 6, 6);
    expect(magentaCount(s), kind).toBe(0);
    expect(spread(s), kind).toBeGreaterThan(20);
  }

  // Each prop on grass, two squares apart; the prop must change its footprint.
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'starter:grass';
    app.refresh();
    await app.renderer.settled();
  });
  const spots = Object.entries(PROPS).map(([kind, [w, h]], i) => ({ kind, w, h, x: 1 + (i % 6) * 4, y: 1 + Math.floor(i / 6) * 4 }));
  const rects = spots.map((p): [number, number, number, number] => [p.x, p.y, p.w, p.h]);
  const before = await shotGrids(page, rects);
  await page.evaluate(async (spots) => {
    const app = (window as any).__app;
    spots.forEach((p, i) => app.doc.objects.push({
      id: 'o' + i, asset: 'starter:' + p.kind, pos: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, rotation: 0, scale: 1, flipX: false, z: i,
    }));
    app.refresh();
    await app.renderer.settled();
  }, spots);
  const after = await shotGrids(page, rects);
  for (const [k, p] of spots.entries()) {
    const s = after[k];
    const b = before[k];
    expect(magentaCount(s), p.kind).toBe(0);
    let changed = 0;
    for (let i = 0; i < s.data.length; i += 4) {
      const d = Math.abs(s.data[i] - b.data[i]) + Math.abs(s.data[i + 1] - b.data[i + 1]) + Math.abs(s.data[i + 2] - b.data[i + 2]);
      if (d > 60) changed++;
    }
    expect(changed / (s.width * s.height), p.kind).toBeGreaterThan(0.05);
  }

  // Every version of every starter image loads (the map uses version 0 only, so far).
  const missing: string[] = await page.evaluate(async (ids) => {
    const app = (window as any).__app;
    const { textures } = app.renderer;
    const out: string[] = [];
    for (const id of ids) {
      for (const v of [0, 1, 2]) {
        const t = await textures.get(id, v);
        const want = id === 'starter:tree' || id === 'starter:bush' || id === 'starter:rock' || ((id === 'starter:crate' || id === 'starter:barrel') && v < 2) || v === 0;
        if (textures.isMissing(t) === want) out.push(`${id}#${v}`);
      }
    }
    return out;
  }, [...TEXTURES, ...Object.keys(PROPS)].map((k) => `starter:${k}`));
  expect(missing).toEqual([]);
});

test("zoomed-out painted ground doesn't shimmer", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 100, height: 100 }));
    app.renderer.setGridVisible(false);
    const vp = app.renderer.viewport;
    vp.zoom = 0.1; // the minimum
    vp.offset = { x: 20, y: 20 };
    app.renderer.refresh();
    await app.renderer.settled();
  });
  const region = async () => {
    await frames(page);
    const r = await page.evaluate(() => (window as any).__app.renderer.canvas.getBoundingClientRect());
    return decodePng(await page.screenshot({ clip: { x: Math.round(r.left) + 120, y: Math.round(r.top) + 120, width: 200, height: 200 } }));
  };
  const zoom: number = await page.evaluate(() => (window as any).__app.renderer.viewport.zoom);
  expect(zoom).toBe(0.1);
  const a = await region();
  await page.evaluate(() => (window as any).__app.renderer.viewport.panBy(0.5, 0.5));
  const b = await region();
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) sum += Math.abs(a.data[i + c] - b.data[i + c]);
  const mean = sum / (200 * 200 * 3);
  console.log(`shimmer at minimum zoom, 0.5 px pan: mean |dRGB| ${mean.toFixed(2)}`);
  expect(mean).toBeLessThan(8);
});

test("zoomed-out hand-placed painted props don't sparkle", async ({ page }) => {
  await openApp(page);
  await addSolidGround(page, 'user:grass', '#2f7d32');
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 60, height: 60 }));
    app.doc.layers[0].ground.slots[0] = 'user:grass'; // plain ground: only the props can sparkle
    const kinds = ['tree', 'crate', 'barrel', 'rock', 'chest', 'statue'];
    let n = 0;
    for (let y = 1; y < 59; y += 2) for (let x = 1; x < 59; x += 2) {
      app.doc.objects.push({ id: 'p' + n, asset: 'starter:' + kinds[n % kinds.length], pos: { x: x + 0.3, y: y + 0.6 }, rotation: (n * 37) % 360, scale: 1, flipX: false, z: n });
      n++;
    }
    app.renderer.setGridVisible(false);
    const vp = app.renderer.viewport;
    vp.zoom = 0.1; // the minimum
    vp.offset = { x: 20, y: 20 };
    app.refresh();
    await app.renderer.settled();
  });
  const region = async () => {
    await frames(page);
    const r = await page.evaluate(() => (window as any).__app.renderer.canvas.getBoundingClientRect());
    return decodePng(await page.screenshot({ clip: { x: Math.round(r.left) + 120, y: Math.round(r.top) + 120, width: 200, height: 200 } }));
  };
  const zoom: number = await page.evaluate(() => (window as any).__app.renderer.viewport.zoom);
  expect(zoom).toBe(0.1);
  const a = await region();
  await page.evaluate(() => (window as any).__app.renderer.viewport.panBy(0.5, 0.5));
  const b = await region();
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) sum += Math.abs(a.data[i + c] - b.data[i + c]);
  const mean = sum / (200 * 200 * 3);
  console.log(`prop sparkle at minimum zoom, 0.5 px pan: mean |dRGB| ${mean.toFixed(2)}`);
  // Props without mipmaps measure 9.62 here; with them, 4.38.
  expect(mean).toBeLessThan(7);
});
