import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidGrounds, decodePng, openApp, pixelAtGrid, resetView } from './helpers';

type RGB = { r: number; g: number; b: number };
const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const near = (p: RGB, q: RGB, tol = 12) => Math.abs(p.r - q.r) <= tol && Math.abs(p.g - q.g) <= tol && Math.abs(p.b - q.b) <= tol;
const GRASS = hex(SOLID_GROUNDS.grass);

/** A 12x10 map of solid grass. */
async function grassMap(page: Page): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ width: 12, height: 10 });
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.borders = false;
    app.setDoc(doc);
  });
  await resetView(page);
}

/** Makes rooms over the box (x0,y0)-(x1,y1) inclusive with `roof`, as one undo step. */
async function room(page: Page, x0: number, y0: number, x1: number, y1: number, roof: string | null): Promise<void> {
  await page.evaluate(([x0, y0, x1, y1, roof]) => {
    const app = (window as any).__app;
    const rc = (window as any).__roomCommands;
    const squares = [];
    for (let y = y0 as number; y <= (y1 as number); y++) for (let x = x0 as number; x <= (x1 as number); x++) squares.push({ x, y });
    const { next } = rc.planRoomChange(app.doc, squares, 'add', roof);
    app.history.apply(rc.setRooms(next, app.doc.walls));
    app.refresh();
  }, [x0, y0, x1, y1, roof]);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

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
}
async function click(page: Page, gx: number, gy: number, shift = false) {
  const p = await at(page, gx, gy);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
}
type Group = { id: string; material: string; squares: number[] };
const groups = (page: Page): Promise<Group[]> => page.evaluate(() => {
  const app = (window as any).__app;
  return (window as any).__roofs.roofGroups(app.doc);
});
const roomCount = (page: Page) => page.evaluate(() => Array.from((window as any).__app.doc.rooms?.ids ?? []).filter((v) => v !== 0).length);

async function hideRoofs(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.find((l: { kind: string }) => l.kind === 'roofs').hidden = true;
    app.refresh();
  });
}

async function exportImage(page: Page): Promise<ReturnType<typeof decodePng>> {
  const b64: string = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return decodePng(Buffer.from(b64, 'base64'));
}
const pngAt = (img: ReturnType<typeof decodePng>, gx: number, gy: number): RGB => {
  const i = (Math.floor(gy * 70) * img.width + Math.floor(gx * 70)) * 4;
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
};

test('a roofed room is covered', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'thatch');
  expect(near(await pixelAtGrid(page, 3.5, 3.5), GRASS)).toBe(false);
  expect(near(await pixelAtGrid(page, 8.5, 1.5), GRASS)).toBe(true);
});

test('hiding Roofs shows the floor', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'slate');
  await hideRoofs(page);
  expect(near(await pixelAtGrid(page, 3.5, 3.5), GRASS)).toBe(true);
});

test('an export leaves out hidden roofs and keeps shown ones', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'wood');
  expect(near(pngAt(await exportImage(page), 3.5, 3.5), GRASS)).toBe(false);
  await hideRoofs(page);
  expect(near(pngAt(await exportImage(page), 3.5, 3.5), GRASS)).toBe(true);
});

test('roofs reshape when the rooms change', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'flat');
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(true);
  await room(page, 6, 2, 9, 4, 'flat');
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(false);
  await page.evaluate(() => (window as any).__app.undo());
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(near(await pixelAtGrid(page, 7.5, 3.5), GRASS)).toBe(true);
});

test('choosing Thatch in the Rooms panel roofs the next room', async ({ page }) => {
  await grassMap(page);
  await page.click('[data-tool="room"]');
  await page.selectOption('select[data-room-roof]', 'thatch');
  expect(await page.locator('select[data-room-roof] option').allTextContents()).toEqual(['None', 'Thatch', 'Slate', 'Wood shingles', 'Flat stone']);
  await drag(page, [2.5, 2.5], [5.5, 4.5]);
  expect(await groups(page)).toEqual([{ id: 'roof:26', material: 'thatch', squares: [26, 27, 28, 29, 38, 39, 40, 41, 50, 51, 52, 53] }]);
});

