import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, openApp, pixelAtGrid, pushForest, pushPath, resetView, type RGB } from './helpers';

type Inst = { key: string; asset: string; pos: { x: number; y: number } };
const instances = (page: Page, id: string): Promise<Inst[]> =>
  page.evaluate((id) => (window as any).__app.renderer.scatter.instancesOf(id), id);

async function clearScatter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.scatter = [];
    app.refresh();
  });
}

const close = (a: RGB, b: RGB, tol: number) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;

async function setup(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 10, height: 10 }));
    app.renderer.setGridVisible(false);
  });
  await resetView(page);
}

test('a scatter area draws its props', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  const inst = await instances(page, 'a1');
  expect(inst.length).toBeGreaterThan(0);
  const p = inst[0].pos;
  const withProps = await pixelAtGrid(page, p.x, p.y);
  await clearScatter(page);
  const bare = await pixelAtGrid(page, p.x, p.y);
  expect(close(withProps, bare, 0)).toBe(false);
});

test('area props draw below hand-placed props', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  const tree = (await instances(page, 'a1')).find((i) => i.asset === 'starter:tree')!;
  expect(tree).toBeTruthy();
  const { x, y } = tree.pos;
  await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    return app.renderer.settled();
  }, [x, y]);
  const onTree = await pixelAtGrid(page, x, y);
  await clearScatter(page);
  const onGround = await pixelAtGrid(page, x, y);
  expect(close(onTree, onGround, 6), `${JSON.stringify(onTree)} vs ${JSON.stringify(onGround)}`).toBe(true);
});

test('a selected area is outlined', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  await page.evaluate(() => (window as any).__app.select(['a1']));
  const c = await pixelAtGrid(page, 4.5, 2.0);
  // The outline is the light theme's accent, #9c2e1b.
  const off = Math.max(Math.abs(c.r - 0x9c), Math.abs(c.g - 0x2e), Math.abs(c.b - 0x1b));
  expect(off <= 60, JSON.stringify(c)).toBe(true);
});

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.evaluate(() => (window as any).__app.renderer.settled());
}
const areaIds = (page: Page): Promise<string[]> => page.evaluate(() => ((window as any).__app.doc.scatter ?? []).map((a: any) => a.id));
const slide = (page: Page, sel: string, v: string) => page.locator(sel).evaluate((el: HTMLInputElement, v) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, v);

/** Paints one area along row 5 (squares 3..8) with the Scatter tool and returns its id. */
async function paintForest(page: Page, brush = 6): Promise<string> {
  await setup(page);
  await page.keyboard.press('t');
  await page.evaluate((b) => { (window as any).__app.tools.scatter.brush = b; }, brush);
  await drag(page, [3, 5.5], [8, 5.5]);
  const ids = await areaIds(page);
  expect(ids.length).toBe(1);
  // A fixed seed, so the arrangement is the same on every run.
  await page.evaluate(() => { const app = (window as any).__app; app.doc.scatter[0] = { ...app.doc.scatter[0], seed: 7 }; app.refresh(); });
  await page.evaluate(() => (window as any).__app.renderer.settled());
  return ids[0];
}

test('painting with the Scatter tool makes a forest', async ({ page }) => {
  const id = await paintForest(page);
  expect((await instances(page, id)).length).toBeGreaterThan(0);
  await expect(page.locator('.props h2', { hasText: 'Scatter area' })).toBeVisible();
  await expect(page.locator('select[data-scatter-preset]')).toHaveValue('forest');
  await expect(page.locator('[data-tool="scatter"]')).toHaveAttribute('title', 'Scatter (T)');
});

test('Pine woods and Dead wood follow Forest in the list and fill an area with their own props', async ({ page }) => {
  const id = await paintForest(page);
  const list = page.locator('select[data-scatter-preset]');
  expect((await list.locator('option').allTextContents()).slice(0, 3)).toEqual(['Forest', 'Pine woods', 'Dead wood']);
  for (const [preset, main, others] of [['pines', 'pine', ['bush', 'rock']], ['deadwood', 'dead-tree', ['stump', 'rock']]] as const) {
    await list.selectOption(preset);
    await page.evaluate(() => (window as any).__app.renderer.settled());
    const kinds: string[] = (await instances(page, id)).map((i) => i.asset);
    expect(kinds, preset).toContain(`starter:${main}`);
    expect(kinds.every((k) => [main, ...others].some((o) => k === `starter:${o}`)), preset).toBe(true);
  }
});

