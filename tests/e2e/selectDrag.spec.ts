import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, openApp } from './helpers';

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

const placing = (page: Page) => page.evaluate(() => (window as any).__app.tools.select.placeAsset);
const chest = '[data-tab="object"] .asset-tile[data-asset="starter:chest"]';

test('a just-placed object can be dragged straight away', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="object"]');
  await page.click(chest);
  await click(page, 5, 5);
  await expect(page.locator(chest)).not.toHaveClass(/active/);
  await drag(page, [5, 5], [8, 5]);
  const objs = await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.pos));
  expect(objs).toEqual([{ x: 8, y: 5 }]);
});

test('the Select button or the armed thumbnail stops placing', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="object"]');
  await page.click(chest);
  await expect(page.locator(chest)).toHaveClass(/active/);
  await page.click('[data-tool="select"]');
  expect(await placing(page)).toBe(null);
  await expect(page.locator(chest)).not.toHaveClass(/active/);
  await page.click(chest);
  await page.click(chest);
  expect(await placing(page)).toBe(null);
  await expect(page.locator(chest)).not.toHaveClass(/active/);
});

test('walls, their corners and doors can be dragged after placing', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'a', points: [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }, { x: 8, y: 2 }], kinds: ['wall', 'door', 'wall'] });
    app.doc.walls.push({ id: 'b', points: [{ x: 2, y: 5 }, { x: 6, y: 5 }], kinds: ['wall'] });
    app.refresh();
  });
  const walls = () => page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => w.points.map((p: any) => [p.x, p.y])));
  await drag(page, [4, 5], [4, 7]);
  expect((await walls())[1]).toEqual([[2, 7], [6, 7]]);
  await drag(page, [6, 7], [7, 8]);
  expect((await walls())[1]).toEqual([[2, 7], [7, 8]]);
  await drag(page, [4.5, 2], [6.5, 2]);
  expect((await walls())[0]).toEqual([[2, 2], [6, 2], [7, 2], [8, 2]]);
  await page.keyboard.press('Control+z');
  expect((await walls())[0]).toEqual([[2, 2], [4, 2], [5, 2], [8, 2]]);
});

/** The average colour of the middle of each square, from one screenshot of the map without the marks of what is picked. */
async function colours(page: Page, squares: [number, number][]): Promise<number[][]> {
  const marks = (shown: boolean) => page.evaluate((shown) => { const r = (window as any).__app.renderer; r.selection.visible = shown; r.wake(); }, shown);
  await marks(false);
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const spots = await page.evaluate((squares) => squares.map(([x, y]) => {
    const app = (window as any).__app, r = app.renderer.canvas.getBoundingClientRect(), at = (dx: number, dy: number) => app.renderer.viewport.gridToScreen({ x: x + dx, y: y + dy });
    const a = at(0.2, 0.2), b = at(0.8, 0.8);
    return [r.left + a.x, r.top + a.y, r.left + b.x, r.top + b.y].map(Math.round);
  }), squares);
  const png = decodePng(await page.screenshot());
  await marks(true);
  return spots.map(([x0, y0, x1, y1]) => {
    const sum = [0, 0, 0];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) sum[c] += png.data[(y * png.width + x) * 4 + c];
    return sum.map((v) => v / ((x1 - x0) * (y1 - y0)));
  });
}
const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

