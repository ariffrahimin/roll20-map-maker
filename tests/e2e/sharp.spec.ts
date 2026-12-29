import { expect, test, type Page } from '@playwright/test';
import { SOLID_GROUNDS, addSolidAsset, addSolidGrounds, frames, menuAction, openApp, pixelAtGrid, pixelsAtGrid, resetView, type RGB } from './helpers';

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const dist = (a: RGB, b: RGB) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
const expectColour = (got: RGB, want: string, what: string) => expect(dist(got, hex(want)), `${what}: ${JSON.stringify(got)}, not ${want}`).toBeLessThanOrEqual(6);

/** The canvas's pixels, its size on the page, and the size of what holds it. */
const sizes = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>('main.stage canvas')!, r = c.getBoundingClientRect(), h = c.parentElement!.getBoundingClientRect();
  return { px: [c.width, c.height], css: [r.width, r.height], holder: [h.width, h.height] };
});
/** The canvas has `scale` pixels for each one on the page, and fills its holder (which may end within a pixel). */
async function expectSharp(page: Page, scale: number): Promise<void> {
  const s = await sizes(page);
  for (const i of [0, 1]) {
    expect(Math.abs(s.css[i] - s.holder[i]), `fills its holder: ${JSON.stringify(s)}`).toBeLessThanOrEqual(1);
    expect(s.px[i] / s.css[i], `pixels: ${JSON.stringify(s)}`).toBeCloseTo(scale, 4);
  }
}

/** A map of solid grass with dirt on squares 2..3 across and 2..3 down, its corner at the canvas's, 70 px per square. */
async function twoGrounds(page: Page): Promise<void> {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app, { ground } = app.doc.layers[0], w = app.doc.width * 16;
    ground.borders = false;
    ground.slots = ['user:grass', 'user:dirt', null, null, null, null, null, null];
    for (let y = 32; y < 64; y++) for (let x = 32; x < 64; x++) ground.weights[0].set([0, 255, 0, 0], (y * w + x) * 4);
    app.refresh();
    app.markGroundDirty();
  });
  await resetView(page);
}
/** Something on each layer: a road, a scatter area, an object, a wall with a door, and a light. */
const everything = (page: Page) => page.evaluate(async () => {
  const app = (window as any).__app, { doc } = app, mask = new Uint8Array(doc.width * 8 * doc.height * 8);
  for (let y = 64; y < 120; y++) mask.fill(1, y * doc.width * 8, y * doc.width * 8 + 64);
  doc.paths = [{ id: 'p', points: [{ x: 1, y: 7 }, { x: 9, y: 6.5 }], style: 'dirt-road', texture: 'starter:dirt', width: 1, edges: 0.4, bank: false }];
  doc.scatter = [{ id: 'f', preset: 'forest', picks: [{ asset: 'starter:bush', more: true }], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask }];
  doc.objects.push({ id: 'o', asset: 'starter:table', pos: { x: 7, y: 2 }, rotation: 30, scale: 1, flipX: false, z: 1 });
  doc.walls.push({ id: 'w', style: 'masonry', points: [{ x: 5, y: 1 }, { x: 5, y: 3 }, { x: 5, y: 5 }], kinds: ['wall', 'door'] });
  doc.lights.push({ id: 'l', pos: { x: 8, y: 4 }, radius: 2, color: '#ffd9a0', intensity: 0.6 });
  app.refresh();
  await app.renderer.settled();
});
async function expectGrounds(page: Page): Promise<void> {
  const [dirt, grass] = await pixelsAtGrid(page, [[3.5, 3.5], [5.5, 5.5]]);
  expectColour(dirt, SOLID_GROUNDS.dirt, 'dirt');
  expectColour(grass, SOLID_GROUNDS.grass, 'grass');
  expectColour(await pixelAtGrid(page, 3.5, 3.5), SOLID_GROUNDS.dirt, 'dirt alone');
}

