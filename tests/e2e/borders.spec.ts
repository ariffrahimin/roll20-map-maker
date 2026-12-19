import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, frames, openApp, pixelAtGrid, resetView, type RGB } from './helpers';

// Solid water (slot 1) on solid grass (slot 0). "Water-ish" means more blue than green.
const waterish = (p: RGB) => p.b > p.g;
const grassy = (p: RGB) => p.g > p.b;
const sum = (p: RGB) => p.r + p.g + p.b;

async function setup(page: Page) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.doc.layers[0].ground.slots[1] = 'user:water';
    app.renderer.refresh();
  });
  await resetView(page);
}

/** Make squares x0..x1 × y0..y1 (inclusive) solid in `slot`, or a 50/50 grass/slot blend when `mix` is set. */
async function paint(page: Page, x0: number, y0: number, x1: number, y1: number, slot: number, mix = false) {
  await page.evaluate(([x0, y0, x1, y1, slot, mix]) => {
    const app = (window as any).__app;
    const doc = app.doc;
    const mw = doc.width * 16;
    for (let my = y0 * 16; my < (y1 + 1) * 16; my++) {
      for (let mx = x0 * 16; mx < (x1 + 1) * 16; mx++) {
        const i = (my * mw + mx) * 4;
        for (let c = 0; c < 4; c++) doc.layers[0].ground.weights[0][i + c] = doc.layers[0].ground.weights[1][i + c] = 0;
        if (mix) {
          doc.layers[0].ground.weights[0][i] = 128;
          doc.layers[0].ground.weights[slot >> 2][i + (slot & 3)] += 127;
        } else doc.layers[0].ground.weights[slot >> 2][i + (slot & 3)] = 255;
      }
    }
    app.renderer.markGroundDirty();
  }, [x0, y0, x1, y1, slot, mix ? 1 : 0]);
}

async function borders(page: Page, on: boolean) {
  await page.evaluate((on) => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.borders = on;
    app.renderer.refresh();
  }, on);
}

/** One screenshot of the canvas; returns a lookup of the colour at a grid position (view reset: 70 px a square). */
async function shot(page: Page): Promise<(gx: number, gy: number) => RGB> {
  await frames(page);
  const box = await page.evaluate(() => {
    const r = (window as any).__app.renderer.canvas.getBoundingClientRect();
    return { x: Math.ceil(r.left), y: Math.ceil(r.top), left: r.left, top: r.top, width: Math.floor(r.width) - 1, height: Math.floor(r.height) - 1 };
  });
  const img = decodePng(await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } }));
  return (gx, gy) => {
    const px = Math.floor(box.left + gx * 70) - box.x, py = Math.floor(box.top + gy * 70) - box.y;
    const i = (py * img.width + px) * 4;
    return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
  };
}

const ys = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

test('the higher texture spills past the square edge; off gives the straight cut', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  const on = await shot(page);
  expect(waterish(on(7.05, 3.5))).toBe(true);
  expect(waterish(on(7.05, 6.5))).toBe(true);
  await borders(page, false);
  const off = await shot(page);
  expect(grassy(off(7.05, 3.5))).toBe(true);
  expect(grassy(off(7.05, 6.5))).toBe(true);
});

test('the border is ragged, not a straight line', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  const on = await shot(page);
  const water = ys(40, 2.1, 9.9).filter((y) => waterish(on(7.22, y))).length;
  expect(water).toBeGreaterThanOrEqual(4);
  expect(40 - water).toBeGreaterThanOrEqual(4);
});

test('a soft shadow falls on the lower texture', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  const on = await shot(page);
  await borders(page, false);
  const off = await shot(page);
  let darker = 0;
  for (const y of ys(40, 2.1, 9.9)) {   // the shadow only reaches 0.36 where the edge reaches far, so sample densely
    const a = sum(on(7.36, y)), b = sum(off(7.36, y));
    expect(a).toBeLessThanOrEqual(b + 3);
    if (b - a > 8) darker++;
  }
  expect(darker).toBeGreaterThanOrEqual(3);
});

