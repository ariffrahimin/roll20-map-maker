import { expect, test, type Page } from '@playwright/test';
import { addSolidGrounds, decodePng, openApp, pixelsAtGrid, resetView, SOLID_GROUNDS, type RGB } from './helpers';

// Wide enough to show the whole test map at 70 px per square: the canvas is what the side panels leave.
test.use({ viewport: { width: 1780, height: 900 } });

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const GRASS = hex(SOLID_GROUNDS.grass), DIRT = hex(SOLID_GROUNDS.dirt);
const near = (a: RGB, b: RGB, tol = 10) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
const sum = (c: RGB) => c.r + c.g + c.b;

/** A 16x11 map on solid grass, shown at 70 px per square, with a round cave 6 squares wide around (5, 5.5) and a dirt-floored room at squares 11..13, 3..6. */
async function caveMap(page: Page, opts: { fill?: boolean; cave?: boolean } = {}) {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(({ fill, cave }) => {
    const w = window as any, app = w.__app;
    const doc = w.__mapDoc.createMap({ name: 'Cave', width: 16, height: 11, baseTexture: 'user:grass' });
    app.setDoc(doc);
    app.tools.room.floor = 'user:dirt';
    app.setTool('room');
    app.tools.room.onPointerDown({ grid: { x: 11.5, y: 3.5 }, screen: { x: 0, y: 0 }, button: 0 });
    app.tools.room.onPointerMove({ grid: { x: 13.5, y: 6.5 }, screen: { x: 0, y: 0 }, button: 0 });
    app.tools.room.onPointerUp({ grid: { x: 13.5, y: 6.5 }, screen: { x: 0, y: 0 }, button: 0 });
    app.setTool('select');
    if (cave) {
      const mask = new Uint8Array(16 * 11 * 64);
      for (let y = 0; y < 88; y++) for (let x = 0; x < 128; x++) if (Math.hypot((x + 0.5) / 8 - 5, (y + 0.5) / 8 - 5.5) <= 3) mask[y * 128 + x] = 1;
      doc.cave = { mask, ...(fill ? { fill: true } : {}) };
    }
    app.refresh();
  }, { fill: !!opts.fill, cave: opts.cave !== false });
  await resetView(page);
}
/** Where a ray from the cave's middle at `deg` (0 = right, 90 = down) crosses the edge, plus `out` squares further. */
const onRay = (page: Page, deg: number, out: number): Promise<[number, number]> => page.evaluate(([deg, out]) => {
  const w = window as any, s = w.__caves.caveShape(w.__app.doc);
  const dx = Math.cos((deg * Math.PI) / 180), dy = Math.sin((deg * Math.PI) / 180);
  let t = 1;
  while (w.__caves.distanceAt(s, { x: 5 + dx * t, y: 5.5 + dy * t }) > 0) t += 0.01;
  return [5 + dx * (t + out), 5.5 + dy * (t + out)] as [number, number];
}, [deg, out]);
const angles = [20, 65, 110, 155, 200, 245, 290, 335];
const rays = (page: Page, out: number) => Promise.all(angles.map((a) => onRay(page, a, out)));

test('a cave has a stone lip, and beyond it the ground is untouched', async ({ page }) => {
  await caveMap(page);
  const lip = await rays(page, 0.25), beyond = await rays(page, 1.4);
  const px = await pixelsAtGrid(page, [...lip, ...beyond]);
  for (const [i, c] of px.slice(0, 8).entries()) expect(near(c, GRASS, 25), `lip at ${angles[i]}: ${JSON.stringify(c)}`).toBe(false);
  // Grid lines draw over the ground; none of these points may count one.
  const clear = beyond.map(([x, y], i) => ({ x, y, c: px[8 + i] })).filter(({ x, y }) => Math.abs(x - Math.round(x)) > 0.04 && Math.abs(y - Math.round(y)) > 0.04);
  expect(clear.length).toBeGreaterThan(4);
  for (const { x, y, c } of clear) expect(near(c, GRASS, 3), `${x},${y}: ${JSON.stringify(c)}`).toBe(true);
});

test('the lip is lit from the top left and throws a shadow onto the floor', async ({ page }) => {
  await caveMap(page);
  // Averaged along the lip: the stones themselves vary.
  const arc = async (from: number, out: number) => Promise.all([0, 6, 12, 18, 24, 30].map((d) => onRay(page, from + d, out)));
  const facingLight = await arc(30, 0.25), facingAway = await arc(210, 0.25), underTop = await arc(255, -0.15), underTopFar = await arc(255, -1.5);
  const px = await pixelsAtGrid(page, [...facingLight, ...facingAway, ...underTop, ...underTopFar]);
  const mean = (i: number) => px.slice(i * 6, i * 6 + 6).reduce((s, c) => s + sum(c), 0) / 6;
  // The stone on the lower right faces the light; the stone on the upper left faces away from it.
  expect(mean(0)).toBeGreaterThan(mean(1) * 1.15);
  expect(mean(2)).toBeLessThan(mean(3) * 0.8);
});

test('Fill the map covers everything outside caves and rooms with dark rock', async ({ page }) => {
  await caveMap(page, { fill: true });
  const rock = await pixelsAtGrid(page, [[9.5, 1.5], [15.4, 9.6], [1.4, 9.5], [9.6, 5.5]]);
  for (const c of rock) expect(Math.max(c.r, c.g, c.b), JSON.stringify(c)).toBeLessThan(70);
  const [floor, room] = await pixelsAtGrid(page, [[5.5, 5.4], [12.5, 5.5]]);
  expect(near(floor, GRASS, 6), JSON.stringify(floor)).toBe(true);
  expect(near(room, DIRT, 6), JSON.stringify(room)).toBe(true);
});