test('The Crossing Inn is dragged four squares with its floor, walls, furniture and roof', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, doc = w.__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build();
    // The inn is shown inside; here it has a roof.
    doc.rooms.roofs = Uint8Array.from(doc.rooms.ids, (id: number) => (id ? 1 : 0));
    app.setDoc(doc);
    await app.renderer.settled();
  });
  const showRoofs = (shown: boolean) => page.evaluate((shown) => {
    const app = (window as any).__app;
    app.doc.layers.find((l: any) => l.kind === 'roofs').hidden = !shown;
    app.refresh();
  }, shown);
  const state = () => page.evaluate(() => {
    const app = (window as any).__app, d = app.doc;
    const paint = d.layers.filter((l: any) => l.ground).map((l: any) => [...l.ground.weights].map((w: Uint8ClampedArray) => w.reduce((a, b, i) => (a * 31 + b * (i % 7)) % 1e9, 7)));
    return JSON.stringify([d.walls, d.objects, d.lights, d.paths, [...d.rooms.ids], [...(d.rooms.roofs ?? [])], paint]);
  });
  const uvtt = () => page.evaluate(async () => {
    const w = window as any, r = await w.__export.prepareExport(w.__app, { kind: 'uvtt', ppg: 70, format: 'png' }), u = JSON.parse(new TextDecoder().decode(r.data));
    const line = (l: { x: number; y: number }[]) => l.map((p) => [p.x, p.y]);
    return { walls: u.line_of_sight.map(line), doors: u.portals.map((p: any) => line(p.bounds)), lights: u.lights.map((l: any) => [l.position.x, l.position.y]) };
  });
  const selected = (): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()].sort());
  const shot = (name: string) => test.info().outputPath(name);

  const before = await state(), sent = await uvtt();
  // Stone and wood floor clear of furniture, then grass beside the inn.
  const [stone, wood, grass]: [number, number][] = [[15, 10], [18, 10], [21, 7]];
  await showRoofs(false);
  const was = await colours(page, [stone, wood, grass]);
  await showRoofs(true);
  const [roof] = await colours(page, [wood]);
  await page.screenshot({ path: shot('0-start.png') });

  await drag(page, [8.4, 6.4], [21.4, 13.4]);
  const picked = await selected();
  await page.screenshot({ path: shot('1-before.png') });

  // Held by its roof, over the wood floor.
  const a = await at(page, 18.5, 10.5), b = await at(page, 14.4, 10.7);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await frames(page);
  await page.screenshot({ path: shot('2-during.png') });
  expect(await state()).toBe(before);
  expect(await page.evaluate(() => { const r = (window as any).__app.renderer; return [r.previewCopy, r.selection].map((g) => [g.position.x, g.position.y]); })).toEqual([[-4, 0], [-4, 0]]);
  // The very first picture after letting go is the finished one.
  await page.evaluate(() => {
    const w = window as any, { renderer } = w.__app;
    renderer.canvas.addEventListener('pointerup', () => { renderer.tick(); renderer.app.render(); w.__first = renderer.canvas.toDataURL(); }, { once: true });
  });
  await page.mouse.up();
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  expect(await page.evaluate(() => (window as any).__first === (window as any).__app.renderer.canvas.toDataURL())).toBe(true);
  await page.screenshot({ path: shot('3-after.png') });

  expect(await selected()).toEqual(picked);
  const [landedRoof, leftBehind] = await colours(page, [[14, 10], [18, 10]]);
  expect(apart(landedRoof, roof)).toBeLessThan(15);
  expect(apart(leftBehind, was[2])).toBeLessThan(15);
  expect(apart(leftBehind, was[1])).toBeGreaterThan(30);
  await showRoofs(false);
  const floors = await colours(page, [[11, 10], [14, 10]]);
  await page.screenshot({ path: shot('4-after-no-roof.png') });
  // The stones there are others of the same floor, 16 apart; the wood floor is about 70 away.
  expect(apart(floors[0], was[0])).toBeLessThan(25);
  expect(apart(floors[1], was[1])).toBeLessThan(15);
  await showRoofs(true);

  const by4 = (lines: number[][][]) => lines.map((l) => l.map(([x, y]) => [x - 4, y]));
  const now = await uvtt();
  expect(now.walls).toEqual(by4(sent.walls));
  expect(now.doors).toEqual(by4(sent.doors));
  expect(now.lights).toEqual(sent.lights.map(([x, y]: number[]) => (x > 8 ? [x - 4, y] : [x, y])));

  await page.keyboard.press('Control+z');
  expect(await state()).toBe(before);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
});

test('two rooms with a wall between them: dragged, undone and dragged again by the floor, the house goes whole', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    app.setDoc(w.__mapDoc.createMap({ width: 24, height: 16 }));
    for (const [floor, x0, x1] of [['starter:wood-planks', 3.5, 6.5], ['starter:flagstone', 7.5, 11.5]] as const) {
      Object.assign(t, { floor, roof: null });
      t.onPointerDown(e(x0, 3.5)); t.onPointerMove(e(x1, 6.5)); t.onPointerUp(e(x1, 6.5));
    }
    app.doc.objects.push({ id: 'bed', asset: 'starter:chest', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.setTool('select');
    app.refresh();
    await app.renderer.settled();
  });
  const state = () => page.evaluate(() => {
    const { doc: d } = (window as any).__app, on = (x: number, y: number) => d.rooms.ids[y * d.width + x] > 0;
    /** The grid edges that have a wall. */
    const edges = new Set(d.walls.flatMap((w: any) => w.points.slice(1).flatMap((b: any, i: number) => {
      const a = w.points[i], n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
      return Array.from({ length: n }, (_, k) => [a.x + sx * (k + 0.5), a.y + sy * (k + 0.5)].join());
    })));
    const shut = (x: number, y: number, w: number, h: number) => Array.from({ length: h }, (_, i) => [`${x},${y + i + 0.5}`, `${x + w},${y + i + 0.5}`]).concat(Array.from({ length: w }, (_, i) => [`${x + i + 0.5},${y}`, `${x + i + 0.5},${y + h}`])).flat().every((k) => edges.has(k));
    return { left: on(3, 3), right: on(7, 3) && shut(7, 3, 5, 4), lower: on(3, 9) && on(6, 12) && shut(3, 9, 4, 4), walls: edges.size, bed: [d.objects[0].pos.x, d.objects[0].pos.y] };
  });
  const selected = () => page.evaluate(() => (window as any).__app.selected());
  const [oldFloor, newFloor, grass]: [number, number][] = [[5, 5], [5, 11], [15, 5]];
  const was = await colours(page, [oldFloor, newFloor, grass]);
  expect(apart(was[0], was[2])).toBeGreaterThan(25);

  await drag(page, [2.4, 2.4], [7.4, 7.4]);
  const picked = await selected();
  await drag(page, [5.5, 5.5], [5.5, 11.5]);
  const moved = { left: false, right: true, lower: true, walls: 34, bed: [4.5, 10.5] };
  expect(await state()).toEqual(moved);
  const after = await selected();
  await page.keyboard.press('Control+z');
  expect(await selected()).toEqual(picked);
  await drag(page, [5.5, 5.5], [5.5, 11.5]);
  expect(await state()).toEqual(moved);
  await page.evaluate(() => (window as any).__app.select([]));
  const now = await colours(page, [oldFloor, newFloor, grass]);
  await page.screenshot({ path: test.info().outputPath('dragged-again.png') });
  expect(apart(now[0], was[2])).toBeLessThan(15);
  expect(apart(now[1], was[0])).toBeLessThan(25);

  // Something picked since stays picked; and the steps of another map don't bring back anything of this one.
  await page.evaluate(() => (window as any).__app.select(['bed']));
  await page.keyboard.press('Control+z');
  expect(await selected()).toEqual(['bed']);
  await page.keyboard.press('Control+y');
  expect(await selected()).toEqual(['bed']);
  expect(after.length).toBe(picked.length);
  const other = await page.evaluate(() => {
    const app = (window as any).__app, { doc, history } = app;
    app.undo(); app.redo();
    app.setDoc((window as any).__mapDoc.createMap({ width: 10, height: 10 }));
    app.undo(); app.redo();
    const there = app.selected();
    app.setDoc(doc, history);
    app.undo();
    return [there, app.selected()];
  });
  expect(other).toEqual([[], []]);
});

