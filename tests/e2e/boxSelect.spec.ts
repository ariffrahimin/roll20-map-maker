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
async function drag(page: Page, from: [number, number], to: [number, number], end = true) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  if (end) await page.mouse.up();
}
const selected = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()].sort());

/** A walled room with a table, two chairs and a light in it. */
async function furnish(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const put = (id: string, asset: string, x: number, y: number) => app.doc.objects.push({ id, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: app.doc.objects.length });
    put('table', 'table', 6, 5); put('chair-1', 'chair', 5.6, 6.1); put('chair-2', 'chair', 6.4, 6.1); put('outside', 'crate', 12.5, 5.5);
    app.doc.lights.push({ id: 'lamp', pos: { x: 7.5, y: 4 }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.doc.walls.push({ id: 'room', points: [[3, 2], [10, 2], [10, 8], [3, 8], [3, 2]].map(([x, y]) => ({ x, y })), kinds: ['wall', 'wall', 'wall', 'wall'] });
    app.setTool('select');
    app.refresh();
  });
}

test('a box in a room picks the furniture, and dragging one piece moves it all', async ({ page }) => {
  await furnish(page);
  await drag(page, [3.5, 2.5], [9.5, 7.5]);
  expect(await selected(page)).toEqual(['chair-1', 'chair-2', 'lamp', 'table']);
  await expect(page.locator('[data-selection-summary]')).toHaveText('3 objects, 1 light');
  await drag(page, [6, 5], [7, 5.5]);
  const now = await page.evaluate(() => { const d = (window as any).__app.doc; return [...d.objects, ...d.lights].map((o: any) => [o.id, o.pos.x, o.pos.y]); });
  expect(now).toEqual([['table', 7, 5.5], ['chair-1', 6.6, 6.6], ['chair-2', 7.4, 6.6], ['outside', 12.5, 5.5], ['lamp', 8.5, 4.5]]);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await page.evaluate(() => (window as any).__app.doc.objects[1].pos)).toEqual({ x: 5.6, y: 6.1 });
});

test('Delete in the panel removes everything selected, in one step', async ({ page }) => {
  await furnish(page);
  await drag(page, [1, 1], [11, 9]);
  await expect(page.locator('aside.properties h2', { hasText: '5 things selected' })).toBeVisible();
  await expect(page.locator('[data-selection-summary]')).toHaveText('3 objects, 1 wall, 1 light');
  await page.locator('aside.properties [data-action="delete-selection"]').click();
  const left = () => page.evaluate(() => { const d = (window as any).__app.doc; return [d.objects.length, d.walls.length, d.lights.length]; });
  expect(await left()).toEqual([1, 0, 0]);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await left()).toEqual([4, 1, 1]);
});

test('Escape drops a box; Shift adds one', async ({ page }) => {
  await furnish(page);
  const o = await at(page, 12.5, 5.5);
  await page.mouse.click(o.x, o.y);
  await drag(page, [3.5, 2.5], [9.5, 7.5], false);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await selected(page)).toEqual(['outside']);
  await page.keyboard.down('Shift');
  await drag(page, [3.5, 5.6], [9.5, 7.5]);
  await page.keyboard.up('Shift');
  expect(await selected(page)).toEqual(['chair-1', 'chair-2', 'outside']);
});
