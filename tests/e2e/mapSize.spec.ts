import { expect, test, type Page } from '@playwright/test';
import { movedTwin } from '../movedTwin';
import { actionsIdle, addSolidGrounds, decodePng, frames, menuAction, openApp, pixelsAtGrid, type RGB } from './helpers';

const PPG = 35;

/** The exported picture of a finished map or, with `twin`, of the same map moved 3 right and 2 down inside a larger one. */
async function picture(page: Page, id: string, twin: string | null) {
  const base64 = await page.evaluate(async ([id, twin, ppg]) => {
    const w = window as any;
    let doc = w.__templates.TEMPLATES.find((t: any) => t.id === id).build();
    if (twin) doc = (0, eval)(`(${twin})`)(doc, 3, 2, doc.width + 7, doc.height + 5);
    w.__app.setDoc(doc);
    const { data } = await w.__export.prepareExport(w.__app, { kind: 'image', ppg, format: 'png' });
    let s = '';
    for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return btoa(s);
  }, [id, twin, PPG] as const);
  return decodePng(Buffer.from(base64, 'base64'));
}

// Between them: a river, soft and ragged ground, woods, a cave in solid rock, stone and wooden walls, and roofs.
for (const id of ['alder-bridge', 'glimmer-cave', 'sunken-crypt', 'millbrook', 'greywatch-keep']) {
  test(`${id} looks the same with squares added all round`, async ({ page }) => {
    await openApp(page);
    const a = await picture(page, id, null), b = await picture(page, id, movedTwin.toString());
    expect([b.width - a.width, b.height - a.height]).toEqual([7 * PPG, 5 * PPG]);
    const edge = 3 * PPG;
    let differ = 0, all = 0;
    for (let y = edge; y < a.height - edge; y++) for (let x = edge; x < a.width - edge; x++) {
      const i = (y * a.width + x) * 4, j = ((y + 2 * PPG) * b.width + x + 3 * PPG) * 4;
      all++;
      if ([0, 1, 2, 3].some((c) => Math.abs(a.data[i + c] - b.data[j + c]) > 3)) differ++;
    }
    console.log(`${id}: ${differ} of ${all} pixels differ`);
    expect(differ / all).toBeLessThan(0.001);
  });
}

// The rest is about the open map changing its size.

const LEFT = 0, RIGHT = 2;
type Change = { width: number; height: number; keepX: number; keepY: number };

const resize = (page: Page, c: Change): Promise<boolean> => page.evaluate((c) => (window as any).__app.changeMapSize(c), c);
const undo = (page: Page) => page.evaluate(() => (window as any).__app.undo());
const redo = (page: Page) => page.evaluate(() => (window as any).__app.redo());
const settled = async (page: Page) => {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page, 6);
};
/** What the map is and holds, as far as these tests need it. */
const facts = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, d = app.doc;
  return { size: [d.width, d.height], origin: d.origin ?? null, paths: (d.paths ?? []).length, canUndo: app.history.canUndo(), canRedo: app.history.canRedo() };
});

/** An empty map on plain grass. */
async function blank(page: Page, width: number, height: number) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(([width, height]) => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width, height, baseTexture: 'user:grass' }));
    app.setGridVisible(false);
  }, [width, height]);
  await settled(page);
}

/** Drags the Rooms tool from one square to another. */
const room = (page: Page, from: [number, number], to: [number, number], look: { floor?: string | null; roof?: string | null }) => page.evaluate(([from, to, look]) => {
  const app = (window as any).__app, t = app.tools.room;
  // A little way inside one square too: a click makes no room.
  const e = ([x, y]: number[], in_: number) => ({ grid: { x: x + in_, y: y + in_ }, screen: { x: 0, y: 0 }, button: 0 });
  Object.assign(t, { shape: 'box', floor: null, roof: null, ...look });
  t.onPointerDown(e(from, 0.42)); t.onPointerMove(e(to, 0.58)); t.onPointerUp(e(to, 0.58));
}, [from, to, look] as const);

