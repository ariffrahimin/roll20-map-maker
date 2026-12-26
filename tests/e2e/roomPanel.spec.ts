import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, openApp, pixelAtGrid, resetView } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
const double = async (page: Page, x: number, y: number) => { const p = await at(page, x, y); await page.mouse.dblclick(p.x, p.y); };
const selected = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()].sort());
const run = (page: Page, what: 'undo' | 'redo') => page.evaluate((w) => (window as any).__app[w](), what);
/** The looks of the picked walls, and of the others, by id. */
const looks = (page: Page): Promise<{ picked: string[]; others: string[] }> => page.evaluate(() => {
  const app = (window as any).__app, on = new Set(app.selected()), look = (w: any) => `${w.id} ${w.style ?? '-'} ${w.thickness ?? '-'}`;
  return { picked: app.doc.walls.filter((w: any) => on.has(w.id)).map(look), others: app.doc.walls.filter((w: any) => !on.has(w.id)).map(look) };
});

/** Two rooms side by side, (3, 3) to (7, 7) with a table and a lamp and (7, 3) to (12, 7) with another floor and a slate roof out of sight. */
async function house(page: Page) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    const doc = w.__mapDoc.createMap({ width: 24, height: 16 });
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.borders = false;
    app.setDoc(doc);
    for (const [x0, x1, floor, roof] of [[3.5, 6.5, 'user:dirt', null], [7.5, 11.5, 'user:cobblestone', 'slate']] as const) {
      Object.assign(t, { floor, roof });
      t.onPointerDown(e(x0, 3.5)); t.onPointerMove(e(x1, 6.5)); t.onPointerUp(e(x1, 6.5));
    }
    app.doc.objects.push({ id: 'table', asset: 'starter:table', pos: { x: 5, y: 4 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.doc.lights.push({ id: 'lamp', pos: { x: 6.5, y: 5.5 }, radius: 1, color: '#ffcc88', intensity: 1 });
    app.setTool('select');
  });
  await resetView(page);
}
const panel = (page: Page) => {
  const p = page.locator('aside.properties');
  return { heading: (name: string) => p.getByRole('heading', { name, exact: true }), floor: p.locator('[data-room-floor-now]'), roof: p.locator('[data-room-roof-now]'), summary: p.locator('[data-selection-summary]'), size: p.locator('[data-room-size]') };
};
const near = (p: { r: number; g: number; b: number }, hex: string) => [p.r, p.g, p.b].every((v, i) => Math.abs(v - parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) <= 12);

test('a double-clicked room gets another floor and roof from the panel, stays picked, and Undo takes both back', async ({ page }) => {
  await house(page);
  await double(page, 4.5, 6.2);
  const { heading, floor, roof, summary, size } = panel(page), picked = await selected(page);
  await expect(heading('Room')).toBeVisible();
  await expect(size).toHaveText('4 × 4 squares');
  await expect(summary).toHaveText('1 object, 4 walls, 1 light');
  await expect(floor).toHaveValue('user:dirt');
  await expect(roof).toHaveValue('');
  expect(await roof.locator('option').allTextContents()).toEqual(['None', 'Thatch', 'Slate', 'Wood shingles', 'Flat stone']);

  await floor.selectOption('user:water');
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(near(await pixelAtGrid(page, 3.5, 6.5), SOLID_GROUNDS.water)).toBe(true);
  expect(await selected(page)).toEqual(picked);
  await roof.selectOption('thatch');
  expect(await selected(page)).toEqual(picked);
  await expect(heading('Room')).toBeVisible();
  await expect(floor).toHaveValue('user:water');
  await expect(roof).toHaveValue('thatch');

  await run(page, 'undo');
  await expect(roof).toHaveValue('');
  await run(page, 'undo');
  await expect(floor).toHaveValue('user:dirt');
  expect(await selected(page)).toEqual(picked);
  expect(near(await pixelAtGrid(page, 3.5, 6.5), SOLID_GROUNDS.dirt)).toBe(true);
  expect(await page.evaluate(() => (window as any).__app.doc.layers[0].ground.slots.includes('user:water'))).toBe(false);
  await run(page, 'redo');
  await expect(floor).toHaveValue('user:water');
  expect(near(await pixelAtGrid(page, 3.5, 6.5), SOLID_GROUNDS.water)).toBe(true);
});