test('the density slider thins the forest in one undo step', async ({ page }) => {
  const id = await paintForest(page);
  const before = await instances(page, id);
  await slide(page, '[data-scatter-density]', '0.2');
  await page.evaluate(() => (window as any).__app.renderer.settled());
  const after = await instances(page, id);
  expect(after.length).toBeLessThan(before.length);
  const keys = new Set(before.map((i) => i.key));
  expect(after.every((i) => keys.has(i.key))).toBe(true);
  await page.evaluate(() => (window as any).__app.undo());
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect((await instances(page, id)).length).toBe(before.length);
  expect(await page.evaluate(() => (window as any).__app.doc.scatter[0].density)).toBe(0.6);
});

test('alt-drag cuts a road through the forest', async ({ page }) => {
  const id = await paintForest(page);
  await page.evaluate(() => { (window as any).__app.tools.scatter.brush = 1; });
  const before = await instances(page, id);
  expect(before.some((i) => Math.abs(i.pos.x - 5.5) < 0.5)).toBe(true);
  await page.keyboard.down('Alt');
  await drag(page, [5.5, 3], [5.5, 8]);
  await page.keyboard.up('Alt');
  const after = await instances(page, id);
  expect(after.length).toBeLessThan(before.length);
  expect(after.length).toBeGreaterThan(before.length / 2);
  expect(after.every((i) => Math.abs(i.pos.x - 5.5) >= 0.5)).toBe(true);
});

test('break apart makes ordinary props, each where it was', async ({ page }) => {
  const id = await paintForest(page);
  const at = (list: Pick<Inst, 'pos'>[]) => list.map((o) => `${o.pos.x},${o.pos.y}`).sort();
  const was = at(await instances(page, id));
  expect(was.length).toBeGreaterThan(1);
  await page.locator('[data-scatter-break]').click();
  const r = await page.evaluate(() => {
    const d = (window as any).__app.doc;
    return { objects: d.objects, scatter: (d.scatter ?? []).length };
  });
  expect(at(r.objects)).toEqual(was);
  expect(r.scatter).toBe(0);
});

test('reshuffle changes the arrangement', async ({ page }) => {
  const id = await paintForest(page);
  const sig = async () => (await instances(page, id)).map((i) => `${i.key}@${i.pos.x.toFixed(2)},${i.pos.y.toFixed(2)}`).join('|');
  const before = await sig();
  await page.locator('[data-scatter-reshuffle]').click();
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(await sig()).not.toBe(before);
});

test('preset, prop ticks, "more" and delete each record one undo step', async ({ page }) => {
  await paintForest(page);
  const area = () => page.evaluate(() => { const a = (window as any).__app.doc.scatter?.[0]; return a && { preset: a.preset, picks: a.picks.map((p: any) => `${p.asset}${p.more ? '+' : ''}`) }; });
  await page.locator('select[data-scatter-preset]').selectOption('rocky');
  expect(await area()).toEqual({ preset: 'rocky', picks: ['starter:rock+', 'starter:bush'] });
  await page.locator('select[data-scatter-preset]').selectOption({ label: 'Cave growth' });
  expect(await area()).toEqual({ preset: 'cave', picks: ['starter:mushrooms+', 'starter:stalagmites', 'starter:crystals'] });
  await page.evaluate(() => (window as any).__app.undo());
  await page.locator('[data-scatter-pick="starter:bush"]').uncheck();
  expect(await area()).toEqual({ preset: 'custom', picks: ['starter:rock+'] });
  await page.locator('[data-scatter-more="starter:rock"]').click();
  expect(await area()).toEqual({ preset: 'custom', picks: ['starter:rock'] });
  await page.evaluate(() => (window as any).__app.undo());
  expect((await area())!.picks).toEqual(['starter:rock+']);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await area()).toEqual({ preset: 'rocky', picks: ['starter:rock+', 'starter:bush'] });
  await page.locator('[data-action="delete-selection"]').click();
  expect(await areaIds(page)).toEqual([]);
});

test('with nothing selected the Scatter panel edits the settings for the next area', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('t');
  await expect(page.locator('.props h2', { hasText: 'New scatter area' })).toBeVisible();
  await expect(page.getByText('Drag to paint an area. Click an area to select it. Alt-drag cuts. Esc deselects.')).toBeVisible();
  await page.locator('select[data-scatter-preset]').selectOption('scrub');
  await slide(page, '[data-scatter-brush]', '4');
  expect(await page.evaluate(() => (window as any).__app.tools.scatter.brush)).toBe(4);
  await drag(page, [3, 5.5], [8, 5.5]);
  expect(await page.evaluate(() => (window as any).__app.doc.scatter[0].preset)).toBe('scrub');
  await page.keyboard.press('Escape');
  await expect(page.locator('select[data-scatter-preset]')).toHaveValue('scrub');
});