/** Clicks with the Roads & rivers tool. */
const roadPoints = (page: Page, points: [number, number][]) => page.evaluate((points) => {
  const app = (window as any).__app;
  app.setTool('path');
  points.forEach(([x, y], i) => {
    const e = { grid: { x, y }, screen: { x: 100 * i, y: 0 }, button: 0 };
    app.activeTool.onPointerDown(e); app.activeTool.onPointerUp(e);
  });
}, points);

/** The canvas with the square x, y at its top left and whole pixels to a square. */
async function canvas(page: Page, x: number, y: number) {
  await page.evaluate(([x, y, ppg]) => {
    const v = (window as any).__app.renderer.viewport;
    v.zoom = ppg / 70;
    v.offset = { x: -x * ppg, y: -y * ppg };
  }, [x, y, PPG]);
  await settled(page);
  const url: string = await page.evaluate(() => (window as any).__app.renderer.canvas.toDataURL('image/png'));
  return decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
}

/** How many pixels of `w` x `h` squares, from the square x, y on, are further apart than 3 of 255. */
function differing(a: Awaited<ReturnType<typeof canvas>>, b: typeof a, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let py = y * PPG; py < (y + h) * PPG; py++) for (let px = x * PPG; px < (x + w) * PPG; px++) {
    const i = (py * a.width + px) * 4;
    if ([0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[i + c]) > 3)) n++;
  }
  return n;
}

test('squares added on the left: the whole map shows, the grid covers it, and what was there looks the same', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build());
    app.setGridVisible(false);
  });
  const before = await canvas(page, 0, 0);
  expect(await resize(page, { width: 34, height: 16, keepX: RIGHT, keepY: LEFT })).toBe(true);
  expect((await facts(page)).size).toEqual([34, 16]);
  await expect(page.locator('.status-size')).toHaveText('34 × 16 squares');

  const corners = await page.evaluate(() => {
    const { viewport: v, screenSize } = (window as any).__app.renderer;
    return { a: v.gridToScreen({ x: 0, y: 0 }), b: v.gridToScreen({ x: 34, y: 16 }), screenSize };
  });
  expect(Math.min(corners.a.x, corners.a.y)).toBeGreaterThan(0);
  expect(corners.b.x).toBeLessThan(corners.screenSize.width);
  expect(corners.b.y).toBeLessThan(corners.screenSize.height);

  const w = 24 - 6, h = 16 - 6;
  expect(Math.min(before.width / PPG, before.height / PPG)).toBeGreaterThan(13);
  const wide = Math.min(w, Math.floor(before.width / PPG) - 3);
  const after = await canvas(page, 10, 0);
  const n = differing(before, after, 3, 3, wide, h);
  console.log(`crossing-inn: ${n} of ${wide * h * PPG * PPG} pixels differ`);
  expect(n / (wide * h * PPG * PPG)).toBeLessThan(0.001);

  // Every line of the grid, in the new squares and at the far side.
  for (const from of [0, 16]) {
    const plain = await canvas(page, from, 0);
    await page.evaluate(() => (window as any).__app.setGridVisible(true));
    const lined = await canvas(page, from, 0);
    await page.evaluate(() => (window as any).__app.setGridVisible(false));
    const y = Math.floor(2.5 * PPG);
    for (let x = 1; x <= Math.min(34 - from - 1, Math.floor(plain.width / PPG) - 1); x++) {
      const line = [-1, 0, 1].some((d) => {
        const i = (y * plain.width + x * PPG + d) * 4;
        return Math.abs(plain.data[i] - lined.data[i]) + Math.abs(plain.data[i + 1] - lined.data[i + 1]) > 10;
      });
      expect(line, `a grid line at ${from + x}`).toBe(true);
    }
  }
});