/** The canvas's own colours at these grid points: a screenshot would first go back to the screen the test began with. */
async function onCanvas(page: Page, points: [number, number][]): Promise<RGB[]> {
  await frames(page);
  return page.evaluate((points) => {
    const { canvas, viewport } = (window as any).__app.renderer, scale = canvas.width / canvas.getBoundingClientRect().width;
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }), ctx = copy.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    return points.map(([x, y]) => {
      const p = viewport.gridToScreen({ x, y }), [r, g, b] = ctx.getImageData(Math.floor(p.x * scale), Math.floor(p.y * scale), 1, 1).data;
      return { r, g, b };
    });
  }, points);
}

/** Another screen: `width` x `height` page pixels, each `scale` real ones. */
async function moveToScreen(page: Page, width: number, height: number, scale: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  await page.waitForFunction(([w, s]) => innerWidth === w && devicePixelRatio === s, [width, scale]);
  await frames(page, 5);
}

test.describe('on a screen of twice the pixels', () => {
  test.use({ deviceScaleFactor: 2 });

  test('the map has them all, in the same colours, until Sharp map is turned off', async ({ page }) => {
    await twoGrounds(page);
    await expectSharp(page, 2);
    await expectGrounds(page);
    // At once: the canvas is smaller and drawn again before the click is over.
    await page.keyboard.press('Control+,');
    const box = page.locator('dialog.settings [data-setting="sharpMap"]');
    await expect(box).toBeChecked();
    const now = await box.evaluate((el: HTMLInputElement) => {
      el.click();
      const c = document.querySelector<HTMLCanvasElement>('main.stage canvas')!, gl = (window as any).__app.renderer.pixi.gl, px = new Uint8Array(4);
      gl.readPixels(3.5 * 70, c.height - 3.5 * 70, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return { scale: c.width / c.getBoundingClientRect().width, r: px[0], g: px[1], b: px[2] };
    });
    expect(now.scale).toBeCloseTo(1, 5);
    expectColour(now, SOLID_GROUNDS.dirt, 'drawn at once');
    await page.keyboard.press('Escape');
    await expectSharp(page, 1);
    await expectGrounds(page);
    await page.evaluate(() => (window as any).__settings.set({ sharpMap: true }));
    await expectSharp(page, 2);
    await expectGrounds(page);
  });

  test('a scatter area zoomed out has them too', async ({ page }) => {
    await openApp(page);
    const caches = () => page.evaluate(() => {
      const layer = [...(window as any).__app.renderer.stack.views.values()].find((v: any) => v.kind === 'objects').scatter;
      return [...layer.placed.values()].flatMap((p: any) => [...p.strips.values()].map((s: any) => s.container.renderGroup.texture.source.resolution / (window as any).__app.renderer.viewport.pxPerSquare));
    });
    await page.evaluate(async () => {
      const app = (window as any).__app, mask = new Uint8Array(app.doc.width * 8 * app.doc.height * 8).fill(1);
      app.doc.scatter = [{ id: 'f', preset: 'forest', picks: [{ asset: 'starter:bush', more: true }], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask }];
      app.refresh();
      await app.renderer.settled();
    });
    await frames(page, 5);
    const sharp = await caches();
    expect(sharp.length).toBeGreaterThan(0);
    for (const c of sharp) expect(c).toBeCloseTo(2, 5);
    await page.evaluate(() => (window as any).__settings.set({ sharpMap: false }));
    await frames(page, 5);
    for (const c of await caches()) expect(c).toBeCloseTo(1, 5);
  });

  test('an export has the same size and bytes with Sharp map on and off', async ({ page }) => {
    await twoGrounds(page);
    await everything(page);
    const exported = (sharpMap: boolean) => page.evaluate(async (sharpMap) => {
      const w = window as any;
      w.__settings.set({ sharpMap });
      const r = await w.__export.prepareExport(w.__app, { kind: 'image', format: 'png', ppg: 70 }), hash = await crypto.subtle.digest('SHA-256', r.data);
      const { width, height } = await createImageBitmap(new Blob([r.data]));
      return { drawnAt: w.__app.renderer.pixi.resolution, size: [width, height], bytes: r.data.length, hash: [...new Uint8Array(hash)].join() };
    }, sharpMap);
    const on = await exported(true), off = await exported(false);
    expect([on.drawnAt, off.drawnAt]).toEqual([2, 1]);
    const map = await page.evaluate(() => { const { width, height } = (window as any).__app.doc; return [width * 70, height * 70]; });
    expect(on.size).toEqual(map);
    expect({ ...off, drawnAt: 2 }).toEqual(on);
  });

  test('it follows a move to another screen', async ({ page }) => {
    await twoGrounds(page);
    await page.evaluate(async () => {
      const app = (window as any).__app;
      app.doc.paths = [{ id: 'p', points: [{ x: 1, y: 7.5 }, { x: 14, y: 7.5 }], style: 'dirt-road', texture: 'user:water', width: 1, edges: 0, bank: false }];
      app.refresh();
      await app.renderer.settled();
    });
    const grounds = async () => {
      const [dirt, grass] = await onCanvas(page, [[3.5, 3.5], [5.5, 5.5]]);
      expectColour(dirt, SOLID_GROUNDS.dirt, 'dirt');
      expectColour(grass, SOLID_GROUNDS.grass, 'grass');
    };
    await moveToScreen(page, 1400, 900, 1);
    await expectSharp(page, 1);
    await grounds();
    // An odd number of page pixels is not a whole number of real ones here.
    await moveToScreen(page, 1401, 901, 1.5);
    expect((await sizes(page)).holder.map((n) => n % 2)).toContain(1);
    await expectSharp(page, 1.5);
    await grounds();
    const [road, above, below] = await onCanvas(page, [[5.5, 7.5], [5.5, 6.8], [5.5, 8.2]]);
    expectColour(road, SOLID_GROUNDS.water, 'the road');
    expectColour(above, SOLID_GROUNDS.grass, 'above the road');
    expectColour(below, SOLID_GROUNDS.grass, 'below the road');
    // As many real pixels as before, but each of them smaller: 356 x 614 at 2 is 712 x 1228 at 1.
    await moveToScreen(page, 1000, 700, 2);
    const was = await sizes(page);
    await moveToScreen(page, 1000 + was.holder[0], 700 + was.holder[1], 1);
    expect((await sizes(page)).px).toEqual(was.px);
    await expectSharp(page, 1);
    // The road all over the view, not only in the quarter that the old size covers.
    for (const c of await onCanvas(page, [[2.5, 7.5], [5.5, 7.5], [8.5, 7.5]])) expectColour(c, SOLID_GROUNDS.water, 'the road');
    const at = await page.evaluate(() => { const { viewport, screenSize: s } = (window as any).__app.renderer, p = viewport.gridToScreen({ x: 8.5, y: 7.5 }); return [p.x / s.width, p.y / s.height]; });
    for (const n of at) expect(n, 'the far road, as a part of the view').toBeGreaterThan(0.5);
  });
});

test.describe('on a screen of three times the pixels', () => {
  test.use({ deviceScaleFactor: 3 });
  test('the map stays at twice', async ({ page }) => {
    await openApp(page);
    await expectSharp(page, 2);
  });
});

test('the map fills its place when the text size or the window changes, and keeps its middle', async ({ page }) => {
  await twoGrounds(page);
  /** What is in the middle of the canvas, and whether the canvas shows anything, with nothing drawing but the change itself. */
  const middle = () => page.evaluate(() => {
    const { viewport, screenSize: { width, height }, pixi: { gl } } = (window as any).__app.renderer, px = new Uint8Array(4);
    gl.readPixels(20, gl.drawingBufferHeight - 20, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { at: viewport.screenToGrid({ x: width / 2, y: height / 2 }), alpha: px[3], sum: px[0] + px[1] + px[2] };
  });
  const before = await middle();
  await page.evaluate(() => (window as any).__app.renderer.app.ticker.stop());
  const same = async (what: string) => {
    await frames(page);
    await expectSharp(page, 1);
    const now = await middle();
    expect(now.at.x, what).toBeCloseTo(before.at.x, 1);
    expect(now.at.y, what).toBeCloseTo(before.at.y, 1);
    expect([now.alpha, now.sum > 0], `${what}: drawn`).toEqual([255, true]);
  };
  const [{ holder }] = [await sizes(page)];
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  await same('large text');
  expect((await sizes(page)).holder[0]).toBeLessThan(holder[0] - 50);
  await page.setViewportSize({ width: 1100, height: 760 });
  await same('a smaller window');
  await page.setViewportSize({ width: 1500, height: 950 });
  await same('a bigger window');
});

const drawn = (page: Page): Promise<number> => page.evaluate(() => (window as any).__app.renderer.framesDrawn);

test('it rests after a second of nothing', async ({ page }) => {
  await openApp(page);
  await page.waitForTimeout(1000);
  // What PixiJS really draws, whoever asks for it. Both counts are read at one moment, or one more frame could come between.
  const before = await page.evaluate(() => {
    const w = window as any, { pixi } = w.__app.renderer, render = pixi.render.bind(pixi);
    w.__renders = 0;
    pixi.render = (...a: unknown[]) => { w.__renders++; render(...a); };
    return w.__app.renderer.framesDrawn as number;
  });
  await page.waitForTimeout(2000);
  const [now, renders] = await page.evaluate(() => { const w = window as any; return [w.__app.renderer.framesDrawn, w.__renders] as [number, number]; });
  const added = now - before;
  expect(renders).toBe(added);
  expect(added).toBeLessThanOrEqual(6);
  // And it isn't asleep: a change nobody told it about shows within half a second.
  expect(added).toBeGreaterThanOrEqual(1);
});

/** Stops the clock the map rests by, so that it never draws of itself: only a wake can show a change. */
const stopClock = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.__clock = performance.now();
  performance.now = () => w.__clock;
});
/** Lets the map come to rest. */
async function rest(page: Page): Promise<void> {
  await page.evaluate(() => { (window as any).__clock += 10_000; });
  await frames(page, 5);
  const n = await drawn(page);
  await frames(page, 5);
  expect(await drawn(page), 'at rest').toBe(n);
}

