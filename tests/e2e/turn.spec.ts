import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, openApp } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function hover(page: Page, gx: number, gy: number) { const p = await at(page, gx, gy); await page.mouse.move(p.x, p.y, { steps: 4 }); }
async function box(page: Page, from: [number, number], to: [number, number]) {
  await hover(page, ...from); await page.mouse.down();
  await hover(page, ...to); await page.mouse.up();
}
const button = (page: Page, way: 'left' | 'right' | 'mirror') => page.locator(`aside.properties [data-turn="${way}"]`);

/** The average colour of the box `reach` squares around each place, from one screenshot. */
async function colours(page: Page, places: [x: number, y: number, reach: number][]): Promise<number[][]> {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const spots = await page.evaluate((places) => places.map(([x, y, n]) => {
    const app = (window as any).__app, r = app.renderer.canvas.getBoundingClientRect(), a = app.renderer.viewport.gridToScreen({ x: x - n, y: y - n }), b = app.renderer.viewport.gridToScreen({ x: x + n, y: y + n });
    return [r.left + a.x, r.top + a.y, r.left + b.x, r.top + b.y].map(Math.round);
  }), places);
  const png = decodePng(await page.screenshot());
  return spots.map(([x0, y0, x1, y1]) => {
    const sum = [0, 0, 0];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) sum[c] += png.data[(y * png.width + x) * 4 + c];
    return sum.map((v) => v / ((x1 - x0) * (y1 - y0)));
  });
}
const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

/** The room squares: left, top, width and height of the box around them. */
const roomsBox = (page: Page) => page.evaluate(() => {
  const d = (window as any).__app.doc, on = [...d.rooms.ids].flatMap((n: number, i: number) => (n ? [[i % d.width, Math.floor(i / d.width)]] : []));
  const xs = on.map((p) => p[0]), ys = on.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x + 1, Math.max(...ys) - y + 1];
});

/** A 30x20 map with one room of 7x3 squares at (3, 3) and a chest in it. */
async function hall(page: Page) {
  await openApp(page);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 30, height: 20 }));
    const e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 }), t = app.tools.room;
    Object.assign(t, { floor: 'starter:wood-planks', roof: null });
    t.onPointerDown(e(3.5, 3.5)); t.onPointerMove(e(9.5, 5.5)); t.onPointerUp(e(9.5, 5.5));
    app.doc.objects.push({ id: 'chest', asset: 'starter:chest', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.setTool('select');
    app.refresh();
    await app.renderer.settled();
  });
}

test('The Crossing Inn turns right with the button: floors, doors, furniture and what Roll20 gets', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app;
    app.setDoc(w.__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build());
    await app.renderer.settled();
  });
  const state = () => page.evaluate(() => {
    const d = (window as any).__app.doc;
    const paint = d.layers.filter((l: any) => l.ground).map((l: any) => [...l.ground.weights].map((w: Uint8ClampedArray) => w.reduce((a, b, i) => (a * 31 + b * (i % 7)) % 1e9, 7)));
    return JSON.stringify([d.walls, d.objects, d.lights, d.paths, [...d.rooms.ids], paint]);
  });
  type Line = [number, number][];
  const uvtt = (): Promise<{ walls: Line[]; doors: Line[]; lights: Line }> => page.evaluate(async () => {
    const w = window as any, r = await w.__export.prepareExport(w.__app, { kind: 'uvtt', ppg: 70, format: 'png' }), u = JSON.parse(new TextDecoder().decode(r.data));
    const line = (l: { x: number; y: number }[]) => l.map((p) => [p.x, p.y]);
    return { walls: u.line_of_sight.map(line), doors: u.portals.map((p: any) => line(p.bounds)), lights: u.lights.map((l: any) => [l.position.x, l.position.y]) } as any;
  });
  /** Where a quarter turn about the middle of the inn's 12x6 squares at (9, 7) takes a point. */
  const to = ([x, y]: number[]): [number, number] => [25 - y, x - 5];
  const flat = (lines: number[][][]) => lines.map((l) => JSON.stringify([...l].sort((a, b) => a[0] - b[0] || a[1] - b[1]))).sort();

  const before = await state(), sent = await uvtt();
  // A door, a table, the stone floor's corner by the step in the wall, the grass past it, the wood floor.
  // The textures run on as they did, so a square of planks shows other planks than before.
  const places: [number, number, number][] = [[13, 13, 0.12], [14.5, 9, 0.3], [16.5, 7.6, 0.25], [18.5, 7.4, 0.2], [18.5, 10.5, 0.45]];
  const was = await colours(page, places);
  await box(page, [8.4, 6.4], [21.4, 13.4]);
  await button(page, 'right').click();
  await page.evaluate(() => (window as any).__app.select([]));
  const now = await colours(page, places.map(([x, y, n]) => [...to([x, y]), n]));
  const [left] = await colours(page, [[20.5, 10.5, 0.2]]);
  await page.screenshot({ path: test.info().outputPath('turned-inn.png') });
  now.forEach((c, i) => expect(apart(c, was[i]), `place ${i}: ${c} for ${was[i]}`).toBeLessThan(i === 4 ? 25 : 15));
  // The floors, the grass and the furniture don't look alike, so these say something.
  for (const [a, b] of [[0, 2], [1, 2], [2, 3], [2, 4], [3, 4]]) expect(apart(was[a], was[b]), `${a} and ${b}`).toBeGreaterThan(25);
  expect(apart(left, was[3])).toBeLessThan(15);
  expect(await roomsBox(page)).toEqual([12, 4, 6, 12]);

  const got = await uvtt();
  expect(flat(got.walls)).toEqual(flat(sent.walls.map((l) => l.map(to))));
  expect(flat(got.doors)).toEqual(flat(sent.doors.map((l) => l.map(to))));
  expect(got.lights).toEqual(sent.lights.map((p) => (p[0] > 8 ? to(p) : p)));
  const doors = await page.evaluate(() => (window as any).__app.doc.walls.flatMap((w: any) => w.kinds.flatMap((k: string, i: number) => (k === 'door' ? [[w.points[i], w.points[i + 1]].map((p: any) => [p.x, p.y])] : []))));
  expect(doors).toHaveLength(2);
  expect(flat(got.doors)).toEqual(expect.arrayContaining(flat(doors)));

  await page.keyboard.press('Control+z');
  expect(await state()).toBe(before);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
});