test('Undo and Redo through size changes, paint and a room show the right map at each step', async ({ page }) => {
  await blank(page, 14, 10);
  /** Colours at the painted square, in the room, and where they lie before the second change; the backdrop counts as "off". */
  const look = async () => {
    const at: [number, number][] = [[12.5, 2.5], [15.5, 5.5], [2.5, 2.5], [5.5, 5.5]];
    const { size } = await facts(page);
    const name = (c: RGB) => (c.b > 100 ? 'other' : c.r > 110 ? 'dirt' : c.g > 100 ? 'grass' : 'other');
    const colours = await pixelsAtGrid(page, at);
    return [size.join('x'), ...at.map(([x], i) => (x < size[0] ? name(colours[i]) : 'off'))].join(' ');
  };
  const steps: string[] = [await look()];
  const step = async (change: () => Promise<unknown>) => { await change(); await settled(page); steps.push(await look()); };
  await step(() => resize(page, { width: 24, height: 10, keepX: RIGHT, keepY: LEFT }));
  await step(() => page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.brush;
    app.setTool('brush');
    app.doc.layers[0].ground.slots[1] = 'user:dirt';
    app.refresh();
    Object.assign(t, { mode: 'squares', shape: 'pencil', slot: 1 });
    const e = { grid: { x: 12.5, y: 2.5 }, screen: { x: 0, y: 0 }, button: 0 };
    t.onPointerDown(e); t.onPointerUp(e);
  }));
  await step(() => room(page, [14, 4], [17, 7], { floor: 'user:dirt' }));
  await step(() => resize(page, { width: 14, height: 10, keepX: RIGHT, keepY: LEFT }));
  expect(steps).toEqual([
    '14x10 grass off grass grass',
    '24x10 grass grass grass grass',
    '24x10 dirt grass grass grass',
    '24x10 dirt dirt grass grass',
    '14x10 grass off dirt dirt',
  ]);
  for (let round = 0; round < 2; round++) {
    for (let i = steps.length - 2; i >= 0; i--) { await undo(page); await settled(page); expect(await look(), `undone to ${i}`).toBe(steps[i]); }
    for (let i = 1; i < steps.length; i++) { await redo(page); await settled(page); expect(await look(), `redone to ${i}`).toBe(steps[i]); }
  }
});

test('one-square roofs are drawn on their own squares when the map gets wider', async ({ page }) => {
  await blank(page, 20, 8);
  await room(page, [5, 1], [5, 1], { roof: 'slate' });
  // On a map 25 wide this one has the square number that the other has now.
  await room(page, [0, 1], [0, 1], { roof: 'slate' });
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setTool('select');
    app.select(['roof:25']);
  });
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['roof:25']);
  await resize(page, { width: 25, height: 8, keepX: LEFT, keepY: LEFT });
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);
  await settled(page);
  const roofed = async () => (await pixelsAtGrid(page, [[5.5, 1.3], [0.5, 1.3], [10.5, 1.3], [5.5, 3.5]])).map((c) => !(c.g > c.r + 40 && c.g > c.b + 40));
  expect(await roofed()).toEqual([true, true, false, false]);
  await undo(page);
  await settled(page);
  expect(await roofed()).toEqual([true, true, false, false]);
});

test('Undo with an unfinished road takes back its points, and the size only after the last of them', async ({ page }) => {
  await blank(page, 14, 10);
  for (const points of [[[2, 2]], [[2, 2], [8, 6], [11, 3]]] as [number, number][][]) {
    await resize(page, { width: 20, height: 10, keepX: RIGHT, keepY: LEFT });
    await roadPoints(page, points);
    for (let i = 0; i < points.length; i++) {
      await undo(page);
      expect(await facts(page)).toMatchObject({ size: [20, 10], origin: { x: 6, y: 0 }, paths: 0 });
    }
    await undo(page);
    expect(await facts(page)).toMatchObject({ size: [14, 10], origin: null, paths: 0, canUndo: false });
    expect(await page.evaluate(() => (window as any).__app.renderer.previewPath)).toBe(null);
  }
});

