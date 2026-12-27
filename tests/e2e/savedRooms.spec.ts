import { expect, test, type Page } from '@playwright/test';
import { addSolidGround, decodePng, frames, openApp, pixelsAtGrid, resetView, type RGB } from './helpers';

/** A 20 × 16 map with a 6 × 4 room at (3, 3), its floor red in the left half and blue in the right, under a thatched roof; everything picked. */
async function redBlueRoom(page: Page) {
  await openApp(page);
  await addSolidGround(page, 'user:red', '#d01010');
  await addSolidGround(page, 'user:blue', '#1010d0');
  await page.evaluate(() => {
    const w = window as any, app = w.__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    app.setDoc(w.__mapDoc.createMap({ name: 'First', width: 20, height: 16 }));
    Object.assign(t, { floor: 'user:red', roof: 'thatch' });
    t.onPointerDown(e(3.5, 3.5)); t.onPointerMove(e(8.5, 6.5)); t.onPointerUp(e(8.5, 6.5));
    // The right half is painted over, as with Paint's Rectangle.
    const g = app.doc.layers[0].ground, red = g.slots.indexOf('user:red'), blue = g.slots.indexOf(null), mw = app.doc.width * 16;
    g.slots[blue] = 'user:blue';
    for (let y = 48; y < 112; y++) for (let x = 96; x < 144; x++) { const i = (y * mw + x) * 4; g.weights[red >> 2][i + (red & 3)] = 0; g.weights[blue >> 2][i + (blue & 3)] = 255; }
    app.markGroundDirty();
    app.refresh();
    app.select(app.doc.walls.map((x: any) => x.id));
  });
  await resetView(page);
  // The whole map is on the screen.
  await page.evaluate(() => { const r = (window as any).__app.renderer; r.viewport.fit((window as any).__app.doc, r.canvas.clientWidth, r.canvas.clientHeight); r.refresh(); });
}
const red = (c: RGB) => c.r > c.b + 40, blue = (c: RGB) => c.b > c.r + 40;

test("the browser keeps, lists and deletes the app's own files", async ({ page }) => {
  await openApp(page);
  const seen = await page.evaluate(async () => {
    const p = (window as any).__app.platform, one = new Uint8Array([1]);
    await p.appDataWrite('room-1', one);
    await p.appDataWrite('other', one);
    const before = await p.appDataList('room-');
    await p.appDataDelete('room-1');
    await p.appDataDelete('room-1');
    return { before, after: await p.appDataList('room-'), other: (await p.appDataRead('other'))?.length };
  });
  expect(seen).toEqual({ before: ['room-1'], after: [], other: 1 });
});

test("a room's picture shows it without its roof, and nothing beside it", async ({ page }) => {
  await redBlueRoom(page);
  const { b64, before, after } = await page.evaluate(async () => {
    const w = window as any, app = w.__app, r = w.__rooms;
    const state = () => JSON.stringify([app.doc.layers.map((l: any) => [l.id, l.hidden]), app.history.canUndo(), app.doc.walls]);
    const before = state(), map = r.mapOfClip(r.clipOfMap(app.doc), 'x', () => undefined), bytes = await r.drawRoom(app.renderer, map, app.library);
    const img = await createImageBitmap(new Blob([bytes])), c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return { b64: c.toDataURL('image/png').split(',')[1], before, after: state() };
  });
  expect(after).toBe(before);
  const png = decodePng(Buffer.from(b64, 'base64'));
  // 8 × 6 squares with the margin, 64 pixels each.
  expect([png.width, png.height]).toEqual([512, 384]);
  const at = (x: number, y: number) => { const i = (Math.floor(y * 64) * png.width + Math.floor(x * 64)) * 4; return { r: png.data[i], g: png.data[i + 1], b: png.data[i + 2], a: png.data[i + 3] }; };
  expect(at(0.2, 0.2).a).toBe(0);
  expect(at(7.8, 5.8).a).toBe(0);
  expect(red(at(2.5, 3)), JSON.stringify(at(2.5, 3))).toBe(true);
  expect(blue(at(5.5, 3)), JSON.stringify(at(5.5, 3))).toBe(true);
  expect(at(2.5, 3).a).toBe(255);
});

test('the picture in the hand lies on its outline, turned as it is', async ({ page }) => {
  await redBlueRoom(page);
  const empty = await pixelsAtGrid(page, [[14, 9], [16, 9]]);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, r = w.__rooms, clip = r.clipOfMap(r.mapOfClip(r.clipOfMap(app.doc), 'x', () => undefined));
    const map = clip.from, url = URL.createObjectURL(new Blob([await r.drawRoom(app.renderer, map, app.library)]));
    w.__show = async (ways: string[], d: { x: number; y: number }) => {
      const now = ways.reduce((c, way) => r.turnClip(c, way), clip);
      app.setPreviewCopy(r.outlineOf(now));
      app.setPreviewPicture({ url, w: map.width, h: map.height, turned: now.turned });
      app.movePreviewCopy(d);
      await app.renderer.settled();
      const b = now.rooms;
      return { x: b.x + d.x, y: b.y + d.y, w: b.w, h: b.h };
    };
  });
  const show = (ways: string[], d: { x: number; y: number }) => page.evaluate(([ways, d]) => (window as any).__show(ways, d), [ways, d] as const);
  /** The colours a little inside the four sides: left, right, top, bottom. */
  const sides = async (b: { x: number; y: number; w: number; h: number }) => {
    await frames(page);
    return pixelsAtGrid(page, [[b.x + 0.7, b.y + b.h / 2 + 0.3], [b.x + b.w - 0.7, b.y + b.h / 2 + 0.3], [b.x + b.w / 2 + 0.3, b.y + 0.7], [b.x + b.w / 2 + 0.3, b.y + b.h - 0.7]]);
  };
  let [l, r, t, b] = await sides(await show([], { x: 10, y: 7 }));
  expect([red(l), blue(r)], JSON.stringify([l, r])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['mirror'], { x: 9, y: 6 }));
  expect([blue(l), red(r)], JSON.stringify([l, r])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['right'], { x: 10, y: 5 }));
  expect([red(t), blue(b)], JSON.stringify([t, b])).toEqual([true, true]);
  [l, r, t, b] = await sides(await show(['mirror', 'right'], { x: 10, y: 5 }));
  expect([blue(t), red(b)], JSON.stringify([t, b])).toEqual([true, true]);
  // Put away, also while its picture is still on its way.
  await page.evaluate(() => { const app = (window as any).__app; app.setPreviewCopy(null); app.setPreviewPicture(null); });
  await frames(page);
  expect(await pixelsAtGrid(page, [[14, 9], [16, 9]])).toEqual(empty);
  await page.evaluate(async () => {
    const w = window as any, late = w.__show([], { x: 10, y: 7 });
    w.__app.setPreviewCopy(null); w.__app.setPreviewPicture(null);
    await late;
    await new Promise((r) => setTimeout(r, 300));
  });
  expect(await pixelsAtGrid(page, [[14, 9], [16, 9]])).toEqual(empty);
});
