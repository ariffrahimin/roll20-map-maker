import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidAsset, addSolidGrounds, decodePng, openApp, pixelAtGrid, resetView } from './helpers';

type RGB = { r: number; g: number; b: number };
const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass), WATER = hex(SOLID_GROUNDS.water), RED = hex('#ff0000'), BLUE = hex('#0000ff');

/** A 10x6 map on solid grass with a second paint layer "p2" (water in slot 0) above the base, painted over squares x0..x1-1 of row 1 with `weight`. */
async function twoPaintLayers(page: Page, x0 = 0, x1 = 3, weight = 255): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await addSolidAsset(page, 'user:blue', '#0000ff');
  await page.evaluate(([x0, x1, weight]) => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ width: 10, height: 6 });
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.borders = false;
    const n = 10 * 16 * 6 * 16 * 4;
    const ground = { slots: ['user:water', null, null, null, null, null, null, null], weights: [new Uint8ClampedArray(n), new Uint8ClampedArray(n)] };
    for (let my = 16; my < 32; my++) for (let mx = x0 * 16; mx < x1 * 16; mx++) ground.weights[0][(my * 160 + mx) * 4] = weight;
    doc.layers.splice(1, 0, { id: 'p2', kind: 'paint', name: 'Paint layer 2', ground });
    app.setDoc(doc);
  }, [x0, x1, weight]);
  await resetView(page);
}

async function edit(page: Page, fn: string): Promise<void> {
  await page.evaluate((src) => {
    const app = (window as any).__app;
    new Function('doc', src)(app.doc);
    app.refresh();
    app.renderer.markGroundDirty();
  }, fn);
  await resetView(page);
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

test('an upper paint layer covers the base where painted and shows it elsewhere', async ({ page }) => {
  await twoPaintLayers(page);
  expect(near(await pixelAtGrid(page, 1.5, 1.5), WATER)).toBe(true);
  expect(near(await pixelAtGrid(page, 5.5, 1.5), GRASS)).toBe(true);
  expect(near(await pixelAtGrid(page, 1.5, 3.5), GRASS)).toBe(true);
});

test('a half-coverage stroke blends with the layer below', async ({ page }) => {
  await twoPaintLayers(page, 0, 3, 128);
  const p = await pixelAtGrid(page, 1.5, 1.5);
  expect(near(p, GRASS)).toBe(false);
  expect(near(p, WATER)).toBe(false);
  expect(near(p, { r: (GRASS.r + WATER.r) / 2, g: (GRASS.g + WATER.g) / 2, b: (GRASS.b + WATER.b) / 2 }, 16)).toBe(true);
});

test('moving an object layer below a paint layer hides its objects under the paint', async ({ page }) => {
  await twoPaintLayers(page);
  await edit(page, "doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 1.5, y: 1.5 }, rotation: 0, scale: 0.8, flipX: false, z: 0 });");
  expect(near(await pixelAtGrid(page, 1.5, 1.5), RED)).toBe(true);
  // Objects goes from above p2 to between the base and p2.
  await edit(page, "const o = doc.layers.splice(2, 1)[0]; doc.layers.splice(1, 0, o);");
  expect(near(await pixelAtGrid(page, 1.5, 1.5), WATER)).toBe(true);
});

test('a hidden layer is not drawn', async ({ page }) => {
  await twoPaintLayers(page);
  await edit(page, "doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 6.5, y: 3.5 }, rotation: 0, scale: 0.8, flipX: false, z: 0 });");
  expect(near(await pixelAtGrid(page, 6.5, 3.5), RED)).toBe(true);
  await edit(page, "doc.layers.find((l) => l.id === 'p2').hidden = true; doc.layers.find((l) => l.id === 'objects').hidden = true;");
  expect(near(await pixelAtGrid(page, 1.5, 1.5), GRASS)).toBe(true);
  expect(near(await pixelAtGrid(page, 6.5, 3.5), GRASS)).toBe(true);
});

test('a hidden layer is left out of the exported image', async ({ page }) => {
  await twoPaintLayers(page);
  await edit(page, "doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 6.5, y: 3.5 }, rotation: 0, scale: 0.8, flipX: false, z: 0 });");
  let img = await exportImage(page);
  expect(near(pngAt(img, 6.5, 3.5), RED)).toBe(true);
  expect(near(pngAt(img, 1.5, 1.5), WATER)).toBe(true);
  await edit(page, "doc.layers.find((l) => l.id === 'p2').hidden = true; doc.layers.find((l) => l.id === 'objects').hidden = true;");
  img = await exportImage(page);
  expect(near(pngAt(img, 6.5, 3.5), GRASS)).toBe(true);
  expect(near(pngAt(img, 1.5, 1.5), GRASS)).toBe(true);
});

test('walls and lights on hidden layers are still in the .uvtt', async ({ page }) => {
  await twoPaintLayers(page);
  await edit(page, `doc.walls.push({ id: 'w', points: [{ x: 1, y: 4 }, { x: 5, y: 4 }], kinds: ['door'] });
    doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 4, color: '#ffffff', intensity: 1 });
    doc.layers.find((l) => l.kind === 'walls').hidden = true;
    doc.layers.find((l) => l.kind === 'lights').hidden = true;`);
  const uvtt = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    return JSON.parse(new TextDecoder().decode(r.data));
  });
  expect(uvtt.portals).toHaveLength(1);
  expect(uvtt.lights).toHaveLength(1);
  // The wall's drawing is left out of the picture.
  const img = decodePng(Buffer.from(uvtt.image, 'base64'));
  expect(near(pngAt(img, 3, 4), GRASS)).toBe(true);
});

test('objects in two object layers draw in layer order regardless of z', async ({ page }) => {
  await twoPaintLayers(page);
  await edit(page, `doc.layers.splice(3, 0, { id: 'upper', kind: 'objects', name: 'Upper' });
    doc.objects.push({ id: 'r', asset: 'user:red', pos: { x: 6.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 10, layer: 'objects' });
    doc.objects.push({ id: 'b', asset: 'user:blue', pos: { x: 6.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'upper' });`);
  expect(near(await pixelAtGrid(page, 6.5, 3.5), BLUE)).toBe(true);
});