test('editing the New scatter area panel never touches the shared defaults', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('t');
  await page.locator('[data-scatter-pick="starter:bush"]').uncheck();
  await page.locator('[data-scatter-more="starter:tree"]').click();
  await page.locator('select[data-scatter-preset]').selectOption('rocky');
  await page.locator('[data-scatter-pick="starter:tree"]').check();
  await slide(page, '[data-scatter-density]', '0.3');
  await slide(page, '[data-scatter-size-min]', '0.6');
  await slide(page, '[data-scatter-size-max]', '1.4');
  const tool = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__app.tools.scatter.settings)));
  expect(tool.density).toBe(0.3);
  expect(tool.sizeMin).toBe(0.6);
  const defaults = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__scatterDefaults)));
  expect(defaults).toEqual({
    preset: 'forest',
    picks: [{ asset: 'starter:tree', more: true }, { asset: 'starter:bush', more: false }, { asset: 'starter:rock', more: false }],
    density: 0.6, sizeMin: 0.8, sizeMax: 1.2,
  });
});

test('a size slider dragged past the other end shows and keeps the clamped value', async ({ page }) => {
  await paintForest(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.scatter[0] = { ...app.doc.scatter[0], sizeMin: 0.8, sizeMax: 0.8 }; app.select([]); app.select([app.doc.scatter[0].id]); });
  await slide(page, '[data-scatter-size-min]', '1.2');
  await expect(page.locator('[data-scatter-size-min]')).toHaveValue('0.8');
  await expect(page.locator('[data-scatter-size-min] ~ output')).toHaveText('80%');
  const a = await page.evaluate(() => { const s = (window as any).__app.doc.scatter[0]; return [s.sizeMin, s.sizeMax]; });
  expect(a).toEqual([0.8, 0.8]);
});

const pickRows = (page: Page) => page.locator('label.scatter-pick-row:visible [data-scatter-pick]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.scatterPick!.slice(8)));

test('the chosen objects come first, and the list can be searched', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await paintForest(page);
  const all = await pickRows(page), names = await page.locator('.scatter-pick-row .pick-name').allTextContents();
  expect(all.slice(0, 3)).toEqual(['tree', 'bush', 'rock']);
  expect(names.slice(3)).toEqual([...names.slice(3)].sort((a, b) => a.localeCompare(b)));
  const search = page.locator('[data-scatter-search]'), steps = await page.evaluate(() => (window as any).__app.history.revision);
  await search.click();
  await page.keyboard.type('fire');
  expect(await pickRows(page)).toEqual(['tree', 'bush', 'rock', 'brazier', 'campfire', 'forge', 'hearth', 'stove', 'torch-stand']);
  expect(await page.evaluate(() => (window as any).__app.history.revision)).toBe(steps);
  await page.keyboard.press('ArrowLeft');
  await page.locator('[data-scatter-pick="starter:campfire"]').click();
  expect(await pickRows(page)).toEqual(['tree', 'bush', 'rock', 'campfire', 'brazier', 'forge', 'hearth', 'stove', 'torch-stand']);
  expect(await page.evaluate(() => (window as any).__app.history.revision)).toBe(steps + 1);
  // The cursor is where it was.
  await expect(search).toBeFocused();
  await page.keyboard.type('x');
  await expect(search).toHaveValue('firxe');
  // Esc empties the box and leaves the area picked.
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  expect(await pickRows(page)).toHaveLength(all.length);
  expect(await page.evaluate(() => (window as any).__app.selected().length)).toBe(1);
  // Something else picked: the search is over.
  await search.fill('fire');
  await page.evaluate(() => { const app = (window as any).__app, was = app.selected(); app.select([]); app.select(was); });
  await expect(search).toHaveValue('');
});

test('a tick far down the list leaves the list where it was', async ({ page }) => {
  await paintForest(page);
  const list = page.locator('.scatter-picks');
  await page.locator('[data-scatter-pick="starter:well"]').scrollIntoViewIfNeeded();
  const top = await list.evaluate((e) => e.scrollTop);
  expect(top).toBeGreaterThan(300);
  await page.locator('[data-scatter-pick="starter:well"]').check();
  expect(await list.evaluate((e) => e.scrollTop)).toBe(top);
});

