import { expect, test } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, openApp, pixelAtGrid, resetView } from './helpers';

const isRed = (p: { r: number; g: number; b: number }) => p.r > 200 && p.g < 60 && p.b < 60;

test('object renders at its square', async ({ page }) => {
  await openApp(page);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(() => {
    (window as any).__app.doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  });
  await resetView(page);
  expect(isRed(await pixelAtGrid(page, 3.5, 3.5))).toBe(true);
  expect(isRed(await pixelAtGrid(page, 3.05, 3.05))).toBe(true);
  expect(isRed(await pixelAtGrid(page, 2.5, 3.5))).toBe(false);
  expect(isRed(await pixelAtGrid(page, 4.5, 3.5))).toBe(false);
});

test('rotation and scale change the footprint', async ({ page }) => {
  await openApp(page);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(() => {
    (window as any).__app.doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 5, y: 5 }, rotation: 45, scale: 2, flipX: false, z: 0 });
  });
  await resetView(page);
  // A 2x2 square rotated 45° reaches ~1.41 squares from its centre along the axes.
  expect(isRed(await pixelAtGrid(page, 6.3, 5))).toBe(true);
  expect(isRed(await pixelAtGrid(page, 5.9, 5.9))).toBe(false);
});

test('objects draw in z order', async ({ page }) => {
  await openApp(page);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await addSolidAsset(page, 'user:blue', '#0000ff');
  await page.evaluate(() => {
    const doc = (window as any).__app.doc;
    doc.objects.push({ id: 'top', asset: 'user:red', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 5 });
    doc.objects.push({ id: 'under', asset: 'user:blue', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
  });
  await resetView(page);
  expect(isRed(await pixelAtGrid(page, 3.5, 3.5))).toBe(true);
});

test('missing asset shows magenta placeholder', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    (window as any).__app.doc.objects.push({ id: 'o', asset: 'user:nope', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  });
  await resetView(page);
  const p = await pixelAtGrid(page, 3.5, 3.5);
  expect(p.r).toBeGreaterThan(200);
  expect(p.b).toBeGreaterThan(200);
  expect(p.g).toBeLessThan(60);
});

test('walls and lights draw', async ({ page }) => {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    app.refresh();
  });
  await resetView(page);
  const floor = await pixelAtGrid(page, 4, 2.5);
  const nearLight = await pixelAtGrid(page, 8.6, 2.5);
  await page.evaluate(() => {
    const doc = (window as any).__app.doc;
    doc.walls.push({ id: 'w', points: [{ x: 4, y: 1 }, { x: 4, y: 4 }], kinds: ['wall'] });
    doc.lights.push({ id: 'l', pos: { x: 9, y: 2.5 }, radius: 3, color: '#ffffff', intensity: 1 });
  });
  await resetView(page);
  const wall = await pixelAtGrid(page, 4, 2.5);
  expect(wall.r + wall.g + wall.b).toBeLessThan((floor.r + floor.g + floor.b) * 0.7);
  const lit = await pixelAtGrid(page, 8.6, 2.5);
  expect(lit.r + lit.g + lit.b).toBeGreaterThan(nearLight.r + nearLight.g + nearLight.b + 30);
});

test('lights can be hidden', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  const before = await pixelAtGrid(page, 8.6, 2.5);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.lights.push({ id: 'l', pos: { x: 9, y: 2.5 }, radius: 3, color: '#ffffff', intensity: 1 });
    app.renderer.setLightsVisible(false);
  });
  await resetView(page);
  const after = await pixelAtGrid(page, 8.6, 2.5);
  expect(Math.abs(after.r - before.r) + Math.abs(after.g - before.g)).toBeLessThan(6);
});

test('flipX mirrors the object and can be undone', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#0000ff'; ctx.fillRect(128, 0, 128, 256);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    const app = (window as any).__app;
    app.library.addEmbedded('user:half', { id: 'user:half', name: 'half', category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 }, new Uint8Array(await blob.arrayBuffer()));
    app.doc.objects.push({ id: 'o', asset: 'user:half', pos: { x: 3.5, y: 3.5 }, rotation: 0, scale: 1, flipX: true, z: 0 });
  });
  await resetView(page);
  expect((await pixelAtGrid(page, 3.2, 3.5)).b).toBeGreaterThan(200);
  await page.evaluate(() => { (window as any).__app.doc.objects[0].flipX = false; });
  await resetView(page);
  expect((await pixelAtGrid(page, 3.2, 3.5)).r).toBeGreaterThan(200);
});
