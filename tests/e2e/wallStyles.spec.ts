import { expect, test, type Page } from '@playwright/test';
import { addSolidGrounds, decodePng, openApp, pixelsAtGrid, resetView, SOLID_GROUNDS, type RGB } from './helpers';

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const GRASS = hex(SOLID_GROUNDS.grass);
const near = (a: RGB, b: RGB, tol = 10) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
const lum = (c: RGB) => c.r + c.g + c.b;

/** A 10x8 map on solid grass with these walls, shown at 70 px per square from the origin. */
async function mapWith(page: Page, walls: object[]) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate((walls) => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ name: 'Walls', width: 10, height: 8, baseTexture: 'user:grass' });
    doc.walls.push(...walls);
    app.setDoc(doc);
  }, walls);
  await resetView(page);
}

const along = (y: number) => [1.5, 2.1, 2.7, 3.3, 3.9, 4.5, 5.1, 5.7, 6.3].map((x) => [x, y] as [number, number]);

test('plain walls look as before; masonry and wood show their textures', async ({ page }) => {
  await mapWith(page, [
    { id: 'p', points: [{ x: 1, y: 1 }, { x: 8, y: 1 }], kinds: ['wall'] },
    { id: 'm', points: [{ x: 1, y: 3 }, { x: 8, y: 3 }], kinds: ['wall'], style: 'masonry', thickness: 'standard' },
    { id: 'w', points: [{ x: 1, y: 5 }, { x: 8, y: 5 }], kinds: ['wall'], style: 'wood', thickness: 'standard' },
  ]);
  // Wood planks run along the wall, so its samples also step across it.
  const woodPts = along(5).flatMap(([x, y]) => [[x, y - 0.09], [x, y], [x, y + 0.09]] as [number, number][]);
  const px = await pixelsAtGrid(page, [...along(1), ...along(3), ...woodPts]);
  const plain = px.slice(0, 9), masonry = px.slice(9, 18), wood = px.slice(18);
  for (const c of plain) expect(near(c, { r: 0x2f, g: 0x2b, b: 0x27 }), JSON.stringify(c)).toBe(true);
  for (const c of [...masonry, ...wood]) expect(near(c, GRASS, 20)).toBe(false);
  // A texture, not a flat fill: colours vary along the wall.
  const spread = (cs: RGB[]) => Math.max(...cs.map(lum)) - Math.min(...cs.map(lum));
  expect(spread(masonry)).toBeGreaterThan(20);
  expect(spread(wood)).toBeGreaterThan(20);
  // Masonry is grey stone, wood is brown.
  expect(masonry.filter((c) => Math.abs(c.r - c.b) < 30).length).toBeGreaterThan(6);
  expect(wood.filter((c) => c.r > c.b + 25).length).toBeGreaterThan(18);
});

test('thickness sets how wide a wall is drawn', async ({ page }) => {
  await mapWith(page, [
    { id: 'thin', points: [{ x: 1, y: 2 }, { x: 8, y: 2 }], kinds: ['wall'], style: 'masonry', thickness: 'thin' },
    { id: 'thick', points: [{ x: 1, y: 5 }, { x: 8, y: 5 }], kinds: ['wall'], style: 'masonry', thickness: 'thick' },
  ]);
  // 0.22 squares above the centre line (the shadow falls below).
  const [thin, thick] = await pixelsAtGrid(page, [[4.5, 1.78], [4.5, 4.78]]);
  expect(near(thin, GRASS), `thin ${JSON.stringify(thin)}`).toBe(true);
  expect(near(thick, GRASS), `thick ${JSON.stringify(thick)}`).toBe(false);
});

test('doors and windows in a styled wall keep their colours', async ({ page }) => {
  await mapWith(page, [
    { id: 'm', points: [{ x: 1, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 }, { x: 8, y: 3 }], kinds: ['wall', 'door', 'wall', 'window', 'wall'], style: 'masonry', thickness: 'thick' },
  ]);
  const [door, glass] = await pixelsAtGrid(page, [[3.3, 3], [5.25, 3]]);
  expect(door.r, `door ${JSON.stringify(door)}`).toBeGreaterThan(door.b + 30);
  expect(glass.b, `glass ${JSON.stringify(glass)}`).toBeGreaterThan(glass.r + 20);
});