test('the brush size stands above the list, in sight', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await setup(page);
  await page.keyboard.press('t');
  await expect(page.locator('[data-scatter-brush]')).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.props section').first().locator('.field > span:first-child').allTextContents()).toEqual(['Preset', 'Brush size', 'Density', 'Smallest', 'Largest', 'Objects']);
});

test('the Objects list picks up art imported while an area is selected', async ({ page }) => {
  await paintForest(page);
  await expect(page.locator('[data-scatter-pick="user:new"]')).toHaveCount(0);
  await addSolidAsset(page, 'user:new', '#f00');
  await page.evaluate(() => { for (const cb of (window as any).__app.library.listeners) cb(); });
  await expect(page.locator('[data-scatter-pick="user:new"]')).toHaveCount(1);
});

test('New scatter area shows whenever no area is selected', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('t');
  const heading = page.locator('.props h2', { hasText: 'New scatter area' });
  await expect(heading).toBeVisible();
  await pushForest(page, 'a1', 1, 1, 4, 4);
  await pushForest(page, 'a2', 5, 5, 8, 8);
  await page.evaluate(() => (window as any).__app.select(['a1', 'a2']));
  await expect(heading).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.select(['a1']));
  await expect(heading).toHaveCount(0);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.select(['crate', 'a2']);
  });
  await expect(heading).toHaveCount(0);
  // An object (no area) selected: the spec's "with no area selected" holds.
  await page.evaluate(() => (window as any).__app.select(['crate']));
  await expect(heading).toBeVisible();
  await page.evaluate(() => (window as any).__app.select([]));
  await expect(heading).toBeVisible();
});

/** How often areas were placed, and how far from where they lie they are drawn. */
const drawn = (page: Page) => page.evaluate(() => {
  const views = [...(window as any).__app.renderer.stack.views.values()].filter((v: any) => v.scatter);
  return { placed: views.reduce((n: number, v: any) => n + v.scatter.placements(), 0), away: views.flatMap((v: any) => v.scatter.children.map((c: any) => [c.position.x, c.position.y])) };
});
const undoable = (page: Page): Promise<boolean> => page.evaluate(() => (window as any).__app.history.canUndo());

test('a picked area is dragged with its trees, and placed anew only where it is let go', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'wall', points: [{ x: 7, y: 4 }, { x: 7, y: 9 }], kinds: ['wall'] });
    app.setTool('select');
  });
  await pushForest(page, 'a1', 1, 1, 4, 5);
  const before = await instances(page, 'a1'), tree = before.find((i) => i.asset === 'starter:tree')!.pos;
  const from: [number, number] = [tree.x, tree.y], there: [number, number] = [tree.x + 4.6, tree.y + 3.1];
  // Not picked yet: the same drag draws a box.
  await drag(page, from, there);
  expect([await page.evaluate(() => (window as any).__app.selected()), await undoable(page)]).toEqual([[], false]);

  const a = await at(page, ...from), b = await at(page, ...there), green = await pixelAtGrid(page, ...from);
  await page.mouse.click(a.x, a.y);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['a1']);
  const { placed } = await drawn(page);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  expect(await drawn(page)).toEqual({ placed, away: [[4.5, 3]] });
  const moved = await pixelAtGrid(page, tree.x + 4.5, tree.y + 3);
  expect(close(moved, green, 8), `${JSON.stringify(moved)} vs ${JSON.stringify(green)}`).toBe(true);
  // Its outline goes along: its upper left corner lies at 5.5, 4 now.
  const line = await pixelAtGrid(page, 6.5, 4.0);
  expect(Math.max(Math.abs(line.r - 0x9c), Math.abs(line.g - 0x2e), Math.abs(line.b - 0x1b)), JSON.stringify(line)).toBeLessThanOrEqual(60);
  await page.mouse.up();
  expect(await drawn(page)).toEqual({ placed: placed + 1, away: [[0, 0]] });

  // The same trees, but for those that would stand in the wall there.
  const spot = ({ x, y }: { x: number; y: number }) => `${x.toFixed(4)},${y.toFixed(4)}`;
  const after = await instances(page, 'a1'), was = new Set(before.map((i) => `${i.asset} ${spot({ x: i.pos.x + 4.5, y: i.pos.y + 3 })}`));
  expect(after.length).toBeGreaterThan(3);
  expect(after.length).toBeLessThan(before.length);
  expect(after.filter((i) => !was.has(`${i.asset} ${spot(i.pos)}`)).length).toBeLessThan(after.length / 3);
  for (const i of after) expect(Math.abs(i.pos.x - 7), spot(i.pos)).toBeGreaterThan(0.1);

  await page.keyboard.press('Control+z');
  expect([await instances(page, 'a1'), await undoable(page)]).toEqual([before, false]);
});

