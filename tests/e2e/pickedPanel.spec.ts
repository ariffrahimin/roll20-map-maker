import { expect, test, type Page } from '@playwright/test';
import { frames, openApp, pushForest, resetView } from './helpers';

const panel = (page: Page) => page.locator('aside.properties .props');
const headings = (page: Page) => panel(page).locator('h2').allTextContents();
const field = (page: Page, key: string) => page.locator(`aside.properties [data-${key}]`);
const select = (page: Page, ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);
const undo = (page: Page) => page.evaluate(() => (window as any).__app.undo());
const steps = (page: Page) => page.evaluate(() => (window as any).__app.history.revision as number);

/** An empty map with a crate, a barrel, a chest, two lights, two walls and a river, none picked. */
async function furnish(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const { doc, refresh } = (window as any).__app, app = (window as any).__app;
    const o = (id: string, asset: string, x: number, more = {}) => ({ id, asset, pos: { x, y: 5 }, rotation: 0, scale: 1, flipX: false, z: x, ...more });
    doc.objects.push(o('crate', 'starter:crate', 4), o('barrel', 'starter:barrel', 6, { rotation: 90, scale: 1.5 }), o('chest', 'starter:chest', 8));
    doc.lights.push({ id: 'l1', pos: { x: 4, y: 8 }, radius: 4, color: '#ff0000', intensity: 0.5 }, { id: 'l2', pos: { x: 8, y: 8 }, radius: 6, color: '#00ff00', intensity: 0.8 });
    doc.walls.push({ id: 'w1', points: [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 3 }], kinds: ['wall', 'door'], style: 'wood' }, { id: 'w2', points: [{ x: 8, y: 2 }, { x: 12, y: 2 }], kinds: ['wall'], style: 'rough' });
    doc.paths = [{ id: 'river', layer: doc.layers.find((l: any) => l.kind === 'objects')?.id, points: [{ x: 1, y: 12 }, { x: 20, y: 12 }], style: 'river', texture: 'starter:water', width: 2, edges: 0.5, bank: true }];
    refresh.call(app);
  });
  await resetView(page);
}
const thing = (page: Page, list: string, id: string) => page.evaluate(([list, id]) => (window as any).__app.doc[list].find((x: any) => x.id === id), [list, id]);

test('at 1366 × 768 what is picked in The Crossing Inn shows its heading first and its Delete without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  const ids = await page.evaluate(() => {
    const w = window as any, app = w.__app;
    app.setDoc(w.__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build());
    const { objects, lights, walls } = app.doc, asset = (a: string) => objects.find((o: any) => o.asset === `starter:${a}`).id;
    const wall = walls.find((x: any) => x.kinds.includes('door')), i = wall.kinds.indexOf('door');
    const mid = { x: (wall.points[i].x + wall.points[i + 1].x) / 2, y: (wall.points[i].y + wall.points[i + 1].y) / 2 };
    return { barrel: asset('barrel'), light: lights[0].id, wall: walls[0].id, door: `opening:${wall.id}@${mid.x},${mid.y}`, table: asset('table') };
  });
  for (const [what, id] of Object.entries(ids)) {
    await select(page, [id]);
    expect((await page.evaluate(() => (window as any).__app.selected())).length, what).toBe(1);
    const names = await headings(page);
    expect(names, what).toHaveLength(1);
    expect(['Select', 'Map'], what).not.toContain(names[0]);
    const box = (await panel(page).getByRole('button', { name: 'Delete' }).boundingBox())!;
    expect(box.y + box.height, what).toBeLessThanOrEqual(768 - 24);
    expect(await panel(page).evaluate((el) => el.scrollTop), what).toBe(0);
  }
});

