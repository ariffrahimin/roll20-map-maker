import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, openApp, pushForest, resetView } from './helpers';

/** Screenshot pixels of the grid rectangle (x, y, w, h) in squares, at the current view. */
async function shotGrid(page: Page, x: number, y: number, w: number, h: number): Promise<Buffer> {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const clip = await page.evaluate(([x, y, w, h]) => {
    const app = (window as any).__app;
    const a = app.renderer.viewport.gridToScreen({ x, y });
    const b = app.renderer.viewport.gridToScreen({ x: x + w, y: y + h });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: Math.ceil(r.left + a.x), y: Math.ceil(r.top + a.y), width: Math.floor(b.x - a.x) - 1, height: Math.floor(b.y - a.y) - 1 };
  }, [x, y, w, h]);
  return decodePng(await page.screenshot({ clip })).data;
}

async function setup(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 16, height: 10 }));
    app.renderer.setGridVisible(false);
  });
  await resetView(page);
}

test('the version arrows change the drawn image as one undo step', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'tree-1', asset: 'starter:tree', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    app.select(['tree-1']);
  });
  const label = page.locator('[data-object-version-label]');
  await expect(label).toHaveText(/^Version [123] of 3$/);
  const variant = () => page.evaluate(() => (window as any).__app.doc.objects[0].variant);
  const start = Number((await label.textContent())!.match(/Version (\d)/)![1]) - 1;
  const before = await shotGrid(page, 4, 4, 2, 2);

  await page.locator('[data-object-version="next"]').click();
  expect(await variant()).toBe((start + 1) % 3);
  await expect(label).toHaveText(`Version ${((start + 1) % 3) + 1} of 3`);
  const after = await shotGrid(page, 4, 4, 2, 2);
  expect(after.equals(before)).toBe(false);

  // Wraps around: two more steps forward return to the start.
  await page.locator('[data-object-version="next"]').click();
  await page.locator('[data-object-version="next"]').click();
  expect(await variant()).toBe(start);
  await page.locator('[data-object-version="prev"]').click();
  expect(await variant()).toBe((start + 2) % 3);
  await page.locator('[data-object-version="next"]').click();

  // Each click was one undo step: four undos leave only the first click.
  await page.evaluate(() => { const h = (window as any).__app.history; for (let i = 0; i < 4; i++) h.undo(); });
  expect(await variant()).toBe((start + 1) % 3);
  await page.evaluate(() => (window as any).__app.history.undo());
  expect(await variant()).toBeUndefined();
  expect((await shotGrid(page, 4, 4, 2, 2)).equals(before)).toBe(true);
});

test('single-version props show no version row', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'c', asset: 'starter:chest', pos: { x: 5.5, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    app.select(['c']);
  });
  await expect(page.locator('[data-object-version]')).toHaveCount(0);
});

test('reshuffle-free edits keep scatter versions', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'f1', 0, 0, 16, 10);
  const stay = [0, 0, 6, 10] as const; // squares kept; the clearing is cut at x >= 8
  const before = await shotGrid(page, ...stay);
  const instBefore = await page.evaluate(() => (window as any).__app.renderer.scatter.instancesOf('f1').filter((i: any) => i.pos.x < 5).map((i: any) => i.key));
  expect(instBefore.length).toBeGreaterThan(3);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    const a = app.doc.scatter[0];
    const mask = new Uint8Array(a.mask);
    const cols = app.doc.width * 8;
    for (let cy = 0; cy < app.doc.height * 8; cy++) for (let cx = 8 * 8; cx < 12 * 8; cx++) mask[cy * cols + cx] = 0;
    app.doc.scatter[0] = { ...a, mask };
    app.refresh();
    await app.renderer.settled();
  });
  const instAfter = await page.evaluate(() => (window as any).__app.renderer.scatter.instancesOf('f1').filter((i: any) => i.pos.x < 5).map((i: any) => i.key));
  expect(instAfter).toEqual(instBefore);
  expect((await shotGrid(page, ...stay)).equals(before)).toBe(true);
});