test('the cave hides with the Walls layer, on screen and in an export; the export matches the screen', async ({ page }) => {
  await caveMap(page);
  const at = await rays(page, 0.25);
  const exported = async (ppg: number): Promise<RGB[]> => {
    const b64: string = await page.evaluate(async (ppg) => {
      const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg, format: 'png' });
      let s = '';
      for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
      return btoa(s);
    }, ppg);
    const img = decodePng(Buffer.from(b64, 'base64'));
    return at.map(([x, y]) => { const i = (Math.floor(y * ppg) * img.width + Math.floor(x * ppg)) * 4; return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] }; });
  };
  for (const c of [...await exported(70), ...await exported(140)]) expect(near(c, GRASS, 25), JSON.stringify(c)).toBe(false);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers.find((l: any) => l.kind === 'walls').hidden = true; app.refresh(); });
  const off = (p: [number, number]) => p.every((v) => Math.abs(v - Math.round(v)) > 0.04);
  const screen = await pixelsAtGrid(page, at);
  for (const [i, c] of screen.entries()) if (off(at[i])) expect(near(c, GRASS, 3), JSON.stringify(c)).toBe(true);
  for (const c of await exported(70)) expect(near(c, GRASS, 3), JSON.stringify(c)).toBe(true);
});

test('taking the cave away leaves the picture exactly as it was', async ({ page }) => {
  await caveMap(page, { cave: false });
  const shot = () => page.locator('canvas').first().screenshot();
  const before = await shot();
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.history.apply((window as any).__caves.setCave({ mask: new Uint8Array(16 * 11 * 64).fill(1, 3000, 9000), fill: true }));
    app.refresh();
  });
  await resetView(page);
  expect((await shot()).equals(before)).toBe(false);
  await page.evaluate(() => { const app = (window as any).__app; app.history.undo(); app.refresh(); });
  await resetView(page);
  expect((await shot()).equals(before)).toBe(true);
});

/** Presses, moves and releases the real mouse along grid points. */
async function dragAlong(page: Page, pts: [number, number][]) {
  const at: { x: number; y: number }[] = await page.evaluate((pts) => {
    const app = (window as any).__app, r = app.renderer.canvas.getBoundingClientRect();
    return pts.map(([x, y]) => { const s = app.renderer.viewport.gridToScreen({ x, y }); return { x: r.left + s.x, y: r.top + s.y }; });
  }, pts);
  await page.mouse.move(at[0].x, at[0].y);
  await page.mouse.down();
  for (const p of at.slice(1)) await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.up();
}

test('digging with the Rooms tool, joining the cave to a room and exporting it', async ({ page }) => {
  await caveMap(page, { cave: false });
  await page.keyboard.press('o');
  await page.locator('[data-room-shape="cave"]').click();
  await expect(page.locator('[data-room-roof]')).toHaveCount(0);
  await expect(page.locator('[data-wall-style]')).toHaveCount(0);
  await dragAlong(page, [[2.5, 8], [4, 4.5], [10.8, 4.5]]);
  expect(await page.evaluate(() => (window as any).__app.doc.cave?.mask.some((v: number) => v))).toBe(true);
  // The lip shows: dark stone where there was grass, just above the passage.
  const lip = await page.evaluate(() => {
    const w = window as any, s = w.__caves.caveShape(w.__app.doc);
    let y = 4.5;
    while (w.__caves.distanceAt(s, { x: 7.4, y }) > -0.25) y -= 0.01;
    return [7.4, y] as [number, number];
  });
  await page.mouse.move(700, 880);
  expect(near((await pixelsAtGrid(page, [lip]))[0], GRASS, 25)).toBe(false);

  const width = page.locator('[data-cave-width]');
  await expect(width).toHaveValue('3');
  await page.keyboard.press(']');
  await expect(width).toHaveValue('3.5');
  await expect(page.locator('.properties')).toContainText('3.5 squares');

  const filled = () => page.evaluate(() => !!(window as any).__app.doc.cave?.fill);
  await page.locator('[data-cave-rock="fill"]').click();
  expect(await filled()).toBe(true);
  await expect(page.locator('[data-cave-rock="fill"]')).toHaveClass(/active/);
  await expect(page.locator('.properties')).toContainText('Rock covers everything outside caves and rooms.');
  await page.keyboard.press('Control+z');
  expect(await filled()).toBe(false);
  await expect(page.locator('[data-cave-rock="edge"]')).toHaveClass(/active/);

  // An opening where the passage meets the room's left wall.
  await page.keyboard.press('w');
  await page.locator('[data-kind="opening"]').click();
  await dragAlong(page, [[11, 4.5]]);
  const los: { x: number; y: number }[][] = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    return JSON.parse(new TextDecoder().decode(r.data)).line_of_sight;
  });
  const cross = (o: any, a: any, b: any) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const sees = (a: { x: number; y: number }, b: { x: number; y: number }) => !los.some((l) => l.slice(1).some((q, i) =>
    cross(a, b, l[i]) * cross(a, b, q) <= 0 && cross(l[i], q, a) * cross(l[i], q, b) <= 0));
  expect(sees({ x: 12.5, y: 4.55 }, { x: 8, y: 4.45 })).toBe(true);
  expect(sees({ x: 8, y: 4.5 }, { x: 8.1, y: 1.5 })).toBe(false);
  expect(sees({ x: 12.5, y: 5.6 }, { x: 8, y: 5.55 })).toBe(false);
});