test('what the panel shows for each tool, with and without something picked', async ({ page }) => {
  await furnish(page);
  expect(await headings(page)).toEqual(['Select', 'Map']);
  await select(page, ['crate']);
  expect(await headings(page)).toEqual(['Crate']);
  await expect(page.locator('[data-map-name]')).toHaveCount(0);
  await page.keyboard.press('b');
  expect(await headings(page)).toEqual(['Paint', 'Crate']);
  await select(page, []);
  expect(await headings(page)).toEqual(['Paint', 'Map']);
  await expect(field(page, 'borders')).toHaveCount(1);
  await page.keyboard.press('p');
  expect(await headings(page)).toEqual(['New road or river', 'Map']);
  await select(page, ['river']);
  expect(await headings(page)).toEqual(['River']);
  await page.keyboard.press('l');
  await select(page, ['l1']);
  expect(await headings(page)).toEqual(['Light']);
  await select(page, ['crate']);
  expect(await headings(page)).toEqual(['Next light', 'Crate']);
  await page.keyboard.press('v');
  await page.evaluate(() => (window as any).__app.tools.select.startPlacing('starter:barrel'));
  expect(await headings(page)).toEqual(['Barrel']);
});

test('the borders between textures are the map\'s, one undo step', async ({ page }) => {
  await furnish(page);
  const map = panel(page).locator('section', { has: page.getByRole('heading', { name: 'Map', exact: true }) });
  await expect(map.locator('[data-borders]')).toBeChecked();
  await map.locator('[data-borders]').click();
  expect(await page.evaluate(() => (window as any).__app.doc.layers[0].ground.borders)).toBe(false);
  await undo(page);
  await expect(map.locator('[data-borders]')).toBeChecked();
});

test('things that differ say Mixed, an empty box changes nothing, and a number goes to all in one step', async ({ page }) => {
  await furnish(page);
  await select(page, ['crate', 'barrel']);
  for (const [key, fill, now] of [['object-angle', '45', (o: any) => o.rotation], ['object-size', '200', (o: any) => o.scale]] as const) {
    const box = field(page, key);
    const was = await steps(page);
    await expect(box).toHaveValue('');
    await expect(box).toHaveAttribute('placeholder', 'Mixed');
    await box.focus();
    await box.press('Enter');
    await box.press('Tab');
    await box.focus();
    await page.keyboard.type('x');
    await box.press('Tab');
    expect(await steps(page), key).toBe(was);
    const before = [now(await thing(page, 'objects', 'crate')), now(await thing(page, 'objects', 'barrel'))];
    await box.fill(fill);
    await box.press('Enter');
    const to = key === 'object-size' ? 2 : 45;
    expect([now(await thing(page, 'objects', 'crate')), now(await thing(page, 'objects', 'barrel'))]).toEqual([to, to]);
    await expect(field(page, key)).toHaveValue(fill);
    await undo(page);
    expect([now(await thing(page, 'objects', 'crate')), now(await thing(page, 'objects', 'barrel'))]).toEqual(before);
    expect(await page.evaluate(() => (window as any).__app.history.canUndo()), key).toBe(false);
  }
});

test('an emptied box of one thing shows its number again and changes nothing', async ({ page }) => {
  await furnish(page);
  await select(page, ['barrel']);
  await expect(field(page, 'object-size')).toHaveValue('150');
  await expect(field(page, 'object-angle')).toHaveValue('90');
  const was = await steps(page);
  await field(page, 'object-size').fill('');
  await field(page, 'object-size').press('Enter');
  expect(await steps(page)).toBe(was);
  await expect(field(page, 'object-size')).toHaveValue('150');
});

