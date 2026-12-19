import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function click(page: Page, gx: number, gy: number) {
  const p = await at(page, gx, gy);
  await page.mouse.click(p.x, p.y);
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

test('repro: a just-placed object can be dragged', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="object"]');
  await page.click('[data-tab="object"] .asset-tile[data-asset="starter:chest"]');
  await click(page, 5, 5);
  await drag(page, [5, 5], [8, 5]);
  const objs = await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.pos));
  console.log(JSON.stringify(objs));
  expect(objs).toEqual([{ x: 8, y: 5 }]);
});
