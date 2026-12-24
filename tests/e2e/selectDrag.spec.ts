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

/** The average colour of the middle of each square, from one screenshot. */
async function colours(page: Page, squares: [number, number][]): Promise<number[][]> {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const spots = await page.evaluate((squares) => squares.map(([x, y]) => {
    const app = (window as any).__app, r = app.renderer.canvas.getBoundingClientRect(), at = (dx: number, dy: number) => app.renderer.viewport.gridToScreen({ x: x + dx, y: y + dy });
    const a = at(0.2, 0.2), b = at(0.8, 0.8);
    return [r.left + a.x, r.top + a.y, r.left + b.x, r.top + b.y].map(Math.round);
  }), squares);
  const png = decodePng(await page.screenshot());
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
  expect(apart(floors[0], was[0])).toBeLessThan(15);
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