test('the exported image shows the textured walls', async ({ page }) => {
  await mapWith(page, [{ id: 'm', points: [{ x: 1, y: 3 }, { x: 8, y: 3 }], kinds: ['wall'], style: 'masonry', thickness: 'standard' }]);
  const b64: string = await page.evaluate(async () => {
    const app = (window as any).__app;
    // A fresh app session: the export must wait for the wall textures itself.
    const r = await (window as any).__export.prepareExport(app, { kind: 'image', ppg: 70, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const img = decodePng(Buffer.from(b64, 'base64'));
  const at = (x: number, y: number): RGB => { const i = (Math.round(y * 70) * img.width + Math.round(x * 70)) * 4; return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] }; };
  const cs = along(3).map(([x, y]) => at(x, y));
  for (const c of cs) expect(near(c, GRASS, 20)).toBe(false);
  expect(Math.max(...cs.map(lum)) - Math.min(...cs.map(lum))).toBeGreaterThan(20);
});

test('the Wall tool draws in the chosen style and thickness', async ({ page }) => {
  await mapWith(page, []);
  await page.click('[data-tool="wall"]');
  await expect(page.locator('[data-wall-style="masonry"]')).toHaveClass(/active/);
  await expect(page.locator('[data-wall-thickness="standard"]')).toHaveClass(/active/);
  await page.click('[data-wall-style="wood"]');
  await page.click('[data-wall-thickness="thick"]');
  await expect(page.locator('[data-wall-style="wood"]')).toHaveClass(/active/);
  const at = (x: number, y: number) => page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [x, y]);
  for (const [x, y] of [[2, 2], [6, 2]]) { const p = await at(x, y); await page.mouse.click(p.x, p.y); }
  await page.keyboard.press('Enter');
  const w = await page.evaluate(() => (window as any).__app.doc.walls[0]);
  expect([w.style, w.thickness]).toEqual(['wood', 'thick']);
});

test('the Rooms tool offers the same choices', async ({ page }) => {
  await mapWith(page, []);
  await page.click('[data-tool="room"]');
  await page.click('[data-wall-style="rough"]');
  await page.click('[data-wall-thickness="thin"]');
  const look = await page.evaluate(() => (window as any).__app.tools.room.look);
  expect(look).toEqual({ style: 'rough', thickness: 'thin' });
});

test('selected walls can be restyled together in one undo step', async ({ page }) => {
  await mapWith(page, [
    { id: 'a', points: [{ x: 1, y: 2 }, { x: 4, y: 2 }], kinds: ['wall'] },
    { id: 'b', points: [{ x: 1, y: 4 }, { x: 4, y: 4 }], kinds: ['wall'], style: 'wood', thickness: 'thin' },
  ]);
  await page.evaluate(() => (window as any).__app.select(['a', 'b']));
  // They differ in both, so no button is lit.
  await expect(page.locator('[data-wall-style], [data-wall-thickness]')).toHaveCount(8);
  await expect(page.locator('[data-wall-style].active, [data-wall-thickness].active')).toHaveCount(0);
  await page.click('[data-wall-style="rough"]');
  await page.click('[data-wall-thickness="thick"]');
  const looks = () => page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => [w.style ?? null, w.thickness ?? null]));
  expect(await looks()).toEqual([['rough', 'thick'], ['rough', 'thick']]);
  await expect(page.locator('[data-wall-style="rough"]')).toHaveClass(/active/);
  await page.keyboard.press('Control+z');
  expect(await looks()).toEqual([['rough', null], ['rough', 'thin']]);
  await page.keyboard.press('Control+z');
  expect(await looks()).toEqual([[null, null], ['wood', 'thin']]);
});