test('walls, lights and roofs that differ say so too', async ({ page }) => {
  await furnish(page);
  await select(page, ['w1', 'w2']);
  await expect(page.locator('[data-wall-style].active')).toHaveCount(0);
  await expect(page.locator('[data-wall-thickness].active')).toHaveCount(1);
  await page.click('[data-wall-style="masonry"]');
  expect([(await thing(page, 'walls', 'w1')).style, (await thing(page, 'walls', 'w2')).style]).toEqual(['masonry', 'masonry']);
  await undo(page);
  expect([(await thing(page, 'walls', 'w1')).style, (await thing(page, 'walls', 'w2')).style]).toEqual(['wood', 'rough']);

  await select(page, ['l1', 'l2']);
  await expect(field(page, 'light-radius')).toHaveAttribute('placeholder', 'Mixed');
  await expect(field(page, 'light-color-mixed')).toHaveText('Mixed');
  const strength = panel(page).locator('label.field', { hasText: 'Strength' });
  await expect(strength.locator('output')).toHaveText('Mixed');
  await strength.locator('input').fill('0.6');
  await expect(strength.locator('output')).toHaveText('60%');
  expect([(await thing(page, 'lights', 'l1')).intensity, (await thing(page, 'lights', 'l2')).intensity]).toEqual([0.6, 0.6]);

  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    for (const [x, roof] of [[14, 'thatch'], [20, 'slate']] as const) {
      t.roof = roof;
      t.onPointerDown(e(x + 0.5, 3.5)); t.onPointerMove(e(x + 2.5, 5.5)); t.onPointerUp(e(x + 2.5, 5.5));
    }
    const ids = [3 * app.doc.width + 14, 3 * app.doc.width + 20].map((i) => `roof:${i}`);
    app.select(ids);
  });
  expect(await headings(page)).toEqual(['2 roofs']);
  await expect(page.locator('[data-roof-material]')).toHaveValue('mixed');
  await expect(page.locator('[data-roof-material] option:checked')).toHaveText('Mixed');
  await page.locator('[data-roof-material]').selectOption({ label: 'Wood shingles' });
  await expect(page.locator('[data-roof-material] option:checked')).toHaveText('Wood shingles');
});

test('the four order buttons do what they say, and nothing at the end', async ({ page }) => {
  await furnish(page);
  const order = () => page.evaluate(() => [...(window as any).__app.doc.objects].sort((a: any, b: any) => a.z - b.z).map((o: any) => o.id));
  await select(page, ['crate']);
  const press = async (way: string) => { await page.click(`[data-order="${way}"]`); return order(); };
  expect(await press('up')).toEqual(['barrel', 'crate', 'chest']);
  expect(await press('down')).toEqual(['crate', 'barrel', 'chest']);
  expect(await press('top')).toEqual(['barrel', 'chest', 'crate']);
  const was = await steps(page);
  await press('up');
  await press('top');
  expect(await steps(page)).toBe(was);
  expect(await press('bottom')).toEqual(['crate', 'barrel', 'chest']);
  await expect(page.locator('[data-order="up"]')).toHaveAttribute('title', 'Bring forward (Ctrl+])');
  await expect(panel(page).getByRole('button', { name: 'Delete' })).toHaveAttribute('title', 'Delete (Delete)');
});

test('a size typed for one thing never goes to the next one picked, nor to one that is gone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await furnish(page);
  await select(page, ['barrel']);
  await field(page, 'object-size').fill('300');
  const at = await page.evaluate(() => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x: 8, y: 5 }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(at.x, at.y);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['chest']);
  expect([(await thing(page, 'objects', 'barrel')).scale, (await thing(page, 'objects', 'chest')).scale]).toEqual([3, 1]);

  await field(page, 'object-size').fill('250');
  await page.evaluate(() => { const app = (window as any).__app; app.doc.objects.splice(app.doc.objects.findIndex((o: any) => o.id === 'chest'), 1); app.select([]); });
  expect(await headings(page)).toEqual(['Select', 'Map']);
  expect(errors).toEqual([]);
});

test('the cursor stays in a number box and in the map\'s name after a change by keyboard', async ({ page }) => {
  await furnish(page);
  await field(page, 'map-name').fill('Mill');
  await field(page, 'map-name').press('Enter');
  await expect(field(page, 'map-name')).toBeFocused();
  await select(page, ['barrel']);
  await field(page, 'object-angle').focus();
  for (const deg of [105, 120]) {
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => (await thing(page, 'objects', 'barrel')).rotation).toBe(deg);
    await expect(field(page, 'object-angle')).toBeFocused();
  }
  await field(page, 'object-angle').fill('30');
  await page.keyboard.press('Enter');
  await expect(field(page, 'object-angle')).toBeFocused();
  expect((await thing(page, 'objects', 'barrel')).rotation).toBe(30);
});

