import { expect, test, type Page } from '@playwright/test';
import { DUNGEON } from '../unit/art/dungeonSet';
import { openApp } from './helpers';

async function clickMap(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

test("the Library's Buildings chip lists the nine pieces", async ({ page }) => {
  await openApp(page);
  await page.locator('[data-group-chip="Buildings"]').click();
  const ids = await page.locator('aside.library .asset-tile').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.asset));
  expect(ids.sort()).toEqual([
    'starter:barn', 'starter:cottage', 'starter:gatehouse', 'starter:house', 'starter:round-tower',
    'starter:square-tower', 'starter:tavern', 'starter:windmill', 'starter:windmill-sails',
  ]);
});

test("the Library's Dungeon chip lists the nineteen props", async ({ page }) => {
  await openApp(page);
  await page.locator('[data-group-chip="Dungeon"]').click();
  const ids = await page.locator('aside.library .asset-tile').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.asset));
  expect(ids.sort()).toEqual(Object.keys(DUNGEON).map((k) => `starter:${k}`).sort());
});

test('placing a windmill places its sails on top, both selected', async ({ page }) => {
  await openApp(page);
  await page.locator('aside.library [data-asset="starter:windmill"]').click();
  await clickMap(page, 6, 6);
  const objs = await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => ({ asset: o.asset, pos: o.pos, z: o.z, layer: o.layer, id: o.id })));
  expect(objs.map((o: any) => o.asset)).toEqual(['starter:windmill', 'starter:windmill-sails']);
  expect(objs[1].pos).toEqual(objs[0].pos);
  expect(objs[1].layer).toBe(objs[0].layer);
  expect(objs[1].z).toBe(objs[0].z + 1);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(objs.map((o: any) => o.id));
  // One step: a single undo takes both away.
  await page.evaluate(() => (window as any).__app.undo());
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(0);
});

test('a selected trap says that players will see it', async ({ page }) => {
  await openApp(page);
  const note = page.locator('aside.properties [data-trap-note]');
  await page.locator('aside.library [data-asset="starter:spiked-pit"]').click();
  await clickMap(page, 6, 6);
  await expect(note).toHaveText('Players will see this. To keep it secret, put it on its own layer and hide that layer before you export.');
  await page.locator('aside.library [data-asset="starter:crate"]').click();
  await clickMap(page, 10, 6);
  await expect(page.locator('aside.properties h2', { hasText: 'Crate' })).toBeVisible();
  await expect(note).toHaveCount(0);
  // Among several objects, one trap is enough.
  await page.evaluate(() => { const app = (window as any).__app; app.select(app.doc.objects.map((o: any) => o.id).reverse()); });
  await expect(page.locator('aside.properties h2', { hasText: '2 objects' })).toBeVisible();
  await expect(note).toHaveCount(1);
});
