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
    expect(s.px[i] / s.css[i], `pixels: ${JSON.stringify(s)}`).toBeCloseTo(scale, 5);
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
async function expectGrounds(page: Page): Promise<void> {
  const [dirt, grass] = await pixelsAtGrid(page, [[3.5, 3.5], [5.5, 5.5]]);
  expectColour(dirt, SOLID_GROUNDS.dirt, 'dirt');
  expectColour(grass, SOLID_GROUNDS.grass, 'grass');
  expectColour(await pixelAtGrid(page, 3.5, 3.5), SOLID_GROUNDS.dirt, 'dirt alone');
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

  test('it follows a move to another screen', async ({ page }) => {
    await twoGrounds(page);
    await moveToScreen(page, 1400, 900, 1);
    await expectSharp(page, 1);
    await expectGrounds(page);
    await moveToScreen(page, 1400, 900, 1.5);
    await expectSharp(page, 1.5);
    await expectGrounds(page);
    // As many real pixels as before, but each of them smaller: 356 x 614 at 2 is 712 x 1228 at 1.
    await moveToScreen(page, 1000, 700, 2);
    const was = await sizes(page);
    await moveToScreen(page, 1000 + was.holder[0], 700 + was.holder[1], 1);
    expect((await sizes(page)).px).toEqual(was.px);
    await expectSharp(page, 1);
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
  // What PixiJS really draws, whoever asks for it.
  await page.evaluate(() => {
    const w = window as any, { pixi } = w.__app.renderer, render = pixi.render.bind(pixi);
    w.__renders = 0;
    pixi.render = (...a: unknown[]) => { w.__renders++; render(...a); };
  });
  const before = await drawn(page);
  await page.waitForTimeout(2000);
  const added = (await drawn(page)) - before;
  expect(await page.evaluate(() => (window as any).__renders)).toBe(added);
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

  await rest(page);
  const n = await drawn(page);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await frames(page);
  expect(await drawn(page), 'the window coming back into view').toBeGreaterThan(n);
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