test('Esc leaves a box, puts back what was only half typed, and gives the keys to the map', async ({ page }) => {
  await furnish(page);
  await select(page, ['barrel']);
  const before = await thing(page, 'objects', 'barrel'), steps = await page.evaluate(() => (window as any).__app.history.revision);
  await field(page, 'object-angle').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('77');
  await page.keyboard.press('Escape');
  await expect(field(page, 'object-angle')).not.toBeFocused();
  await expect(field(page, 'object-angle')).toHaveValue(String(before.rotation));
  expect(await thing(page, 'objects', 'barrel')).toEqual(before);
  expect(await page.evaluate(() => (window as any).__app.history.revision)).toBe(steps);
  // The barrel is still picked: this Esc was for the box, and the next key is for the barrel.
  await page.keyboard.press('Delete');
  expect(await thing(page, 'objects', 'barrel')).toBeUndefined();
  // What Enter has taken stays.
  await field(page, 'map-name').click();
  await field(page, 'map-name').fill('Mill');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  expect(await page.evaluate(() => { const a = (window as any).__app; return [a.doc.name, a.activeTool.id]; })).toEqual(['Mill', 'brush']);
});

test('the last line names the keys that work on what is picked, also a changed one', async ({ page }) => {
  await furnish(page);
  const line = page.locator('[data-pick-keys]');
  await expect(line).toHaveCount(0);
  await select(page, ['crate']);
  await expect(line).toHaveText('R and Shift+R turn it, [ and ] change its size, F mirrors it, Delete removes it.');
  await select(page, ['l1']);
  await expect(line).toHaveText('Delete removes it.');
  await select(page, ['w1', 'w2']);
  await expect(line).toHaveText('R and Shift+R turn them, F mirrors them, Delete removes them.');
  await page.evaluate(() => (window as any).__settings.set({ keys: { rotate: ['q'], 'rotate-back': [] } }));
  await select(page, ['crate']);
  await expect(line).toHaveText('Q turns it, [ and ] change its size, F mirrors it, Delete removes it.');
});

test('Paint shows the picture and name of its texture', async ({ page }) => {
  await furnish(page);
  await page.keyboard.press('b');
  await page.locator('aside.library [data-asset="starter:grass"]').click();
  await expect(field(page, 'painting')).toHaveText('Grass');
  await expect(field(page, 'painting').locator('img')).toHaveCount(1);
  await page.evaluate(() => { const app = (window as any).__app; app.tools.brush.slot = 5; app.setTool('select'); app.setTool('brush'); });
  await expect(field(page, 'painting')).toHaveText('Choose a texture on the left');
  await frames(page);
});

test('Tab after a number goes on to the next box, and so does a click in one', async ({ page }) => {
  await furnish(page);
  await select(page, ['barrel']);
  await field(page, 'object-angle').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('45');
  await page.keyboard.press('Tab');
  await expect(field(page, 'object-size')).toBeFocused();
  // Its number is marked, so that typing takes its place.
  await page.keyboard.press('Backspace');
  await page.keyboard.type('200');
  await page.keyboard.press('Shift+Tab');
  await expect(field(page, 'object-angle')).toBeFocused();
  expect(await thing(page, 'objects', 'barrel')).toMatchObject({ rotation: 45, scale: 2 });
  await page.keyboard.type('60');
  await field(page, 'object-size').click();
  await expect(field(page, 'object-size')).toBeFocused();
  expect(await thing(page, 'objects', 'barrel')).toMatchObject({ rotation: 60, scale: 2 });
});

