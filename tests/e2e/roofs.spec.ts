import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, decodePng, openApp, pixelAtGrid, resetView } from './helpers';

type RGB = { r: number; g: number; b: number };
const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass);

/** A 12x10 map of solid grass. */
async function grassMap(page: Page): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ width: 12, height: 10 });
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.borders = false;
    app.setDoc(doc);
  });
  await resetView(page);
}

/** Makes rooms over the box (x0,y0)-(x1,y1) inclusive with `roof`, as one undo step. */
async function room(page: Page, x0: number, y0: number, x1: number, y1: number, roof: string | null): Promise<void> {
  await page.evaluate(([x0, y0, x1, y1, roof]) => {
    const app = (window as any).__app;
    const rc = (window as any).__roomCommands;
    const squares = [];
    for (let y = y0 as number; y <= (y1 as number); y++) for (let x = x0 as number; x <= (x1 as number); x++) squares.push({ x, y });
    const { next } = rc.planRoomChange(app.doc, squares, 'add', roof);
    app.history.apply(rc.setRooms(next, app.doc.walls));
    app.refresh();
  }, [x0, y0, x1, y1, roof]);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

async function hideRoofs(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.find((l: { kind: string }) => l.kind === 'roofs').hidden = true;
    app.refresh();
  });
}

async function exportImage(page: Page): Promise<ReturnType<typeof decodePng>> {
  const b64: string = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return decodePng(Buffer.from(b64, 'base64'));
}
const pngAt = (img: ReturnType<typeof decodePng>, gx: number, gy: number): RGB => {
  const i = (Math.floor(gy * 70) * img.width + Math.floor(gx * 70)) * 4;
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
};

test('a roofed room is covered', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'thatch');
  expect(near(await pixelAtGrid(page, 3.5, 3.5), GRASS)).toBe(false);
  expect(near(await pixelAtGrid(page, 8.5, 1.5), GRASS)).toBe(true);
});

test('hiding Roofs shows the floor', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'slate');
  await hideRoofs(page);
  expect(near(await pixelAtGrid(page, 3.5, 3.5), GRASS)).toBe(true);
});

test('an export leaves out hidden roofs and keeps shown ones', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'wood');
  expect(near(pngAt(await exportImage(page), 3.5, 3.5), GRASS)).toBe(false);
  await hideRoofs(page);
  expect(near(pngAt(await exportImage(page), 3.5, 3.5), GRASS)).toBe(true);
});

test('roofs reshape when the rooms change', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'flat');
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(true);
  await room(page, 6, 2, 9, 4, 'flat');
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(false);
  await page.evaluate(() => (window as any).__app.undo());
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(true);
});