test('every change shows at once while it rests', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await twoGrounds(page);
  await addSolidAsset(page, 'user:block', '#204060');
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.setGridVisible(false);
    app.doc.objects.push({ id: 'o', asset: 'user:block', pos: { x: 6.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
    app.refresh();
    await app.renderer.settled();
    app.setTool('brush');
    Object.assign(app.tools.brush, { mode: 'squares', shape: 'pencil', squareSize: 1, slot: 1 });
  });
  await stopClock(page);
  const at = (x: number, y: number) => page.evaluate(([x, y]) => {
    const r = (window as any).__app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + x * 70, y: r.top + y * 70 };
  }, [x, y]);
  const shows = async (x: number, y: number, want: string, what: string) => expectColour(await pixelAtGrid(page, x, y), want, what);

  await rest(page);
  await shows(5.3, 5.3, SOLID_GROUNDS.grass, 'before the stroke');
  const p = await at(5.5, 5.5);
  await page.mouse.move(p.x, p.y);
  await rest(page);
  await page.mouse.down();
  await page.mouse.up();
  await shows(5.3, 5.3, SOLID_GROUNDS.dirt, 'a paint stroke');

  await rest(page);
  await page.locator('[data-action="undo-button"]').click();
  await shows(5.3, 5.3, SOLID_GROUNDS.grass, 'Undo');

  await rest(page);
  await shows(6.5, 2.5, '#204060', 'the object');
  await page.locator('li.layer-row[data-layer="objects"] [data-action="toggle-hidden"]').click();
  await shows(6.5, 2.5, SOLID_GROUNDS.grass, 'a layer hidden in the panel');

  // A picture that is slow to arrive: nothing else happens when it does.
  await page.evaluate(() => {
    const w = window as any, make = w.createImageBitmap.bind(w), gate = new Promise((r) => (w.__arrive = r));
    w.createImageBitmap = async (...a: unknown[]) => { await gate; return make(...a); };
    w.__app.doc.layers[0].ground.slots[0] = 'user:water';
    w.__app.refresh();
  });
  await rest(page);
  await page.evaluate(async () => {
    (window as any).__arrive();
    await (window as any).__app.renderer.settled();
  });
  await shows(8.5, 5.5, SOLID_GROUNDS.water, 'an imported texture that arrived late');

  await rest(page);
  await page.mouse.move(p.x, p.y);
  await rest(page);
  await page.mouse.wheel(0, 600);
  await page.waitForFunction(() => (window as any).__app.renderer.viewport.zoom < 0.9);
  await shows(-0.4, 3, '#d8ccb0', 'a zoom');

  await rest(page);
  await menuAction(page, 'theme-dark');
  await shows(-0.4, 3, '#0b0d10', 'a theme change');

  // The object in the hand: it appears, moves, turns, is another whose picture is slow to arrive, and goes away.
  await addSolidAsset(page, 'user:slow', '#a02060');
  const under = (await pixelAtGrid(page, 3.5, 7.5)), half = (c: string) => { const { r, g, b } = hex(c); return { r: (r + under.r) / 2, g: (g + under.g) / 2, b: (b + under.b) / 2 }; };
  const hand = (look: { asset?: string; x?: number; rotation?: number } | null) => page.evaluate((look) => {
    (window as any).__app.setPreviewObject(look && [{ id: 'h', asset: look.asset ?? 'user:block', pos: { x: look.x ?? 3.5, y: 7.5 }, rotation: look.rotation ?? 0, scale: 1, flipX: false }]);
  }, look);
  const held = async (x: number, y: number, want: RGB, what: string) => { const c = await pixelAtGrid(page, x, y); expect(dist(c, want), `${what}: ${JSON.stringify(c)}, not ${JSON.stringify(want)}`).toBeLessThanOrEqual(6); };
  await rest(page);
  await hand({});
  await held(3.5, 7.5, half('#204060'), 'the object in the hand');
  await rest(page);
  await hand({ x: 6.5 });
  await held(3.5, 7.5, under, 'where it was');
  await held(6.5, 7.5, half('#204060'), 'where it moved to');
  await held(6.95, 7.05, half('#204060'), 'its corner');
  await rest(page);
  await hand({ x: 6.5, rotation: 45 });
  await held(6.95, 7.05, under, 'its corner, turned away');
  await page.evaluate(() => {
    const w = window as any, make = w.createImageBitmap, gate = new Promise((r) => (w.__arriveToo = r));
    w.createImageBitmap = async (...a: unknown[]) => { await gate; return make(...a); };
  });
  await hand({ asset: 'user:slow' });
  await rest(page);
  await page.evaluate(async () => { (window as any).__arriveToo(); await (window as any).__app.renderer.textures.get('user:slow'); });
  await held(3.5, 7.5, half('#a02060'), 'its picture that arrived late');
  await rest(page);
  await hand(null);
  await held(3.5, 7.5, under, 'nothing in the hand');

  // What is about to be built, at column `x`: each appears, moves and goes away.
  const about = (what: string, x: number | null) => page.evaluate(([what, x]) => {
    const app = (window as any).__app, on = (...points: [number, number][]) => (x === null ? null : points.map(([dx, y]) => ({ x: x + dx, y })));
    if (what === 'the ghost door') app.setPreviewWall(on([0, 7.5], [1, 7.5]), 'door');
    if (what === 'the wall over a door') app.setPreviewWall(on([0, 7.5], [1, 7.5]), 'wall', 0.55);
    if (what === 'the room outline') app.setPreviewWall(on([0, 7.5], [1, 7.5], [1, 8.5]), 'wall');
    if (what === 'the dot') app.setPreviewDot(on([0.5, 7.5])?.[0] ?? null);
    if (what === 'the room box') app.setPreviewRect(x === null ? null : { x, y: 7, w: 1, h: 1 });
  }, [what, x] as const);
  const spots: [number, number][] = [[3.5, 7.5], [6.5, 7.5]];
  let bare = await pixelsAtGrid(page, spots);
  const changed = async () => (await pixelsAtGrid(page, spots)).map((c, i) => dist(c, bare[i]) > 20);
  for (const what of ['the ghost door', 'the wall over a door', 'the room outline', 'the dot', 'the room box']) {
    for (const [x, want, act] of [[3, [true, false], 'appears'], [6, [false, true], 'moves'], [null, [false, false], 'goes away']] as const) {
      await rest(page);
      await about(what, x);
      expect.soft(await changed(), `${what} ${act}`).toEqual(want);
    }
  }

  // What a click would take, what is picked, the brush and the points of a road, each at a spot of its own.
  await page.evaluate(() => {
    const app = (window as any).__app;
    for (const x of [3, 6]) app.doc.walls.push({ id: `w${x}`, points: [{ x, y: 7.5 }, { x: x + 1, y: 7.5 }], kinds: ['wall'] });
    app.refresh();
  });
  const thin = (what: string, x: number | null) => page.evaluate(([what, x]) => {
    const { renderer } = (window as any).__app, on = (o: (x: number) => unknown) => (x === null ? null : o(x));
    if (what === 'the hover outline') renderer.setHover(on((x) => `w${x}`));
    if (what === 'the squares of Pencil') renderer.setPreviewRect(on((x) => ({ x: x + 0.5, y: 7.5, w: 2, h: 2 })), 'brush');
    if (what === 'the circle of Soft brush') renderer.setPreviewCircle(on((x) => ({ x: x + 1, y: 7.5, r: 0.5 })));
    if (what === 'the points of a road') renderer.setPathHandles(on((x) => [{ x: x + 0.5, y: 7.5 }]));
  }, [what, x] as const);
  bare = await pixelsAtGrid(page, spots);
  for (const what of ['the hover outline', 'the squares of Pencil', 'the circle of Soft brush', 'the points of a road']) {
    for (const [x, want, act] of [[3, [true, false], 'appears'], [6, [false, true], 'moves'], [null, [false, false], 'goes away']] as const) {
      await rest(page);
      await thin(what, x);
      expect.soft(await changed(), `${what} ${act}`).toEqual(want);
      if (what === 'the points of a road') continue;
      // The same again: the map stays at rest.
      await rest(page);
      const n = await drawn(page);
      await thin(what, x);
      await frames(page);
      expect.soft(await drawn(page), `${what} ${act}, said again`).toBe(n);
    }
  }

  // The brush hides while the map is moved, and comes back.
  await thin('the circle of Soft brush', 3);
  for (const shown of [false, true]) {
    await rest(page);
    await page.evaluate((on) => (window as any).__app.renderer.setPointerShown(on), shown);
    expect.soft(await changed(), `the brush ${shown ? 'back' : 'hidden'}`).toEqual([shown, false]);
  }
  await thin('the circle of Soft brush', null);

  // The size beside the pointer: what it shows on the very next frame, and where it is from its point (5, 5).
  const label = (act: string, now?: { text: string; at: { x: number; y: number } } | null) => page.evaluate(async ([act, now]) => {
    const { renderer } = (window as any).__app, { viewport } = renderer, n = renderer.framesDrawn, el = document.querySelector<HTMLElement>('.preview-label')!;
    if (act === 'set') renderer.setPreviewLabel(now);
    if (act === 'pan') viewport.panBy(-40, 30);
    if (act === 'zoom') viewport.zoomAt({ x: 100, y: 100 }, 1.5);
    await new Promise((r) => requestAnimationFrame(r));
    const p = viewport.gridToScreen({ x: 5, y: 5 }), c = renderer.canvas.getBoundingClientRect(), b = el.getBoundingClientRect();
    return { drew: renderer.framesDrawn > n, text: el.hidden ? null : el.textContent, off: [b.x - c.x - p.x, b.y - c.y - p.y].map(Math.round), size: [b.width, b.height] };
  }, [act, now] as const);
  await rest(page);
  const shown = await label('set', { text: '7 × 5', at: { x: 5, y: 5 } });
  expect(shown).toMatchObject({ drew: true, text: '7 × 5', off: [16, 16] });
  await rest(page);
  expect(await label('set', { text: '8 × 5', at: { x: 5, y: 5 } }), 'other text').toMatchObject({ drew: true, text: '8 × 5', off: [16, 16] });
  for (const act of ['pan', 'zoom']) {
    await rest(page);
    expect(await label(act), act).toEqual({ ...shown, text: '8 × 5' });
  }
  await rest(page);
  await page.setViewportSize({ width: 1240, height: 780 });
  await frames(page);
  expect(await label('look'), 'a smaller window').toMatchObject({ text: '8 × 5', off: [16, 16], size: shown.size });
  await rest(page);
  expect(await label('set', null), 'the label gone').toMatchObject({ drew: true, text: null });

  await rest(page);
  const n = await drawn(page);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await frames(page);
  expect(await drawn(page), 'the window coming back into view').toBeGreaterThan(n);
});

