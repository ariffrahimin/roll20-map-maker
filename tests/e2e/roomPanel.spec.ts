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
  const { heading, floor, roof } = panel(page), notice = page.locator('.map-notice .notice-text');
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

/** Picks the walls of the left room of `house`, and `more`. */
const pickLeft = (page: Page, ...more: string[]) => page.evaluate((more) => {
  const app = (window as any).__app;
  app.select([...app.doc.walls.filter((w: any) => w.points.every((p: any) => p.x <= 7)).map((w: any) => w.id), ...more]);
}, more);

test('a list and a button keep the keyboard after a change; after the mouse, keys are for the map again', async ({ page }) => {
  await house(page);
  await double(page, 4.5, 6.2);
  const p = page.locator('aside.properties'), { floor, roof } = panel(page), picked = await selected(page);
  const values = await floor.locator('option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
  const now = () => floor.evaluate((s) => (s as HTMLSelectElement).value), from = values.indexOf(await now());
  // By keys alone, from the roof back to the floor.
  await roof.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(floor).toBeFocused();
  const step = from + 2 < values.length ? 1 : -1, key = step > 0 ? 'ArrowDown' : 'ArrowUp';
  await page.keyboard.press(key);
  await page.keyboard.press(key);
  expect(await now()).toBe(values[from + 2 * step]);
  await expect(floor).toBeFocused();

  const wood = p.locator('[data-wall-style="wood"]');
  await p.locator('[data-wall-style="rough"]').focus();
  await page.keyboard.press('Tab');
  await expect(wood).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(wood).toHaveClass(/active/);
  await expect(wood).toBeFocused();
  // Undo draws the panel anew too.
  await page.keyboard.press('Control+z');
  await expect(p.locator('[data-wall-style="masonry"]')).toHaveClass(/active/);
  await expect(wood).toBeFocused();

  // Picked by a click, a button leaves the keys to the map, and nothing outside the panel loses them to it.
  await p.locator('[data-wall-style="plain"]').click();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const menu = page.locator('header.top-bar [data-menu="file"]');
  await menu.focus();
  await run(page, 'undo');
  await expect(menu).toBeFocused();
  expect(await selected(page)).toEqual(picked);
});

test('after a choice in a list with the mouse, Ctrl+Z, Delete and the tool letters are for the map', async ({ page }) => {
  await house(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers.splice(2, 0, { id: 'upstairs', kind: 'objects', name: 'Upstairs' }); app.refresh(); });
  const p = page.locator('aside.properties'), { roof, floor } = panel(page), material = p.locator('[data-roof-material]'), layer = p.locator('[data-layer-select]');
  /** What a click on an entry of the open list comes to; the list itself is the system's. */
  const choose = async (list: typeof roof, value: string) => { await list.click(); await list.selectOption(value); };
  const free = () => page.evaluate(() => document.activeElement === document.body);

  await double(page, 4.5, 6.2);
  const table = () => page.evaluate(() => (window as any).__app.doc.objects.find((o: any) => o.id === 'table')?.layer ?? 'none');
  for (const [list, value, was] of [[roof, 'slate', ''], [floor, 'user:water', 'user:dirt'], [layer, 'upstairs', 'objects']] as const) {
    await choose(list, value);
    await expect(list).toHaveValue(value);
    expect(await free()).toBe(true);
    await page.keyboard.press('Control+z');
    await expect(list).toHaveValue(was);
  }
  expect(await table()).toBe('none');

  await choose(roof, 'slate');
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => { const d = (window as any).__app.doc; return [d.objects.length, new Set(d.rooms.ids).size]; })).toEqual([0, 2]);

  await page.evaluate(() => { const w = window as any; w.__app.select([w.__roofs.roofGroups(w.__app.doc)[0].id]); });
  await choose(material, 'thatch');
  await expect(material).toHaveValue('thatch');
  expect(await free()).toBe(true);
  await page.keyboard.press('Control+z');
  await expect(material).toHaveValue('slate');
  await choose(material, 'wood');
  await page.keyboard.press('w');
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('wall');
});

test('with the Rooms tool on, the wall button of the picked room keeps the keyboard, not the tool’s', async ({ page }) => {
  await house(page);
  await double(page, 4.5, 6.2);
  await page.evaluate(() => { const app = (window as any).__app, ids = app.selected(); app.setTool('room'); app.select(ids); });
  const wood = page.locator('aside.properties [data-wall-style="wood"]');
  await expect(wood).toHaveCount(2);
  await wood.nth(1).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(wood.nth(1)).toHaveClass(/active/);
  await expect(wood.nth(1)).toBeFocused();
  await expect(wood.nth(0)).not.toHaveClass(/active/);
});