test('Redo of a size change with an unfinished road drops the road and keeps what else can be redone', async ({ page }) => {
  await blank(page, 14, 10);
  await resize(page, { width: 20, height: 10, keepX: RIGHT, keepY: LEFT });
  await room(page, [8, 2], [10, 4], {});
  await undo(page);
  await undo(page);
  await roadPoints(page, [[2, 2], [8, 6]]);
  await redo(page);
  expect(await facts(page)).toMatchObject({ size: [20, 10], paths: 0, canRedo: true });
  expect(await page.evaluate(() => (window as any).__app.renderer.previewPath)).toBe(null);
  // The tool starts afresh: one click and Enter make no road.
  await roadPoints(page, [[4, 4]]);
  await page.keyboard.press('Enter');
  expect((await facts(page)).paths).toBe(0);
});

test('a road being drawn when the size changes is finished where it was drawn', async ({ page }) => {
  await blank(page, 14, 10);
  await roadPoints(page, [[2, 2], [8, 6]]);
  await resize(page, { width: 20, height: 10, keepX: RIGHT, keepY: LEFT });
  expect(await page.evaluate(() => (window as any).__app.doc.paths.map((p: any) => p.points))).toEqual([[{ x: 8, y: 2 }, { x: 14, y: 6 }]]);
});

test('a room copied before the size changed lands under the pointer; a change takes its outline away', async ({ page }) => {
  await blank(page, 14, 10);
  await room(page, [1, 1], [3, 3], { floor: 'user:dirt' });
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setTool('select');
    app.select(app.doc.walls.map((w: any) => w.id));
    app.copySelection();
  });
  await resize(page, { width: 24, height: 12, keepX: RIGHT, keepY: RIGHT });
  const point = async (x: number, y: number) => {
    const p = await page.evaluate(([x, y]) => {
      const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }, [x, y]);
    await page.mouse.move(p.x, p.y);
  };
  await point(5.5, 4.5);
  await page.keyboard.press('Control+v');
  await expect(page.locator('[data-set-down]')).toHaveCount(1);
  expect(await resize(page, { width: 26, height: 12, keepX: RIGHT, keepY: RIGHT })).toBe(true);
  await expect(page.locator('[data-set-down]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.renderer.copyOutline)).toBe(null);
  await undo(page);
  expect((await facts(page)).size).toEqual([24, 12]);

  await point(5.5, 4.5);
  await page.keyboard.press('Control+v');
  await page.mouse.down();
  await page.mouse.up();
  await settled(page);
  const squares = await page.evaluate(() => {
    const d = (window as any).__app.doc;
    return [...d.rooms.ids].flatMap((id: number, i: number) => (id ? [`${i % d.width},${Math.floor(i / d.width)}`] : []));
  });
  const block = (x: number, y: number) => [0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => `${x + dx},${y + dy}`));
  expect(new Set(squares)).toEqual(new Set([...block(11, 3), ...block(4, 3)]));
  const [there, beside] = await pixelsAtGrid(page, [[5.5, 4.5], [8.5, 4.5]]);
  expect(there.r).toBeGreaterThan(110);
  expect(beside.r).toBeLessThan(80);

  // Redo while an outline shows takes it away too.
  await undo(page);
  await undo(page);
  await point(2.5, 2.5);
  await page.keyboard.press('Control+v');
  await expect(page.locator('[data-set-down]')).toHaveCount(1);
  await redo(page);
  await expect(page.locator('[data-set-down]')).toHaveCount(0);
  expect((await facts(page)).size).toEqual([24, 12]);
});