test('two rooms that differ show Mixed until one floor and roof are chosen for both', async ({ page }) => {
  await house(page);
  const a = await at(page, 1.5, 1.5), b = await at(page, 13.5, 8.5);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  const { heading, floor, roof, size } = panel(page), picked = await selected(page);
  await expect(heading('2 rooms')).toBeVisible();
  await expect(size).toHaveCount(0);
  for (const s of [floor, roof]) {
    await expect(s.locator('option:checked')).toHaveText('Mixed');
    await expect(s.locator('option').first()).toHaveJSProperty('disabled', true);
  }
  await floor.selectOption('user:water');
  await roof.selectOption('');
  for (const s of [floor, roof]) await expect(s.locator('option', { hasText: 'Mixed' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.doc.rooms.roofs)).toBeUndefined();
  expect(await selected(page)).toEqual(picked);
  await run(page, 'undo'); await run(page, 'undo');
  for (const s of [floor, roof]) await expect(s.locator('option:checked')).toHaveText('Mixed');
  await expect(heading('2 rooms')).toBeVisible();
});

test('the wall rows change the walls on the outline, also a shared one, and leave a wall drawn by hand', async ({ page }) => {
  await house(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.walls.push({ id: 'screen', points: [{ x: 4, y: 5 }, { x: 5, y: 5 }], kinds: ['wall'], style: 'plain' }); app.refresh(); });
  await double(page, 4.5, 6.2);
  const p = page.locator('aside.properties'), { heading } = panel(page), before = await looks(page), picked = await selected(page);
  expect(picked).toContain('screen');
  expect(before.picked.filter((l) => l.endsWith(' masonry standard'))).toHaveLength(4);
  const lit = p.locator('[data-wall-style].active');
  await expect(lit).toHaveText('Masonry');
  await p.locator('[data-wall-style="wood"]').click();
  await expect(lit).toHaveText('Wood');
  const after = await looks(page);
  expect(after.others).toEqual(before.others);
  expect(after.picked).toEqual(before.picked.map((l) => l.replace('masonry', 'wood')));
  expect(await selected(page)).toEqual(picked);
  await expect(heading('Room')).toBeVisible();
  // The look it has already is no step.
  await p.locator('[data-wall-style="wood"]').click();
  await run(page, 'undo');
  expect(await looks(page)).toEqual(before);
  await expect(heading('Room')).toBeVisible();
  await run(page, 'redo');
  expect(await looks(page)).toEqual(after);
  await expect(heading('Room')).toBeVisible();

  // With the neighbour, whose own walls are still masonry, no style is lit until one is chosen.
  await page.evaluate(() => { const app = (window as any).__app; app.select(app.doc.walls.filter((w: any) => w.room).map((w: any) => w.id)); });
  await expect(heading('2 rooms')).toBeVisible();
  await expect(lit).toHaveCount(0);
  await expect(p.locator('[data-wall-thickness].active')).toHaveText('Standard');
});

test('a locked layer says so and the panel shows what the room still has; Delete takes the room away', async ({ page }) => {
  await house(page);
  await double(page, 4.5, 6.2);
  const { heading, floor, roof } = panel(page), notice = page.locator('span.status-notice');
  const lock = (id: string, patch: object) => page.evaluate(([id, patch]) => { const app = (window as any).__app; Object.assign(app.doc.layers.find((l: any) => l.id === id), patch); }, [id, patch] as const);
  await lock('base', { locked: true });
  await floor.selectOption('user:water');
  await expect(notice).toHaveText('Base ground is locked');
  await expect(floor).toHaveValue('user:dirt');
  await lock('roofs', { locked: true });
  await roof.selectOption('slate');
  await expect(notice).toHaveText('Roofs is locked');
  await expect(roof).toHaveValue('');
  await lock('roofs', { locked: false, hidden: true });
  await roof.selectOption('slate');
  await expect(notice).toHaveText('Roofs is hidden');
  await expect(roof).toHaveValue('slate');

  await page.locator('aside.properties [data-action="delete-selection"]').click();
  await expect(heading('Room')).toHaveCount(0);
  expect(await page.evaluate(() => { const d = (window as any).__app.doc; return [d.objects.length, d.lights.length, new Set(d.rooms.ids).size]; })).toEqual([0, 0, 2]);
});