test('the resting map comes back when the graphics card had dropped it', async ({ page }) => {
  await twoGrounds(page);
  await everything(page);
  // Zoomed out, the scatter area is drawn from a texture of its own.
  await page.evaluate(() => { (window as any).__app.renderer.viewport.zoom = 0.5; });
  await frames(page, 5);
  const cached = () => page.evaluate(() => [...(window as any).__app.renderer.stack.views.values()].filter((v: any) => v.kind === 'objects')
    .flatMap((v: any) => [...v.scatter.placed.values()]).flatMap((p: any) => [...p.strips.values()]).filter((s: any) => s.cachedAt > 0).length);
  expect(await cached()).toBeGreaterThan(0);
  await stopClock(page);
  await rest(page);
  const picture = () => page.evaluate(() => (window as any).__app.renderer.canvas.toDataURL());
  const before = await picture();
  await page.evaluate(async () => {
    const { canvas, pixi: { gl } } = (window as any).__app.renderer, ext = gl.getExtension('WEBGL_lose_context');
    const heard = (name: string) => new Promise((r) => canvas.addEventListener(name, r, { once: true }));
    const lost = heard('webglcontextlost');
    ext.loseContext();
    await lost;
    (window as any).__restore = async () => { const back = heard('webglcontextrestored'); ext.restoreContext(); await back; };
  });
  // It may stay away for a while, with frames falling due meanwhile.
  await page.evaluate(() => { (window as any).__clock += 10_000; });
  await frames(page, 5);
  await page.evaluate(() => (window as any).__restore());
  await frames(page, 5);
  expect(await picture() === before, 'the same picture as before').toBe(true);
});

test('an export leaves the resting map as it is', async ({ page }) => {
  await twoGrounds(page);
  await stopClock(page);
  await rest(page);
  const same = await page.evaluate(async () => {
    const { __app: app, __export: ex } = window as any, picture = () => app.renderer.canvas.toDataURL();
    const before = picture(), r = await ex.prepareExport(app, { kind: 'image', format: 'png', ppg: 70 });
    return { exported: r.data.length > 0, same: picture() === before };
  });
  expect(same).toEqual({ exported: true, same: true });
  await frames(page);
  await expectGrounds(page);
});