test('cutting through a selected room leaves nothing selected; Undo and Redo bring back what was', async ({ page }) => {
  await blank(page, 14, 10);
  await room(page, [1, 1], [6, 4], { roof: 'slate' });
  const picked = await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.lights.push({ id: 'gone', pos: { x: 1.5, y: 1.5 }, radius: 2, color: '#ffffff', intensity: 1 }, { id: 'stays', pos: { x: 5.5, y: 2.5 }, radius: 2, color: '#ffffff', intensity: 1 });
    app.setTool('select');
    app.select([...app.doc.walls.map((w: any) => w.id), 'gone', 'stays', 'roof:15']);
    return app.selected();
  });
  expect(picked).toHaveLength(7);
  const selected = () => page.evaluate(() => (window as any).__app.selected());
  const pick = (ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);
  const cut = { width: 10, height: 10, keepX: RIGHT, keepY: LEFT };
  await resize(page, cut);
  expect(await selected()).toEqual([]);
  await undo(page);
  expect(await selected()).toEqual(picked);
  await redo(page);
  expect(await selected()).toEqual([]);
  // What is picked since stays, unless it is a room whose walls the step takes away.
  await pick(['stays']);
  await undo(page);
  expect(await selected()).toEqual(['stays']);
  await redo(page);
  await page.evaluate(() => { const app = (window as any).__app; app.select([...app.doc.walls.map((w: any) => w.id), 'stays']); });
  await undo(page);
  expect(await selected()).toEqual([]);

  // Without a wall among them, the rest stays; and a size that only grows keeps the house, but not its roof.
  await pick(['gone', 'stays']);
  await resize(page, cut);
  expect(await selected()).toEqual(['stays']);
  await undo(page);
  expect(await selected()).toEqual(['gone', 'stays']);
  await pick(picked);
  await resize(page, { width: 20, height: 10, keepX: RIGHT, keepY: LEFT });
  expect(await selected()).toEqual(picked.slice(0, 6));
  await undo(page);
  expect(await selected()).toEqual(picked);
  await redo(page);
  expect(await selected()).toEqual(picked.slice(0, 6));
});

test('a Shift-click line does not start from a square painted before the size changed', async ({ page }) => {
  await blank(page, 14, 10);
  const click = (x: number, y: number, shift: boolean) => page.evaluate(([x, y, shift]) => {
    const app = (window as any).__app, t = app.tools.brush;
    app.doc.layers[0].ground.slots[1] = 'user:dirt';
    app.setTool('brush');
    Object.assign(t, { mode: 'squares', shape: 'pencil', slot: 1 });
    const e = { grid: { x, y }, screen: { x: 0, y: 0 }, button: 0, shift };
    t.onPointerDown(e); t.onPointerUp(e);
  }, [x, y, shift] as const);
  await click(1.5, 5.5, false);
  await resize(page, { width: 20, height: 10, keepX: RIGHT, keepY: LEFT });
  await click(5.5, 5.5, true);
  // Slot 1 of the base in the middle of a square.
  const painted = await page.evaluate(() => {
    const d = (window as any).__app.doc, w = d.layers[0].ground.weights[0];
    return Array.from({ length: d.width }, (_, x) => x).filter((x) => w[((5 * 16 + 8) * d.width * 16 + x * 16 + 8) * 4 + 1] > 128);
  });
  expect(painted).toEqual([5, 7]);
});

test('a size change during a drag or a stroke ends it where it was: nothing lands in the wrong place', async ({ page }) => {
  await blank(page, 14, 10);
  /** A press at `from`, a move to `to`, 6 squares added on the left, and then the rest of the drag as the pointer goes on. */
  const during = (tool: 'select' | 'light' | 'scatter') => page.evaluate((tool) => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 14, height: 10, baseTexture: 'user:grass' }));
    app.doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.doc.lights.push({ id: 'l', pos: { x: 2.5, y: 6.5 }, radius: 2, color: '#ffffff', intensity: 1 });
    app.refresh();
    app.setTool(tool);
    const y = tool === 'select' ? 2.5 : 6.5;
    const e = (x: number) => ({ grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0, shift: false, alt: false, mod: false });
    const t = app.activeTool, d = app.doc;
    /** Where everything is; for a Scatter area, the first and last column of its cells. */
    const places = () => {
      const cols = d.width * 8, cells = (d.scatter ?? []).map((a: any) => {
        const xs = [...a.mask].flatMap((v: number, i: number) => (v ? [i % cols] : []));
        return [Math.min(...xs) / 8, (Math.max(...xs) + 1) / 8];
      });
      return JSON.stringify({ width: d.width, object: d.objects[0].pos.x, light: d.lights[0].pos.x, cells });
    };
    const out = [places()];
    t.onPointerDown(e(2.5)); t.onPointerMove(e(3.5)); t.onPointerMove(e(5.5));
    app.changeMapSize({ width: 20, height: 10, keepX: 2, keepY: 0 });
    out.push(places());
    t.onPointerMove(e(9.5)); t.onPointerUp(e(9.5));
    out.push(places());
    app.undo();
    out.push(places());
    app.undo();
    out.push(places());
    return { places: out.map((p) => JSON.parse(p)), canUndo: app.history.canUndo() };
  }, tool);
  const start = { width: 14, object: 2.5, light: 2.5, cells: [] };
  for (const [tool, moved] of [['select', { object: 5.5 }], ['light', { light: 5.5 }], ['scatter', { cells: [[1.5, 6.5]] }]] as const) {
    const before = { ...start, ...moved };
    const after = { width: 20, object: before.object + 6, light: before.light + 6, cells: before.cells.map(([a, b]) => [a + 6, b + 6]) };
    expect.soft(await during(tool), tool).toEqual({ places: [start, after, after, before, start], canUndo: false });
  }
});

