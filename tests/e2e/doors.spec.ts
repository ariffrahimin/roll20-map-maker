import { expect, test, type Page } from '@playwright/test';
import { openApp, pixelsAtGrid, resetView } from './helpers';

/** A map with one plain wall along y = 4, a door in it at (5.5, 4) and a window at (9.5, 4); the view starts at the map's corner. */
async function withDoor(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'w', points: [2, 5, 6, 9, 10, 12].map((x) => ({ x, y: 4 })), kinds: ['wall', 'door', 'wall', 'window', 'wall'] });
    app.refresh();
  });
  await resetView(page);
}
async function click(page: Page, gx: number, gy: number): Promise<void> {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}
const state = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, [w] = app.doc.walls;
  return { xs: w.points.map((p: any) => p.x), kinds: w.kinds, selected: app.selected() };
});
const start = { xs: [2, 5, 6, 9, 10, 12], kinds: ['wall', 'door', 'wall', 'window', 'wall'], selected: ['opening:w@5.5,4'] };

test('the panel changes a door into a window and back, and deletes it', async ({ page }) => {
  await withDoor(page);
  await click(page, 5.5, 4);
  const heading = (name: string) => page.locator('aside.properties').getByRole('heading', { name, exact: true });
  await expect(heading('Door')).toBeVisible();
  await expect(page.locator('[data-opening-kind="door"]')).toHaveClass(/active/);
  await expect(page.locator('[data-turn]')).toHaveCount(0);

  await page.click('[data-opening-kind="window"]');
  await expect(heading('Window')).toBeVisible();
  expect(await state(page)).toEqual({ ...start, kinds: ['wall', 'window', 'wall', 'window', 'wall'] });
  // The one it is already adds no step.
  await page.click('[data-opening-kind="window"]');
  await page.click('[data-opening-kind="opening"]');
  await expect(heading('Opening')).toBeVisible();
  await page.click('[data-opening-kind="door"]');
  await expect(heading('Door')).toBeVisible();
  expect(await state(page)).toEqual(start);
  for (const name of ['Opening', 'Window', 'Door']) {
    await page.keyboard.press('Control+z');
    await expect(heading(name)).toBeVisible();
  }
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);

  await page.locator('aside.properties section', { has: page.getByRole('heading', { name: 'Door', exact: true }) }).getByRole('button', { name: 'Delete' }).click();
  expect(await state(page)).toEqual({ xs: [2, 9, 10, 12], kinds: ['wall', 'window', 'wall'], selected: [] });
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(start);
  await expect(heading('Door')).toBeVisible();
});

test('a picked door is marked, and not the wall beside it', async ({ page }) => {
  await withDoor(page);
  const look = () => pixelsAtGrid(page, [[5.3, 4], [4, 4]]);
  const before = await look();
  await click(page, 5.5, 4);
  await page.mouse.move(5, 5);
  const [door, wall] = await look();
  expect(door).not.toEqual(before[0]);
  expect(wall).toEqual(before[1]);
});

test('Copy, Cut and Duplicate say that a door goes with its wall, and leave everything as it is', async ({ page }) => {
  await withDoor(page);
  const notice = () => page.evaluate(() => { const app = (window as any).__app, n = app.notice; app.notice = null; return n; });
  await click(page, 5.5, 4);
  for (const keys of ['Control+c', 'Control+x', 'Control+d']) {
    await page.keyboard.press(keys);
    expect(await notice(), keys).toBe("A door can't be copied without its wall");
  }
  expect(await state(page)).toEqual(start);
  await click(page, 9.5, 4);
  await page.keyboard.press('Control+c');
  expect(await notice()).toBe("A window can't be copied without its wall");
  await page.click('[data-opening-kind="opening"]');
  await page.keyboard.press('Control+c');
  expect(await notice()).toBe("An opening can't be copied without its wall");
  expect(await page.evaluate(() => (window as any).__app.canPaste())).toBe(false);
});

test('undoing the move of a wall drops a door picked since, as another door now stands in its place', async ({ page }) => {
  await withDoor(page);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.select, e = (x: number) => ({ grid: { x, y: 4 }, screen: { x: x * 70, y: 280 }, button: 0, shift: false, alt: false, mod: false });
    t.onPointerDown(e(3)); t.onPointerMove(e(7)); t.onPointerUp(e(7));
  });
  await click(page, 9.5, 4);
  expect((await state(page)).selected).toEqual(['opening:w@9.5,4']);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual({ ...start, selected: [] });
});

test('a map size change drops a picked door, and Undo brings it back picked', async ({ page }) => {
  await withDoor(page);
  await click(page, 5.5, 4);
  await page.evaluate(() => { const app = (window as any).__app; app.changeMapSize({ width: app.doc.width + 4, height: app.doc.height, keepX: 2, keepY: 0 }); });
  expect((await state(page)).selected).toEqual([]);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(start);
});
