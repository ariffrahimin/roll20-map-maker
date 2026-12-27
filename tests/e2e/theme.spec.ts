import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGround, decodePng, frames, menuAction, openApp, pixelsAtGrid, type RGB } from './helpers';

/** Whether a bundled font face of `family` has really loaded (fonts.check alone is true for undeclared fonts). */
const loaded = (page: Page, font: string, family: string) => page.evaluate(async ([font, family]) => {
  await document.fonts.load(font);
  return [...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.status === 'loaded');
}, [font, family]);

test('light theme uses the bundled journal fonts and colours', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Source Sans 3');
  expect(await loaded(page, 'italic 600 20px "EB Garamond"', 'EB Garamond')).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panel').trim())).toBe('#f6efdf');
});

test('dark theme follows the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('IBM Plex Sans');
});

test('fonts load with the internet blocked', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await loaded(page, '600 12px "IBM Plex Sans Condensed"', 'IBM Plex Sans Condensed')).toBe(true);
});

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const dist = (a: RGB, b: RGB) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/** The colours along a 40-pixel line through grid point (x, y), across what is there (`down`: from top to bottom). */
async function across(page: Page, x: number, y: number, down = false): Promise<RGB[]> {
  await frames(page);
  const at = await page.evaluate(([x, y]) => {
    const { viewport, canvas } = (window as any).__app.renderer, s = viewport.gridToScreen({ x, y }), r = canvas.getBoundingClientRect();
    return { x: Math.round(r.left + s.x), y: Math.round(r.top + s.y) };
  }, [x, y]);
  const png = decodePng(await page.screenshot({ clip: down ? { x: at.x, y: at.y - 20, width: 1, height: 40 } : { x: at.x - 20, y: at.y, width: 40, height: 1 } }));
  return Array.from({ length: 40 }, (_, i) => ({ r: png.data[i * 4], g: png.data[i * 4 + 1], b: png.data[i * 4 + 2] }));
}

/** A mark lies across the strip: about 2 pixels of its line inside about 5 with its edge. Where it falls between pixels it is blended a little. */
function expectMark(strip: RGB[], ground: RGB, line: string, edge: string, what: string): void {
  const show = `${what}: ${strip.map((c) => `${c.r},${c.g},${c.b}`).join(' ')}`;
  const marked = strip.filter((c) => dist(c, ground) > 24).length, lines = strip.filter((c) => dist(c, hex(line)) <= 60).length;
  expect(marked, show).toBeGreaterThanOrEqual(5);
  expect(marked, show).toBeLessThanOrEqual(7);
  expect(lines, show).toBeGreaterThanOrEqual(1);
  expect(lines, show).toBeLessThanOrEqual(3);
  expect(Math.min(...strip.map((c) => dist(c, hex(edge)))), show).toBeLessThanOrEqual(12);
}

const MARKS = { light: ['#9c2e1b', '#ffffff'], dark: ['#f39a62', '#000000'] } as const;
/** A grey that none of the marks' colours is near. */
const GREY = { r: 0x80, g: 0x80, b: 0x80 };