test('the same size changes nothing', async ({ page }) => {
  await blank(page, 14, 10);
  expect(await resize(page, { width: 14, height: 10, keepX: RIGHT, keepY: RIGHT })).toBe(false);
  expect((await facts(page)).canUndo).toBe(false);
});

test('a resized map saves, opens again and exports a .uvtt in its new size', async ({ page }, info) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__app.doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 5, color: '#ff8800', intensity: 0.7 }));
  await resize(page, { width: 32, height: 21, keepX: RIGHT, keepY: LEFT });
  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  const path = info.outputPath('resized.mapproject');
  await download.saveAs(path);
  await actionsIdle(page);

  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('section.start-screen').getByRole('button', { name: /open/i }).first().click()]);
  await chooser.setFiles(path);
  await page.locator('section.start-screen').waitFor({ state: 'hidden' });
  await actionsIdle(page);
  expect(await facts(page)).toMatchObject({ size: [32, 21], origin: { x: 2, y: 0 } });

  const file = await page.evaluate(async () => {
    const w = window as any;
    const { data } = await w.__export.prepareExport(w.__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    return JSON.parse(new TextDecoder().decode(data));
  });
  expect(file.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 32, y: 21 }, pixels_per_grid: 70 });
  expect(file.lights[0].position).toEqual({ x: 5, y: 3 });
  const image = decodePng(Buffer.from(file.image, 'base64'));
  expect([image.width, image.height]).toEqual([32 * 70, 21 * 70]);
});

test('changing the size while the art still loads breaks nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await page.evaluate(() => {
    const w = window as any, app = w.__app;
    app.setDoc(w.__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build());
    app.changeMapSize({ width: 34, height: 16, keepX: 2, keepY: 0 });
  });
  await settled(page);
  expect(errors).toEqual([]);
});

test('many size changes leave no textures behind on the graphics card', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const w = window as any, app = w.__app, gl = app.renderer.pixi.gl;
    const live = new Set();
    w.__live = live;
    const make = gl.createTexture.bind(gl), drop = gl.deleteTexture.bind(gl);
    gl.createTexture = () => { const t = make(); live.add(t); return t; };
    gl.deleteTexture = (t: unknown) => { live.delete(t); drop(t); };
    app.setDoc(w.__templates.TEMPLATES.find((t: any) => t.id === 'crossing-inn').build());
  });
  await settled(page);
  const counts: number[] = [];
  for (let i = 0; i < 8; i++) {
    await resize(page, { width: i % 2 ? 24 : 30, height: 16, keepX: RIGHT, keepY: LEFT });
    await settled(page);
    await undo(page);
    await settled(page);
    counts.push(await page.evaluate(() => (window as any).__live.size));
  }
  console.log(`textures after each size change and its Undo: ${counts.join(', ')}`);
  expect(counts[7]).toBeLessThanOrEqual(counts[2]);
});