test('a dragged area keeps off a road where it lands, stops at the edge, and Escape puts it back', async ({ page }) => {
  await setup(page);
  await pushPath(page, { id: 'road', points: [{ x: 0, y: 8 }, { x: 10, y: 8 }], style: 'dirt-road', texture: 'starter:dirt', width: 1, edges: 0.5, bank: false });
  await pushForest(page, 'a1', 1, 1, 5, 5);
  await page.evaluate(() => { const app = (window as any).__app; app.setTool('select'); app.select(['a1']); });
  const before = await instances(page, 'a1'), { x, y } = before[0].pos, a = await at(page, x, y), b = await at(page, x + 2, y + 4);
  const { placed } = await drawn(page);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  expect((await drawn(page)).away).toEqual([[2, 4]]);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await drawn(page)).toEqual({ placed, away: [[0, 0]] });
  expect([await instances(page, 'a1'), await undoable(page)]).toEqual([before, false]);

  // Further than the map goes: to the left by 1 at most, down by 5.
  await drag(page, [x, y], [x - 1.9, y + 5.6 > 9.9 ? 9.9 : y + 5.6]);
  const box = await page.evaluate(() => {
    const m: Uint8Array = (window as any).__app.doc.scatter[0].mask, i = [...m.keys()].filter((k) => m[k]);
    return [Math.min(...i.map((k) => k % 80)), Math.min(...i.map((k) => Math.floor(k / 80))), Math.max(...i.map((k) => k % 80)), Math.max(...i.map((k) => Math.floor(k / 80)))].map((v) => v / 8);
  });
  expect(box).toEqual([0, 6, 3.875, 9.875]);
  const after = await instances(page, 'a1');
  expect(after.length).toBeGreaterThan(3);
  for (const i of after) expect(Math.abs(i.pos.y - 8)).toBeGreaterThan(0.4);
});

test('a picked area has the turn buttons, and a quarter turn or a mirror is one step', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 1, 2, 7, 4);
  await page.evaluate(() => (window as any).__app.select(['a1']));
  const buttons = page.locator('aside.properties [data-turn]'), size = () => page.evaluate(() => {
    const m: Uint8Array = (window as any).__app.doc.scatter[0].mask, i = [...m.keys()].filter((k) => m[k]);
    return [new Set(i.map((k) => k % 80)).size / 8, new Set(i.map((k) => Math.floor(k / 80))).size / 8];
  });
  await expect(buttons).toHaveText(['Turn left', 'Turn right', 'Mirror']);
  await buttons.nth(1).click();
  expect(await size()).toEqual([2, 6]);
  await buttons.nth(2).click();
  expect(await size()).toEqual([2, 6]);
  for (let i = 0; i < 2; i++) await page.evaluate(() => (window as any).__app.undo());
  expect([await size(), await undoable(page)]).toEqual([[6, 2], false]);
});

test('turned at the edge an area is drawn whole, over the edge as well and when all is drawn anew, and is whole again back on the map', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 3, 3, 7, 7);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 8, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.setTool('select');
    app.select(['a1', 'crate']);
  });
  const { x, y } = (await instances(page, 'a1')).at(-1)!.pos, to = async (dx: number, dy = 0) => { const p = await at(page, x + dx, y + dy); await page.mouse.move(p.x, p.y, { steps: 3 }); };
  await to(0);
  await page.mouse.down();
  await to(-5, -3);
  await page.keyboard.press('r');
  const { away, placed } = await drawn(page);
  // What was beside the map to the left is above it now.
  expect(away).toEqual([[0, -1]]);
  await page.evaluate(() => { const app = (window as any).__app; app.renderer.stack.forgetViews(); app.refresh(); });
  expect((await drawn(page)).away).toEqual(away);
  expect(placed).toBeGreaterThan(0);
  await to(0);
  await page.mouse.up();
  const cells = () => page.evaluate(() => (window as any).__app.doc.scatter[0].mask.reduce((a: number, b: number) => a + b, 0) / 64);
  expect([await cells(), (await drawn(page)).away]).toEqual([16, [[0, 0]]]);
  await page.keyboard.press('Control+z');
  expect([await cells(), await undoable(page)]).toEqual([16, false]);
});