test('what is picked has a line and an edge in the theme\'s colours, as wide at every zoom', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await addSolidGround(page, 'user:grey', '#808080');
  await addSolidAsset(page, 'user:block', '#808080');
  await page.evaluate(async () => {
    const app = (window as any).__app, { doc } = app;
    app.setGridVisible(false);
    doc.layers[0].ground.slots[0] = 'user:grey';
    doc.objects.push({ id: 'o', asset: 'user:block', pos: { x: 5, y: 5 }, rotation: 0, scale: 4, flipX: false, z: 1 });
    doc.walls.push({ id: 'w', points: [{ x: 9, y: 2 }, { x: 9, y: 8 }], kinds: ['wall'] });
    doc.walls.push({ id: 'd', points: [2, 4, 6, 8].map((y) => ({ x: 20, y })), kinds: ['wall', 'door', 'wall'] });
    doc.paths = [{ id: 'p', points: [{ x: 12, y: 2 }, { x: 12, y: 8 }], style: 'dirt-road', texture: 'user:grey', width: 3, edges: 0, bank: false }];
    doc.lights.push({ id: 'l', pos: { x: 16, y: 5 }, radius: 1, color: '#000000', intensity: 0 });
    const mask = new Uint8Array(doc.width * 8 * doc.height * 8);
    for (let y = 80; y < 112; y++) mask.fill(1, y * doc.width * 8 + 16, y * doc.width * 8 + 64);
    doc.scatter = [{ id: 'a', preset: 'forest', picks: [], density: 0, sizeMin: 1, sizeMax: 1, seed: 1, mask }];
    const roof = 13 * doc.width + 14;
    const { next } = (window as any).__roomCommands.planRoomChange(doc, [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => ({ x: 14 + x, y: 13 + y }))), 'add', 'slate');
    doc.rooms = next;
    app.refresh();
    app.select(['o', 'w', 'opening:d@20,5', 'p', 'l', 'a', `roof:${roof}`]);
    // The marks alone: what they are on has its own colours.
    app.renderer.walls.visible = app.renderer.stack.roofs.visible = false;
    await app.renderer.settled();
  });
  const lookAt = (zoom: number, x: number, y: number) => page.evaluate(([zoom, x, y]) => {
    const { viewport, screenSize } = (window as any).__app.renderer;
    viewport.zoom = zoom;
    viewport.offset = { x: Math.round(screenSize.width / 2 - x * viewport.pxPerSquare), y: Math.round(screenSize.height / 2 - y * viewport.pxPerSquare) };
  }, [zoom, x, y]);
  // On the left edge of the object and the area, on the wall, the door and the road, on the eaves of the roof, and on the light's circle.
  const places: [string, number, number, boolean?][] = [['object', 3, 5.4], ['wall', 9, 5], ['door', 20, 5], ['path', 12, 5], ['area', 2, 12.2], ['roof', 13.75, 14.3], ['light', 16, 4.7, true]];
  for (const mode of ['light', 'dark'] as const) {
    const [line, edge] = MARKS[mode];
    if (mode === 'dark') await menuAction(page, 'theme-dark');
    // The light's circle is only a few pixels wide at 30 %.
    for (const zoom of [0.3, 0.77, 2]) {
      for (const [what, x, y, down] of zoom < 0.5 ? places.slice(0, -1) : places) {
        await lookAt(zoom, x, y);
        const strip = await across(page, x, y, down);
        // The light itself, inside the circle, stays out of it.
        expectMark(what === 'light' ? strip.slice(8, 26) : strip, GREY, line, edge, `${what}, ${mode}, zoom ${zoom}`);
      }
    }
  }
  // The wall that a picked door is in stays plain.
  await lookAt(2, 20, 7);
  const beside = await across(page, 20, 7);
  expect(Math.max(...beside.map((c) => dist(c, GREY))), JSON.stringify(beside)).toBeLessThanOrEqual(6);
  // Walls lie on the grid's lines, which don't darken the mark.
  await page.evaluate(() => {
    const app = (window as any).__app, { viewport } = app.renderer;
    app.setGridVisible(true);
    viewport.offset = { x: 200 - 9 * viewport.pxPerSquare, y: 200 - 5 * viewport.pxPerSquare };
  });
  const onGrid = await across(page, 9, 5.5);
  expect(Math.min(...onGrid.map((c) => dist(c, hex(MARKS.dark[0])))), JSON.stringify(onGrid)).toBeLessThanOrEqual(6);
  expect(onGrid.filter((c) => dist(c, hex(MARKS.dark[0])) <= 60).length).toBe(2);
});

test('the box being dragged is marked the same way, also when the wheel zooms under it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await addSolidGround(page, 'user:grey', '#808080');
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.setGridVisible(false);
    app.doc.layers[0].ground.slots[0] = 'user:grey';
    app.refresh();
    await app.renderer.settled();
    app.renderer.setPreviewRect({ x: 3, y: 3, w: 6, h: 6 }, 'select');
  });
  // From inside the box outwards the ground is a little tinted, so only the outside counts as ground.
  for (const zoom of [0.4, 1.5]) {
    await page.evaluate((zoom) => {
      const { viewport } = (window as any).__app.renderer;
      viewport.zoom = zoom;
      viewport.offset = { x: Math.round(200 - 3 * viewport.pxPerSquare), y: Math.round(200 - 5 * viewport.pxPerSquare) };
    }, zoom);
    const strip = await across(page, 3, 5), black = strip.filter((c) => dist(c, hex('#000000')) <= 40).length, line = strip.filter((c) => dist(c, hex('#f39a62')) <= 60).length;
    const show = `zoom ${zoom}: ${strip.map((c) => `${c.r},${c.g},${c.b}`).join(' ')}`;
    expect(black, show).toBeGreaterThanOrEqual(2);
    expect(black, show).toBeLessThanOrEqual(4);
    expect(line, show).toBeGreaterThanOrEqual(1);
    expect(line, show).toBeLessThanOrEqual(3);
  }
});