test('nothing changes away from texture edges', async ({ page }) => {
  await setup(page);
  await paint(page, 0, 0, 4, 4, 1);
  const on = await shot(page);
  await borders(page, false);
  const off = await shot(page);
  for (const [x, y] of [[2.5, 2.5], [8.5, 8.5], [0.02, 2.5], [2.5, 0.02]]) {
    const a = on(x, y), b = off(x, y);
    expect([Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)].every((d) => d <= 2), `at ${x},${y}`).toBe(true);
  }
});

test('soft-brushed squares are left alone', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  await paint(page, 7, 2, 7, 9, 1, true);
  const on = await shot(page);
  await borders(page, false);
  const off = await shot(page);
  for (const x of [6.95, 7.05, 7.3]) {
    const a = on(x, 4.5), b = off(x, 4.5);
    expect([Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)].every((d) => d <= 2), `at ${x}`).toBe(true);
  }
});

test('a one-square path stays visible', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  await paint(page, 8, 2, 11, 9, 1);
  const on = await shot(page);
  for (const y of ys(8, 2.5, 9.5)) expect(grassy(on(7.5, y)), `at 7.5,${y}`).toBe(true);
});

test('undoing a painted square removes its border', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setTool('brush');
    Object.assign(app.tools.brush, { mode: 'squares', shape: 'pencil', squareSize: 1, slot: 1 });
  });
  const pt = await page.evaluate(() => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x: 5.5, y: 4.5 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(pt.x, pt.y);
  expect(waterish((await shot(page))(6.05, 4.5))).toBe(true);
  await page.evaluate(() => (window as any).__app.undo());
  expect(grassy((await shot(page))(6.05, 4.5))).toBe(true);
});

/** Solid red (slot 1) on solid green (slot 0), so colours can be checked exactly. */
async function setupSolid(page: Page) {
  await openApp(page);
  await addSolidAsset(page, 'user:green', '#00c800');
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:green';
    app.doc.layers[0].ground.slots[1] = 'user:red';
    app.renderer.refresh();
  });
  await resetView(page);
}

test('the top texture is not tinted along the old square edge', async ({ page }) => {
  await setupSolid(page);
  await paint(page, 0, 0, 1, 2, 1);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.renderer.viewport.zoom = 4;
    app.renderer.refresh();
    await app.renderer.settled();
  });
  for (const y of [0.5, 1.5, 2.5]) {
    const p = await pixelAtGrid(page, 1.99, y);
    expect(p.r, `at 1.99,${y}`).toBeGreaterThan(240);
    expect(p.g, `at 1.99,${y}`).toBeLessThan(20);
  }
});

test('the border tapers off next to a soft-brushed square instead of ending in a notch', async ({ page }) => {
  await setupSolid(page);
  await paint(page, 3, 2, 6, 9, 1);
  await paint(page, 7, 5, 7, 5, 1, true);
  const on = await shot(page);
  expect(on(7.05, 4.5).r).toBeGreaterThan(on(7.05, 4.5).g);    // full spill away from the soft square
  for (const [x, y] of [[7.05, 4.97], [7.05, 6.03]]) {
    const p = on(x, y);
    expect(p.g, `at ${x},${y}`).toBeGreaterThan(p.r);          // none right next to it
  }
});

test('borders stop at a wall', async ({ page }) => {
  await setup(page);
  await paint(page, 3, 2, 6, 9, 1);
  expect(waterish((await shot(page))(7.05, 3.5))).toBe(true);    // precondition: without the wall the water spills over x=7
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'w', points: [{ x: 7, y: 2 }, { x: 7, y: 10 }], kinds: ['wall'] });
    app.renderer.refresh();
    app.renderer.walls.visible = false;   // sample the ground under the wall, not the wall art
  });
  const on = await shot(page);
  for (const y of [3.5, 6.5]) {
    for (const x of [7.05, 7.2]) expect(grassy(on(x, y)), `at ${x},${y}`).toBe(true);
  }
});