test('the Walls, Rooms and selection panels offer Battlements after Wood', async ({ page }) => {
  await mapWith(page, [{ id: 'a', points: [{ x: 1, y: 2 }, { x: 4, y: 2 }], kinds: ['wall'] }]);
  const styles = () => page.locator('[data-wall-style]').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.wallStyle}:${e.textContent}`));
  const expected = ['masonry:Masonry', 'rough:Rough stone', 'wood:Wood', 'battlement:Battlements', 'plain:Plain'];
  await page.click('[data-tool="wall"]');
  expect(await styles()).toEqual(expected);
  await page.click('[data-tool="room"]');
  expect(await styles()).toEqual(expected);
  await page.click('[data-tool="select"]');
  await page.evaluate(() => (window as any).__app.select(['a']));
  expect(await styles()).toEqual(expected);
  await page.click('[data-wall-style="battlement"]');
  expect(await page.evaluate(() => (window as any).__app.doc.walls[0].style)).toBe('battlement');
});

test('a battlement wall draws merlons', async ({ page }) => {
  await mapWith(page, [{ id: 'b', points: [{ x: 1, y: 3 }, { x: 8, y: 3 }], kinds: ['wall'], style: 'battlement', thickness: 'thick' }]);
  // Thick: 0.55 wide; merlons 0.1925 square, centred 0.179 from the centre line, at x = 1.25, 1.75, …
  const MERLON = hex('#8c867c');
  const merlons = await pixelsAtGrid(page, [2.25, 3.25, 4.25, 5.25].flatMap((x) => [[x, 2.821], [x, 3.179]] as [number, number][]));
  const between = await pixelsAtGrid(page, [2.5, 3.5, 4.5, 5.5].flatMap((x) => [[x, 2.821], [x, 3.179]] as [number, number][]));
  for (const c of merlons) expect(near(c, MERLON, 8), JSON.stringify(c)).toBe(true);
  expect(between.filter((c) => !near(c, MERLON, 8)).length).toBeGreaterThan(4);
});

test('corners where walls meet are filled: separate walls (as rooms store them) and a closed loop', async ({ page }) => {
  const m = { style: 'masonry', thickness: 'thick' };
  await mapWith(page, [
    { id: 'top', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['wall'], room: true, ...m },
    { id: 'left', points: [{ x: 1, y: 1 }, { x: 1, y: 4 }], kinds: ['wall'], room: true, ...m },
    { id: 'loop', points: [{ x: 6, y: 1 }, { x: 8, y: 1 }, { x: 8, y: 3 }, { x: 6, y: 3 }, { x: 6, y: 1 }], kinds: ['wall', 'wall', 'wall', 'wall'], ...m },
  ]);
  // Just outside each corner point, up and to the left: inside a thick wall's width, away from its shadow.
  const [room, loop] = await pixelsAtGrid(page, [[0.85, 0.85], [5.85, 0.85]]);
  expect(near(room, GRASS, 20), `room corner ${JSON.stringify(room)}`).toBe(false);
  expect(near(loop, GRASS, 20), `loop corner ${JSON.stringify(loop)}`).toBe(false);
});

test('an opening is a real gap: no stone, glass or shadow, in every style', async ({ page }) => {
  const styles = ['plain', 'masonry', 'wood', 'battlement'];
  await mapWith(page, styles.map((style, i) => ({
    id: style, points: [1, 3, 5, 8].map((x) => ({ x, y: 1.5 + 2 * i })), kinds: ['wall', 'opening', 'wall'], style, thickness: 'thick',
  })));
  for (const [i, style] of styles.entries()) {
    // Off the grid lines, which draw over the ground.
    const y = 1.5 + 2 * i;
    const [gap, shade, wall] = await pixelsAtGrid(page, [[4.4, y], [4.4, y + 0.3], [2.4, y]]);
    expect(near(gap, GRASS, 2), `${style} gap ${JSON.stringify(gap)}`).toBe(true);
    expect(near(shade, GRASS, 2), `${style} shadow ${JSON.stringify(shade)}`).toBe(true);
    expect(near(wall, GRASS, 20), `${style} wall ${JSON.stringify(wall)}`).toBe(false);
  }
});
