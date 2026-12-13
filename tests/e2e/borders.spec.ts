import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, openApp, resetView, type RGB } from './helpers';

// Water (slot 1) on the grass base (slot 0). "Water-ish" means more blue than red.
const waterish = (p: RGB) => p.b > p.r;
const grassy = (p: RGB) => p.g > p.b;
const sum = (p: RGB) => p.r + p.g + p.b;

async function setup(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.ground.slots[1] = 'starter:water';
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
        for (let c = 0; c < 4; c++) doc.ground.weights[0][i + c] = doc.ground.weights[1][i + c] = 0;
        if (mix) {
          doc.ground.weights[0][i] = 128;
          doc.ground.weights[slot >> 2][i + (slot & 3)] += 127;
        } else doc.ground.weights[slot >> 2][i + (slot & 3)] = 255;
      }
    }
    app.renderer.markGroundDirty();
  }, [x0, y0, x1, y1, slot, mix ? 1 : 0]);
}

async function borders(page: Page, on: boolean) {
  await page.evaluate((on) => {
    const app = (window as any).__app;
    app.doc.ground.borders = on;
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