test('a copied room turns with the keys and the buttons while it is set down; the next paste is as it was copied', async ({ page }) => {
  await hall(page);
  await box(page, [2.4, 2.4], [10.6, 6.6]);
  await page.keyboard.press('Control+c');
  await hover(page, 15.5, 10.5);
  await page.keyboard.press('Control+v');
  await expect(button(page, 'mirror')).toBeVisible();
  await page.keyboard.press('r');
  await button(page, 'mirror').click();
  expect(await roomsBox(page)).toEqual([3, 3, 7, 3]);
  await hover(page, 15.5, 10.5);
  await page.mouse.down(); await page.mouse.up();
  const chests = () => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => [o.pos.x, o.pos.y, o.rotation, o.flipX]));
  // 3 wide and 7 tall around (15.5, 10.5). The chest by the left side is at the top now.
  expect(await chests()).toEqual([[4.5, 4.5, 0, false], [15.5, 8.5, 270, true]]);
  expect(await page.evaluate(() => { const d = (window as any).__app.doc; return [[14, 7], [16, 13], [13, 10], [17, 10], [15, 14]].map(([x, y]) => d.rooms.ids[y * d.width + x] > 0); })).toEqual([true, true, false, false, false]);
  await hover(page, 24.5, 10.5);
  await page.keyboard.press('Control+v');
  await page.mouse.down(); await page.mouse.up();
  expect((await chests())[2]).toEqual([22.5, 10.5, 0, false]);
});

test('R turns a room in the middle of a drag, with its outline and marks', async ({ page }) => {
  await hall(page);
  await box(page, [2.4, 2.4], [10.6, 6.6]);
  await hover(page, 6.5, 3.6);
  await page.mouse.down();
  await hover(page, 14.5, 9.6);
  await page.keyboard.press('r');
  await frames(page);
  // The chest's mark lies where the chest will be.
  const shown = await page.evaluate(() => {
    const { selection, previewCopy, world } = (window as any).__app.renderer, p = world.toLocal({ x: 4.5, y: 4.5 }, selection), b = previewCopy.getLocalBounds();
    return { chest: [p.x, p.y].map((v) => Math.round(v * 1e6) / 1e6), middle: [previewCopy.position.x + b.x + b.width / 2, previewCopy.position.y + b.y + b.height / 2].map((v) => Math.round(v * 1e6) / 1e6), angle: selection.rotation };
  });
  expect(shown).toEqual({ chest: [14.5, 8.5], middle: [14.5, 10.5], angle: Math.PI / 2 });
  expect(await roomsBox(page)).toEqual([3, 3, 7, 3]);
  await page.mouse.up();
  expect(await roomsBox(page)).toEqual([13, 7, 3, 7]);
  expect(await page.evaluate(() => { const { selection } = (window as any).__app.renderer, [chest] = (window as any).__app.doc.objects; return [chest.pos.x, chest.pos.y, chest.rotation, selection.rotation]; })).toEqual([14.5, 8.5, 90, 0]);
  await page.keyboard.press('Control+z');
  expect(await roomsBox(page)).toEqual([3, 3, 7, 3]);
  expect(await page.evaluate(() => (window as any).__app.doc.objects[0].pos)).toEqual({ x: 4.5, y: 4.5 });
});