test('0 in a Mixed size or radius changes nothing, in a Mixed angle it is a value', async ({ page }) => {
  await furnish(page);
  await select(page, ['crate', 'barrel']);
  const before = await steps(page);
  await field(page, 'object-size').fill('0');
  await field(page, 'object-size').press('Enter');
  expect(await steps(page)).toBe(before);
  await expect(field(page, 'object-size')).toHaveValue('');
  await field(page, 'object-angle').fill('0');
  await field(page, 'object-angle').press('Enter');
  expect([(await thing(page, 'objects', 'crate')).rotation, (await thing(page, 'objects', 'barrel')).rotation]).toEqual([0, 0]);
  await select(page, ['l1', 'l2']);
  await field(page, 'light-radius').fill('0');
  await field(page, 'light-radius').press('Enter');
  expect((await thing(page, 'lights', 'l1')).radius).toBe(4);
});

test('two scatter areas picked together show how many, and one Delete', async ({ page }) => {
  await furnish(page);
  await pushForest(page, 'a', 2, 14, 5, 17);
  await pushForest(page, 'b', 8, 14, 11, 17);
  await select(page, ['a', 'b']);
  expect(await page.evaluate(() => (window as any).__app.selected().length)).toBe(2);
  expect(await headings(page)).toEqual(['2 things selected']);
  await page.locator('[data-action="delete-selection"]').click();
  expect(await page.evaluate(() => (window as any).__app.doc.scatter?.length ?? 0)).toBe(0);
});

test('one press hides what is picked from players, and one shows it again', async ({ page }) => {
  await furnish(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.objects.push({ id: 'trap', asset: 'starter:trapdoor', pos: { x: 10, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 99, layer: 'objects' }); app.refresh(); });
  await pushForest(page, 'forest', 14, 2, 18, 6);
  const layers = () => page.evaluate(() => { const { doc } = (window as any).__app, gm = new Set(doc.layers.filter((l: any) => l.gm).map((l: any) => l.id)); return [...doc.objects, ...doc.paths, ...doc.scatter].filter((x: any) => gm.has(x.layer)).map((x: any) => x.id); });
  const button = page.locator('aside.properties [data-action="gm-only"]'), note = page.locator('aside.properties [data-trap-note]');
  await select(page, ['trap']);
  await expect(note).toHaveText('Players will see this.');
  await expect(button).toHaveText('Only for the GM');
  const before = await steps(page);
  await button.click();
  expect(await layers()).toEqual(['trap']);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['trap']);
  await expect(field(page, 'layer-select').locator('option:checked')).toHaveText('GM only');
  await expect(note).toHaveCount(0);
  await expect(button).toHaveText('Show to players');
  await undo(page);
  expect(await layers()).toEqual([]);
  expect(await page.evaluate(() => (window as any).__app.doc.layers.length)).toBe(5);
  expect(before).toBeGreaterThan(0);

  for (const ids of [['river'], ['forest'], ['crate', 'barrel', 'w1']]) {
    await select(page, ids);
    await button.click();
    expect((await layers()).sort()).toEqual(ids.filter((id) => id !== 'w1').sort());
    await button.click();
    expect(await layers()).toEqual([]);
  }
  // Some of them secret: the rest follow.
  await select(page, ['crate']);
  await button.click();
  await select(page, ['crate', 'chest']);
  await expect(button).toHaveText('Only for the GM');
  await button.click();
  expect(await layers()).toEqual(['crate', 'chest']);
  // Nothing of this for walls and lights; new things don't follow onto the GM's layer.
  await select(page, ['w1']);
  await expect(button).toHaveCount(0);
  await expect(page.locator('p.library-footer')).toHaveText('Placing on Objects');

  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers.find((l: any) => l.gm).locked = true; app.refresh(); });
  await select(page, ['barrel']);
  await button.click();
  expect(await page.evaluate(() => (window as any).__app.notice)).toBe('GM only is locked');
  expect(await layers()).toEqual(['crate', 'chest']);
});