test('a floor no layer shows is "Not showing", and one whose picture is gone "Missing image"', async ({ page }) => {
  await house(page);
  await double(page, 4.5, 6.2);
  const { floor } = panel(page), picked = await selected(page), now = floor.locator('option:checked');
  await page.evaluate((ids) => { const app = (window as any).__app, s = app.doc.layers[0].ground.slots; s[s.indexOf('user:dirt')] = 'user:gone'; app.select(ids); }, picked);
  await expect(now).toHaveText('Missing image');
  await page.evaluate((ids) => { const app = (window as any).__app; app.doc.layers[0].hidden = true; app.select(ids); }, picked);
  await expect(now).toHaveText('Not showing');
  await expect(now).toHaveJSProperty('disabled', true);
});

test('a roof picked with its room is let go when it changes, so Delete leaves the neighbour its own', async ({ page }) => {
  await house(page);
  await pickLeft(page);
  const { roof, heading } = panel(page);
  await roof.selectOption('thatch');
  const roofs = () => page.evaluate(() => (window as any).__roofs.roofGroups((window as any).__app.doc).map((g: any) => [g.id, g.material, g.squares.length]));
  const [[id]] = await roofs();
  await pickLeft(page, id);
  const before = await selected(page);
  expect(before).toContain(id);
  await roof.selectOption('slate');
  // One roof over both rooms now, under the id that was picked.
  expect(await roofs()).toEqual([[id, 'slate', 36]]);
  expect(await selected(page)).toEqual(before.filter((x) => x !== id));
  await expect(heading('Room')).toBeVisible();
  await run(page, 'undo');
  expect(await selected(page)).toEqual(before);
  await run(page, 'redo');
  await page.locator('aside.properties [data-action="delete-selection"]').click();
  expect((await roofs()).map((r: any) => r.slice(1))).toEqual([['slate', 20]]);
});

test('an L-shaped room gives the size of the box round it', async ({ page }) => {
  await house(page);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    Object.assign(t, { floor: 'user:dirt', roof: null });
    t.onPointerDown(e(3.5, 6.5)); t.onPointerMove(e(8.5, 9.5)); t.onPointerUp(e(4.5, 9.5));
    t.onPointerDown(e(4.5, 8.5)); t.onPointerMove(e(8.5, 9.5)); t.onPointerUp(e(8.5, 9.5));
  });
  await double(page, 4.5, 6.2);
  await expect(panel(page).size).toHaveText('6 × 7 squares');
});

test('a thing outside a picked room is counted and deleted with it; without one of its walls it is no room', async ({ page }) => {
  await house(page);
  await page.evaluate(() => (window as any).__app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 15, y: 10 }, rotation: 0, scale: 1, flipX: false, z: 1 }));
  await pickLeft(page, 'crate');
  const { heading, floor, roof, summary } = panel(page);
  await expect(heading('Room')).toBeVisible();
  await expect(summary).toHaveText('1 object, 4 walls');

  const whole = await selected(page);
  await page.evaluate(() => { const app = (window as any).__app, one = app.doc.walls.find((w: any) => app.selected().includes(w.id)).id; app.select(app.selected().filter((id: string) => id !== one)); });
  await expect(heading('4 things selected')).toBeVisible();
  await expect(summary).toHaveText('1 object, 3 walls');
  for (const s of [floor, roof]) await expect(s).toHaveCount(0);

  await page.evaluate((ids) => (window as any).__app.select(ids), whole);
  await page.locator('aside.properties [data-action="delete-selection"]').click();
  expect(await page.evaluate(() => { const d = (window as any).__app.doc; return [d.objects.map((o: any) => o.id), new Set(d.rooms.ids).size]; })).toEqual([['table'], 2]);
});

test('a room with a trap says so, and how to hide it, until the trap is only for the GM', async ({ page }) => {
  await house(page);
  await page.evaluate(() => { (window as any).__app.doc.objects.push({ id: 'trap', asset: 'starter:trapdoor', pos: { x: 4, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 1, layer: 'objects' }); });
  const note = page.locator('aside.properties [data-trap-note]'), button = page.locator('aside.properties [data-action="gm-only"]');
  await double(page, 5.5, 6.5);
  await expect(page.locator('[data-room-floor-now]')).toBeVisible();
  await expect(note).toHaveText('Players will see the trap in here. Pick the trap to hide it.');
  await expect(button).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.select(['trap']));
  await button.click();
  await page.evaluate(() => (window as any).__app.select([]));
  await double(page, 5.5, 6.5);
  await expect(page.locator('[data-room-floor-now]')).toBeVisible();
  await expect(note).toHaveCount(0);
});