test('the outline of a cave being dug keeps its width when the zoom changes, and takes a new theme\'s colour', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await addSolidGround(page, 'user:grey', '#808080');
  await page.evaluate(async () => {
    const app = (window as any).__app, w = app.doc.width * 8, cells = new Uint8Array(w * app.doc.height * 8);
    app.setGridVisible(false);
    app.doc.layers[0].ground.slots[0] = 'user:grey';
    app.refresh();
    await app.renderer.settled();
    for (let y = 24; y < 72; y++) cells.fill(1, y * w + 24, y * w + 72);
    app.renderer.setPreviewCells(cells);
  });
  const strips: string[] = [];
  for (const zoom of [0.4, 1, 2]) {
    await page.evaluate((zoom) => {
      const { viewport } = (window as any).__app.renderer;
      viewport.zoom = zoom;
      viewport.offset = { x: Math.round(200 - 3 * viewport.pxPerSquare), y: Math.round(200 - 5 * viewport.pxPerSquare) };
    }, zoom);
    const strip = await across(page, 3, 5);
    expect(strip.filter((c) => dist(c, GREY) > 24).length, `zoom ${zoom}: ${JSON.stringify(strip)}`).toBe(2);
    strips.push(JSON.stringify(strip));
  }
  await menuAction(page, 'theme-dark');
  const dark = await across(page, 3, 5);
  expect(dark.filter((c) => dist(c, GREY) > 24).length, JSON.stringify(dark)).toBe(2);
  expect(JSON.stringify(dark)).not.toBe(strips[2]);
});

test('backdrop follows the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  const [light] = await pixelsAtGrid(page, [[-0.4, -0.4]]);
  expect(dist(light, hex('#d8ccb0'))).toBeLessThanOrEqual(6);
  await menuAction(page, 'theme-dark');
  const [dark] = await pixelsAtGrid(page, [[-0.4, -0.4]]);
  expect(dist(dark, hex('#0b0d10'))).toBeLessThanOrEqual(6);
});

test('nothing a GM reads is half see-through, and a menu choice reached by keys has a ring', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { const w = window as any; w.__app.history.apply(w.__layerCommands.setLayerHidden('walls', true)); });
  const row = page.locator('li.layer-row[data-layer="walls"]');
  for (const part of ['.layer-name', '[data-action="toggle-locked"]']) expect(await row.locator(part).evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  const colour = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
  expect(await colour('li.layer-row[data-layer="walls"] .layer-name')).not.toBe(await colour('li.layer-row[data-layer="roofs"] .layer-name'));
  await page.locator('.menu-button', { hasText: 'Edit' }).click();
  const off = page.locator('.menu button:disabled').first();
  expect(await off.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  await page.keyboard.press('ArrowDown');
  const ring = await page.locator('.menu button:focus').evaluate((e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth]; });
  expect(ring).toEqual(['solid', '2px']);
});

test('tick boxes stand right before their words', async ({ page }) => {
  await openApp(page);
  const gap = (key: string) => page.locator(`aside.properties [data-${key}]`).evaluate((box) => {
    const words = document.createRange();
    words.selectNodeContents(box.nextElementSibling!);
    const b = box.getBoundingClientRect(), w = words.getBoundingClientRect();
    return [w.left - b.right, Math.abs((b.top + b.bottom - w.top - w.bottom) / 2)];
  });
  await page.click('[data-tool="brush"]');
  const borders = await gap('borders');
  await page.click('[data-tool="path"]');
  await expect(page.locator('aside.properties label', { hasText: 'Darker banks' })).toBeVisible();
  for (const [left, off] of [borders, await gap('path-bank')]) {
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThanOrEqual(12);
    expect(off).toBeLessThan(4);
  }
});