for (const [where, a, b] of [['elsewhere', [15.5, 3.5], [18.5, 5.5]], ['against its side', [9.5, 4.5], [11.5, 4.5]]] as [string, [number, number], [number, number]][]) {
  test(`a boxed house, then a room drawn ${where}: dragged without picking it again, the house arrives whole`, async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => { const w = window as any; w.__app.setDoc(w.__mapDoc.createMap({ width: 24, height: 16 })); });
    await page.click('[data-tool="room"]');
    await drag(page, [3.5, 3.5], [5.5, 6.5]);
    await drag(page, [6.5, 3.5], [8.5, 6.5]);
    await page.keyboard.press('w');
    await page.click('[data-kind="door"]');
    await click(page, 6, 4.5);
    await page.evaluate(() => {
      const app = (window as any).__app;
      app.doc.objects.push({ id: 'bed', asset: 'starter:chest', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
      app.refresh();
    });
    /** The house with its corner at (3, y): its rooms, wall edges with their kinds, floor and furniture. */
    const house = (y: number) => page.evaluate((top) => {
      const { doc: d } = (window as any).__app, w = d.width, kinds: string[] = [];
      for (const wall of d.walls) wall.kinds.forEach((kind: string, i: number) => {
        const p = wall.points[i], q = wall.points[i + 1], n = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
        for (let k = 0; k < n; k++) {
          const x = p.x + (Math.sign(q.x - p.x) * (k + 0.5)), y = p.y + (Math.sign(q.y - p.y) * (k + 0.5)) - top;
          if (x >= 3 && x <= 9 && y >= 0 && y <= 4) kinds.push(`${x},${y} ${kind}`);
        }
      });
      const squares = [0, 1, 2, 3].flatMap((y) => [3, 4, 5, 6, 7, 8].map((x) => [x, y + top]));
      const ids = squares.map(([x, y]) => d.rooms.ids[y * w + x]), { slots, weights } = d.layers[0].ground;
      return {
        rooms: ids.map((id) => (id ? ids.indexOf(id) : null)), walls: kinds.sort(),
        floor: squares.map(([x, y]) => slots[[0, 1, 2, 3].find((c) => weights[0][((y * 16 + 8) * w * 16 + x * 16 + 8) * 4 + c] === 255)!]),
        bed: [d.objects[0].pos.x, d.objects[0].pos.y - top],
      };
    }, y);
    const was = await house(3);
    expect([was.walls.length, was.walls.filter((k) => k.endsWith('door')).length, new Set(was.rooms).size]).toEqual([24, 1, 2]);
    await page.keyboard.press('v');
    await drag(page, [2.4, 2.4], [9.6, 7.6]);
    await page.click('[data-tool="room"]');
    await drag(page, a, b);
    await page.keyboard.press('v');
    await drag(page, [4.5, 5.7], [4.5, 12.7]);
    expect(await house(10)).toEqual(was);
    const left = await house(3);
    expect(left.rooms.every((id) => id === null)).toBe(true);
    expect(left.floor.every((f) => f === 'starter:grass')).toBe(true);
    // Only the wall it shares with the new room stays behind.
    expect(left.walls).toEqual(where === 'elsewhere' ? [] : ['9,1.5 wall']);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(await house(3)).toEqual(was);
    await drag(page, [4.5, 5.7], [4.5, 12.7]);
    expect(await house(10)).toEqual(was);
    await page.screenshot({ path: test.info().outputPath('dragged.png') });
  });
}