test('turning an object with the button leaves the tool alone', async ({ page }) => {
  await hall(page);
  await page.evaluate(() => { const app = (window as any).__app; app.select(['chest']); app.setTool('scatter'); });
  await button(page, 'left').click();
  await button(page, 'mirror').click();
  expect(await page.evaluate(() => { const app = (window as any).__app, [o] = app.doc.objects; return [app.activeTool.id, o.rotation, o.flipX, app.selected()]; })).toEqual(['scatter', 345, true, ['chest']]);
});

test('turning what is picked keeps the layer that was clicked since', async ({ page }) => {
  await hall(page);
  const layer = () => page.evaluate(() => { const app = (window as any).__app; return app.doc.layers.find((l: any) => l.id === app.layerId).kind; });
  const pick = (what: string) => page.evaluate((what) => {
    const app = (window as any).__app;
    app.select(what === 'chest' ? ['chest'] : [...app.doc.walls.map((w: any) => w.id), 'chest']);
    app.selectLayer(app.doc.layers.find((l: any) => l.kind === 'paint').id);
  }, what);
  for (const what of ['chest', 'house']) {
    await pick(what);
    expect(await layer()).toBe('paint');
    for (const way of ['left', 'right', 'mirror'] as const) {
      await button(page, way).click();
      expect(await layer(), `${what} ${way}`).toBe('paint');
    }
  }
});

test('several lights or several roads alone have the buttons too; one has nothing to turn', async ({ page }) => {
  await hall(page);
  await page.evaluate(() => {
    const app = (window as any).__app, light = (id: string, x: number, y: number) => ({ id, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1 });
    app.doc.lights.push(light('l1', 14, 5), light('l2', 18, 5));
    const road = (id: string, y: number) => ({ id, points: [{ x: 14, y }, { x: 20, y }], ...(window as any).__pathDefaults() });
    app.doc.paths = [road('p1', 10), road('p2', 14)];
    app.refresh();
  });
  const pick = (...ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);
  for (const ids of [['l1'], ['p1']]) { await pick(...ids); await expect(page.locator('aside.properties [data-turn]')).toHaveCount(0); }
  await pick('l1', 'l2');
  await button(page, 'right').click();
  const lights = await page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => l.pos.y));
  expect(lights[0]).toBeLessThan(5);
  expect(lights[1]).toBeGreaterThan(5);
  await pick('p1', 'p2');
  await expect(page.locator('aside.properties [data-selection-summary]')).toHaveText('2 paths');
  await button(page, 'mirror').click();
  expect(await page.evaluate(() => (window as any).__app.doc.paths.map((p: any) => p.points.map((q: any) => q.x)))).toEqual([[20, 14], [20, 14]]);
});

test('the buttons name the keys there are, also after one is changed', async ({ page }) => {
  await hall(page);
  await page.evaluate(() => (window as any).__app.select(['chest']));
  const titles = () => page.locator('aside.properties [data-turn]').evaluateAll((all) => all.map((b) => (b as HTMLElement).title));
  expect(await titles()).toEqual(['Turn left (Shift+R)', 'Turn right (R)', 'Mirror (F)']);
  await page.evaluate(() => (window as any).__settings.set({ keys: { rotate: ['q'], flip: [] } }));
  expect(await titles()).toEqual(['Turn left (Shift+R)', 'Turn right (Q)', 'Mirror']);
});

for (const theme of ['light', 'dark'] as const) for (const textSize of ['normal', 'large'] as const) {
  test(`the three buttons fit side by side wherever they show (${theme} theme, ${textSize} text)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await hall(page);
    await page.evaluate((s) => (window as any).__settings.set(s), { theme, textSize });
    const pick = (what: string) => page.evaluate((what) => {
      const app = (window as any).__app, walls = app.doc.walls.map((w: any) => w.id);
      app.select(what === 'object' ? ['chest'] : what === 'wall' ? walls.slice(0, 1) : what === 'walls' ? walls : [...walls, 'chest']);
      if (what === 'set-down') { app.copySelection(); app.pasteCopy(); }
    }, what);
    for (const what of ['object', 'wall', 'walls', 'mixed', 'set-down']) {
      await pick(what);
      const all = page.locator('aside.properties [data-turn]');
      await expect(all).toHaveText(['Turn left', 'Turn right', 'Mirror']);
      await button(page, 'mirror').scrollIntoViewIfNeeded();
      const fit = await all.evaluateAll((all) => all.map((b) => {
        const range = document.createRange(), r = b.getBoundingClientRect(), panel = b.closest('.props')!.getBoundingClientRect();
        range.selectNodeContents(b);
        const text = range.getBoundingClientRect();
        return { top: Math.round(r.top), lines: range.getClientRects().length, inside: text.left >= r.left + 2 && text.right <= r.right - 2 && b.scrollWidth <= b.clientWidth && r.left >= panel.left && r.right <= panel.right - 8 };
      }));
      expect(fit.map((f) => [f.lines, f.inside, f.top === fit[0].top]), what).toEqual([[1, true, true], [1, true, true], [1, true, true]]);
      await page.screenshot({ path: test.info().outputPath(`panel-${what}.png`) });
    }
  });
}