test('clicking a roof selects it and the panel changes its material', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'thatch');
  await page.click('[data-tool="select"]');
  await click(page, 3.5, 3.5);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['roof:26']);
  await expect(page.locator('aside.panel.properties h2', { hasText: 'Roof' })).toBeVisible();
  await page.selectOption('select[data-roof-material]', 'slate');
  expect((await groups(page)).map((g) => g.material)).toEqual(['slate']);
  // The roof stays selected, and one undo puts the thatch back.
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['roof:26']);
  await page.evaluate(() => (window as any).__app.undo());
  expect((await groups(page)).map((g) => g.material)).toEqual(['thatch']);
});

test('Delete removes a selected roof but keeps the rooms', async ({ page }) => {
  await grassMap(page);
  await room(page, 2, 2, 5, 4, 'wood');
  await room(page, 7, 2, 9, 4, 'slate');
  await page.click('[data-tool="select"]');
  await click(page, 3.5, 3.5);
  await click(page, 8.5, 3.5, true);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['roof:26', 'roof:31']);
  await page.keyboard.press('Delete');
  expect(await groups(page)).toEqual([]);
  expect(await roomCount(page)).toBe(21);
  await page.evaluate(() => (window as any).__app.undo());
  expect((await groups(page)).map((g) => g.material)).toEqual(['wood', 'slate']);
});

test('roofs follow undo and redo', async ({ page }) => {
  await grassMap(page);
  await page.click('[data-tool="room"]');
  await page.selectOption('select[data-room-roof]', 'thatch');
  await drag(page, [2.5, 2.5], [5.5, 4.5]);
  const a = await groups(page);
  await page.keyboard.down('Alt');
  await drag(page, [5.5, 4.5], [5.5, 4.5]);
  await page.keyboard.up('Alt');
  const b = await groups(page);
  expect(b[0].squares).not.toContain(53);
  await page.click('[data-tool="select"]');
  await click(page, 3.5, 3.5);
  await page.selectOption('select[data-roof-material]', 'slate');
  const c = await groups(page);
  expect(c.map((g) => g.material)).toEqual(['slate']);
  const undo = () => page.evaluate(() => (window as any).__app.undo());
  const redo = () => page.evaluate(() => (window as any).__app.redo());
  await undo(); expect(await groups(page)).toEqual(b);
  await undo(); expect(await groups(page)).toEqual(a);
  await undo(); expect(await groups(page)).toEqual([]);
  await redo(); expect(await groups(page)).toEqual(a);
  await redo(); expect(await groups(page)).toEqual(b);
  await redo(); expect(await groups(page)).toEqual(c);
});

test('a roof drawn over a finished house keeps its rooms, walls and door; the hint says how, and undo takes it off', async ({ page }) => {
  await grassMap(page);
  await page.click('[data-tool="room"]');
  await drag(page, [2.5, 2.5], [4.5, 4.5]);
  await drag(page, [5.5, 2.5], [8.5, 4.5]);
  await page.keyboard.press('w');
  await page.click('[data-kind="door"]');
  await click(page, 5, 3.5);
  const house = () => page.evaluate(() => { const d = (window as any).__app.doc; return JSON.stringify([d.walls, [...d.rooms.ids], [...d.rooms.h], [...d.rooms.v], d.layers[0].ground.slots]); });
  const before = await house();
  expect(before).toContain('"door"');
  await page.click('[data-tool="room"]');
  const hint = page.locator('[data-roof-hint]');
  await expect(hint).toBeHidden();
  await page.selectOption('select[data-room-roof]', 'slate');
  await expect(hint).toHaveText('Drag over a finished house to roof it. To join rooms, set Roof to None.');
  await drag(page, [2.5, 2.5], [8.5, 4.5]);
  expect(await house()).toBe(before);
  expect((await groups(page)).map((g) => [g.material, g.squares.length])).toEqual([['slate', 21]]);
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await page.screenshot({ path: test.info().outputPath('roofed.png') });
  await page.keyboard.press('Control+z');
  expect(await groups(page)).toEqual([]);
  expect(await house()).toBe(before);
});
