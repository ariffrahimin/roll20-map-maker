import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, openApp, pixelAtGrid, pushForest, menuAction } from './helpers';

type Prepared = { width: number; height: number; bytes: number; issues: { kind: string; blocking: boolean }[]; filename: string; base64: string | null };

async function prepare(page: Page, opts: { kind: 'uvtt' | 'image'; ppg: number; format?: 'png' | 'webp' }): Promise<Prepared> {
  return page.evaluate(async (o) => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { format: 'png', ...o });
    let base64: string | null = null;
    if (r.data) {
      let s = '';
      for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
      base64 = btoa(s);
    }
    return { width: r.width, height: r.height, bytes: r.bytes, issues: r.issues, filename: r.filename, base64 };
  }, opts);
}

const png = (p: Prepared) => decodePng(Buffer.from(p.base64!, 'base64'));
const uvtt = (p: Prepared) => JSON.parse(Buffer.from(p.base64!, 'base64').toString('utf8'));

async function newMap(page: Page, width: number, height: number) {
  await page.evaluate(([w, h]) => (window as any).__app.setDoc((window as any).__mapDoc.createMap({ name: 'Test', width: w, height: h })), [width, height]);
}

test('exported image is exactly width×ppg by height×ppg', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  for (const ppg of [70, 140, 175]) {
    const p = await prepare(page, { kind: 'image', ppg });
    const img = png(p);
    expect([img.width, img.height]).toEqual([6 * ppg, 4 * ppg]);
    expect([p.width, p.height]).toEqual([6 * ppg, 4 * ppg]);
    expect(p.filename).toBe('Test.png');
  }
});

test('object lands on its exact pixels at every resolution', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'o', asset: 'user:red', pos: { x: 3.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
  });
  for (const ppg of [70, 140, 175]) {
    const img = png(await prepare(page, { kind: 'image', ppg }));
    const at = (x: number, y: number) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    const inside = at(3 * ppg + 2, 2 * ppg + 2), outside = at(3 * ppg - 2, 2 * ppg + 2);
    const insideEnd = at(4 * ppg - 3, 3 * ppg - 3), after = at(4 * ppg + 2, 2 * ppg + 2);
    expect(inside[0] > 200 && inside[1] < 60, `inside @${ppg}`).toBe(true);
    expect(insideEnd[0] > 200 && insideEnd[1] < 60, `inside end @${ppg}`).toBe(true);
    expect(outside[0] > 200 && outside[1] < 60, `outside @${ppg}`).toBe(false);
    expect(after[0] > 200 && after[1] < 60, `after @${ppg}`).toBe(false);
  }
});

test('grid and lights are not baked into the image', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await page.evaluate(() => (window as any).__app.renderer.setGridVisible(false));
  const plain = png(await prepare(page, { kind: 'image', ppg: 70 }));
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.lights.push({ id: 'l', pos: { x: 3, y: 2 }, radius: 3, color: '#ffffff', intensity: 1 });
    app.renderer.setGridVisible(true);
    app.refresh();
  });
  const withExtras = png(await prepare(page, { kind: 'image', ppg: 70 }));
  expect(Buffer.compare(plain.data, withExtras.data)).toBe(0);
});

test('walls, doors and windows are drawn into the image where they are', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'w', points: [{ x: 3, y: 0 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }], kinds: ['wall', 'door', 'window'] });
    app.refresh();
  });
  for (const ppg of [70, 140]) {
    const img = png(await prepare(page, { kind: 'image', ppg }));
    const at = (x: number, y: number) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    const lum = (c: number[]) => c[0] + c[1] + c[2];
    const wall = at(3 * ppg, 1 * ppg), beside = at(3.5 * ppg, 1 * ppg);
    expect(lum(wall), `wall dark @${ppg}`).toBeLessThan(lum(beside) * 0.7);
    const door = at(3 * ppg, 2.5 * ppg);
    expect(door[0], `door brown @${ppg}`).toBeGreaterThan(door[2] + 30);
    const glass = at(3 * ppg, 3.5 * ppg);
    expect(glass[2], `window blue @${ppg}`).toBeGreaterThan(glass[0] + 20);
  }
});

test('uvtt export embeds the same image and the walls in grid units', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 3 }], kinds: ['wall', 'wall'] });
    app.doc.walls.push({ id: 'd', points: [{ x: 1, y: 3 }, { x: 2, y: 3 }], kinds: ['door'] });
    app.doc.lights.push({ id: 'l', pos: { x: 3, y: 2 }, radius: 3, color: '#ffcc00', intensity: 0.5 });
  });
  const p = await prepare(page, { kind: 'uvtt', ppg: 140 });
  expect(p.filename).toBe('Test.uvtt');
  const u = uvtt(p);
  expect(u.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 6, y: 4 }, pixels_per_grid: 140 });
  expect(u.line_of_sight).toEqual([[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 3 }]]);
  expect(u.portals).toHaveLength(1);
  expect(u.lights[0].color).toBe('ffffcc00');
  const img = decodePng(Buffer.from(u.image, 'base64'));
  expect([img.width, img.height]).toEqual([840, 560]);
  expect(p.bytes).toBe(Buffer.from(p.base64!, 'base64').length);
});

test('a door on a wall drawn twice is free of walls in the exported file', async ({ page }) => {
  await openApp(page);
  await newMap(page, 12, 8);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const room = (id: string, x0: number, x1: number) => ({ id, points: [[x0, 1], [x1, 1], [x1, 7], [x0, 7], [x0, 1]].map(([x, y]) => ({ x, y })), kinds: ['wall', 'wall', 'wall', 'wall'] });
    app.doc.walls.push(room('a', 1, 6), room('b', 6, 11));
    app.refresh();
    app.setTool('wall');
  });
  // Put the door in with the Walls tool, as a GM does.
  await page.locator('[data-kind="door"]').click();
  const at = await page.evaluate(() => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x: 6, y: 4.5 }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(at.x, at.y);
  const u = uvtt(await prepare(page, { kind: 'uvtt', ppg: 70 }));
  expect(u.portals).toHaveLength(1);
  const [lo, hi] = u.portals[0].bounds.map((p: any) => p.y).sort((a: number, b: number) => a - b);
  expect([lo, hi]).toEqual([4, 5]);
  const onSide = u.line_of_sight.flatMap((l: any[]) => l.slice(1).map((b, i) => [l[i], b])).filter(([a, b]: any) => a.x === 6 && b.x === 6)
    .map(([a, b]: any) => [Math.min(a.y, b.y), Math.max(a.y, b.y)]).sort((a: number[], b: number[]) => a[0] - b[0]);
  expect(onSide).toEqual([[1, 4], [1, 4], [5, 7], [5, 7]]);
});

test("the picture's canvas is given back before the file is built around it, also when encoding fails", async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  const sizes = await page.evaluate(async () => {
    const w = window as any, toBlob = HTMLCanvasElement.prototype.toBlob, encode = TextEncoder.prototype.encode;
    let canvas: HTMLCanvasElement | null = null, building: number[] | null = null;
    const size = () => [canvas!.width, canvas!.height];
    const make = () => w.__export.prepareExport(w.__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    try {
      HTMLCanvasElement.prototype.toBlob = function (...a) { canvas = this; return toBlob.apply(this, a); };
      // The file's text is written while its bytes are put together.
      TextEncoder.prototype.encode = function (...a) { building ??= canvas && size(); return encode.apply(this, a); };
      await make();
      HTMLCanvasElement.prototype.toBlob = function (done) { canvas = this; done(null); };
      const failed = await make().then(() => null, (e: Error) => e.message);
      return { building, failed, after: size() };
    } finally {
      HTMLCanvasElement.prototype.toBlob = toBlob;
      TextEncoder.prototype.encode = encode;
    }
  });
  expect(sizes).toEqual({ building: [0, 0], failed: 'The picture could not be made. Try fewer pixels per square.', after: [0, 0] });
});

for (const kind of ['uvtt', 'image'] as const) {
  test(`a picture that can't be made is an error, not a saved file (${kind})`, async ({ page }) => {
    await openApp(page);
    await newMap(page, 6, 4);
    await page.evaluate(() => {
      const w = window as any;
      w.__saves = 0;
      w.__app.platform.saveFile = async () => { w.__saves++; return 'x'; };
      HTMLCanvasElement.prototype.toBlob = function (done, type) { done(new Blob([], { type })); };
    });
    await menuAction(page, 'export');
    await page.check(`dialog input[value="${kind}"]`);
    await page.click('dialog button[data-value="ok"]');
    await expect(page.locator('dialog')).toContainText('The picture could not be made. Try fewer pixels per square.');
    await expect(page.locator('dialog')).not.toContainText('Export complete');
    expect(await page.evaluate(() => (window as any).__saves)).toBe(0);
  });
}

test('the page size told after an export is that of the picture, also when the map has another size by then', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await menuAction(page, 'export');
  await page.check('dialog input[value="image"]');
  await page.evaluate(() => {
    const app = (window as any).__app, save = app.platform.saveFile.bind(app.platform);
    app.platform.saveFile = (...a: unknown[]) => { app.changeMapSize({ width: 9, height: 7, keepX: 0, keepY: 0 }); return save(...a); };
  });
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog')).toContainText('6 × 4 squares');
});

test('growing too large to export after the export window closed says so', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await menuAction(page, 'export');
  await page.selectOption('dialog select[name="ppg"]', '175');
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('dialog button[data-value="ok"]')!.click();
    (window as any).__app.changeMapSize({ width: 100, height: 100, keepX: 0, keepY: 0 });
  });
  await expect(page.locator('dialog')).toContainText('too large to create');
});

/** When a change comes while an export is made: this many promise turns after its start, or while the picture is encoded. */
const MOMENTS = [0, 1, 2, 3, 4, 6, 8, 12, 20, 40, 'encoding'] as const;

for (const change of ['edit', 'size'] as const) {
  test(`the file holds one state of the map when ${change === 'edit' ? 'something is moved' : 'the size changes'} while it is made`, async ({ page }) => {
    await openApp(page);
    await addSolidGrounds(page);
    await addSolidAsset(page, 'user:red', '#ff0000');
    // Each edit puts an image on the map that has not been loaded yet.
    for (const when of MOMENTS) await addSolidAsset(page, `user:late-${when}`, '#ff0000');
    for (const when of MOMENTS) {
      const file = await page.evaluate(async ([change, when]) => {
        const w = window as any, app = w.__app;
        app.setDoc(w.__mapDoc.createMap({ name: 'Test', width: 6, height: 4, baseTexture: 'user:grass' }));
        const crate = (asset: string, x: number, y: number) => [{ id: 'o', asset, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 }];
        const lamp = (x: number, y: number) => [{ id: 'l', pos: { x, y }, radius: 3, color: '#ffcc00', intensity: 0.5 }];
        app.doc.objects = crate('user:red', 1.5, 1.5);
        app.doc.lights = lamp(1.5, 1.5);
        app.refresh();
        await app.renderer.settled();
        const act = () => {
          if (change === 'size') return app.changeMapSize({ width: 9, height: 6, keepX: 2, keepY: 2 });
          app.history.apply({ label: 'Move', do: (d: any) => { d.objects = crate(`user:late-${when}`, 4.5, 2.5); d.lights = lamp(4.5, 2.5); }, undo: () => {} });
          app.refresh();
        };
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        if (when === 'encoding') HTMLCanvasElement.prototype.toBlob = function (...a) { act(); return toBlob.apply(this, a); };
        try {
          const made = w.__export.prepareExport(app, { kind: 'uvtt', ppg: 70, format: 'png' });
          if (when !== 'encoding') {
            for (let i = 0; i < when; i++) await null;
            act();
          }
          const r = await made;
          return { json: new TextDecoder().decode(r.data), width: r.width, height: r.height };
        } finally {
          HTMLCanvasElement.prototype.toBlob = toBlob;
        }
      }, [change, when] as const);
      const u = JSON.parse(file.json), img = decodePng(Buffer.from(u.image, 'base64'));
      expect.soft([img.width, img.height], `picture and map size, ${when}`).toEqual([u.resolution.map_size.x * 70, u.resolution.map_size.y * 70]);
      expect.soft([file.width, file.height], `the size told, ${when}`).toEqual([img.width, img.height]);
      const { x, y } = u.lights[0].position, i = (y * 70 * img.width + x * 70) * 4;
      expect.soft([...img.data.subarray(i, i + 3)], `the crate under its light, ${when}`).toEqual([255, 0, 0]);
    }
  });
}

test('a map that grows too large while it is exported is blocked', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  const r = await page.evaluate(async () => {
    const w = window as any, made = w.__export.prepareExport(w.__app, { kind: 'uvtt', ppg: 175, format: 'png' });
    w.__app.changeMapSize({ width: 100, height: 100, keepX: 0, keepY: 0 });
    const { data, width, issues } = await made;
    return { made: data !== null, width, issues };
  });
  expect(r).toMatchObject({ made: false, width: 17500, issues: [{ kind: 'side-over-canvas-limit', blocking: true }] });
});

test('100×100 at 175 is blocked with an offer of 140', async ({ page }) => {
  await openApp(page);
  await newMap(page, 100, 100);
  const p = await prepare(page, { kind: 'image', ppg: 175 });
  expect(p.base64).toBe(null);
  expect(p.issues.some((i) => i.blocking && i.kind === 'side-over-canvas-limit')).toBe(true);
  await menuAction(page, 'export');
  await page.selectOption('dialog select[name="ppg"]', '175');
  await expect(page.locator('dialog button[data-value="ok"]')).toBeDisabled();
  await page.click('dialog button[data-fix="ppg"]');
  await expect(page.locator('dialog select[name="ppg"]')).toHaveValue('140');
  await expect(page.locator('dialog button[data-value="ok"]')).toBeEnabled();
  await expect(page.locator('dialog .size')).toContainText('14000 × 14000');
});

test('export dialog saves a .uvtt file by default', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await menuAction(page, 'export');
  await expect(page.locator('dialog select[name="ppg"]')).toHaveValue('70');
  await expect(page.locator('dialog .size')).toContainText('420 × 280');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('dialog button[data-value="ok"]')]);
  expect(download.suggestedFilename()).toBe('Test.uvtt');
  await expect(page.locator('dialog')).toContainText('Roll20');
});

test('image-only export tells you the page size in squares', async ({ page }) => {
  await openApp(page);
  await newMap(page, 6, 4);
  await menuAction(page, 'export');
  await page.check('dialog input[value="image"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('dialog button[data-value="ok"]')]);
  expect(download.suggestedFilename()).toBe('Test.png');
  await expect(page.locator('dialog')).toContainText('6 × 4 squares');
});

test('exported image includes the texture borders', async ({ page }) => {
  await openApp(page);
  await newMap(page, 12, 12);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = app.doc;
    doc.layers[0].ground.slots[0] = 'user:grass';
    doc.layers[0].ground.slots[1] = 'user:water';
    const mw = doc.width * 16;
    for (let my = 2 * 16; my < 10 * 16; my++) for (let mx = 3 * 16; mx < 7 * 16; mx++) {
      const i = (my * mw + mx) * 4;
      doc.layers[0].ground.weights[0][i] = 0;
      doc.layers[0].ground.weights[0][i + 1] = 255;
    }
    app.refresh();
  });
  const at = (img: ReturnType<typeof png>) => {
    const i = (Math.floor(4.5 * 70) * img.width + Math.floor(7.05 * 70)) * 4;
    return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
  };
  const on = at(png(await prepare(page, { kind: 'image', ppg: 70 })));
  expect(on.b).toBeGreaterThan(on.g);
  await page.evaluate(() => { (window as any).__app.doc.layers[0].ground.borders = false; });
  const off = at(png(await prepare(page, { kind: 'image', ppg: 70 })));
  expect(off.g).toBeGreaterThan(off.b);
});

test('exported image includes scatter areas', async ({ page }) => {
  await openApp(page);
  await newMap(page, 10, 10);
  const plain = png(await prepare(page, { kind: 'image', ppg: 70 }));
  await pushForest(page, 'a1', 2, 2, 8, 8);
  const inst: { pos: { x: number; y: number } }[] = await page.evaluate(() => (window as any).__app.renderer.scatter.instancesOf('a1'));
  expect(inst.length).toBeGreaterThan(0);
  const forest = png(await prepare(page, { kind: 'image', ppg: 70 }));
  const at = (img: ReturnType<typeof png>, gx: number, gy: number) => {
    const i = (Math.floor(gy * 70) * img.width + Math.floor(gx * 70)) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2]];
  };
  const { x, y } = inst[0].pos;
  expect(at(forest, x, y)).not.toEqual(at(plain, x, y));
});

test('export matches the screen at a crossing', async ({ page }) => {
  await openApp(page);
  await newMap(page, 12, 12);
  await addSolidGrounds(page);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass';
    const river = { style: 'river', texture: 'user:water', width: 3, edges: 0.5, bank: true };
    app.doc.paths = [
      { ...river, id: 'h', points: [{ x: 0, y: 6 }, { x: 5, y: 5.5 }, { x: 12, y: 6.5 }] },
      { ...river, id: 'v', points: [{ x: 6, y: 0 }, { x: 6.5, y: 7 }, { x: 5.5, y: 12 }] },
    ];
    app.renderer.setGridVisible(false);
    app.renderer.viewport.zoom = 1;
    app.renderer.viewport.offset = { x: 0, y: 0 };
    app.refresh();
    await app.renderer.settled();
  });
  const img = png(await prepare(page, { kind: 'image', ppg: 70 }));
  const at = (gx: number, gy: number) => {
    const i = (Math.floor(gy * 70) * img.width + Math.floor(gx * 70)) * 4;
    return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
  };
  // The crossing, the inner corners where the banks meet, banks away from the crossing, and soft edges.
  const spots: [number, number][] = [[6.2, 6.2], [7.5, 7.4], [4.7, 4.6], [2, 7.05], [2, 7.2], [9, 4.6], [7.5, 10], [4.8, 10]];
  const lum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;
  const centre = await pixelAtGrid(page, 6.2, 6.2);
  expect(centre.b, `the crossing is water: ${JSON.stringify(centre)}`).toBeGreaterThan(centre.r + 40);
  let darker = 0;
  for (const [x, y] of spots) {
    const s = await pixelAtGrid(page, x, y), e = at(x, y);
    const ok = Math.abs(s.r - e.r) <= 8 && Math.abs(s.g - e.g) <= 8 && Math.abs(s.b - e.b) <= 8;
    expect(ok, `at ${x},${y}: screen ${JSON.stringify(s)} vs export ${JSON.stringify(e)}`).toBe(true);
    if (lum(s) < 0.85 * lum(centre)) darker++;
  }
  // Some spots are on the bank (darker than the open water).
  expect(darker).toBeGreaterThan(0);
});

/** Mean absolute RGB difference between neighbouring pixels (right and below) over a region of squares. */
function detail(img: ReturnType<typeof png>, ppg: number, gx0: number, gy0: number, gx1: number, gy1: number): number {
  const x0 = Math.round(gx0 * ppg), y0 = Math.round(gy0 * ppg), x1 = Math.round(gx1 * ppg), y1 = Math.round(gy1 * ppg);
  let sum = 0, n = 0;
  for (let y = y0; y < y1 - 1; y++) for (let x = x0; x < x1 - 1; x++) {
    const i = (y * img.width + x) * 4, r = i + 4, d = i + img.width * 4;
    for (let c = 0; c < 3; c++) sum += Math.abs(img.data[i + c] - img.data[r + c]) + Math.abs(img.data[i + c] - img.data[d + c]);
    n += 6;
  }
  return sum / n;
}

test('painted ground and paths keep their full detail when exported at 175 px per square', async ({ page }) => {
  await openApp(page);
  await newMap(page, 8, 6); // starter grass
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.paths = [{ id: 'road', style: 'custom', texture: 'starter:cobblestone', width: 2, edges: 0, bank: false, points: [{ x: 0, y: 4.5 }, { x: 8, y: 4.5 }] }];
    app.refresh();
    await app.renderer.settled();
  });
  const img = png(await prepare(page, { kind: 'image', ppg: 175 }));
  const grass = detail(img, 175, 0.2, 0.2, 7.8, 3.2);
  const road = detail(img, 175, 0.2, 4.0, 7.8, 5.0);
  console.log(`detail at 175 px per square: grass ${grass.toFixed(2)}, cobblestone road ${road.toFixed(2)}`);
  // Sampling the screen's mip level (a blend leaning on the half-size level) gives grass 4.44 and road 4.69;
  // the full-size level gives 6.33 and 5.68. (The source images shrunk with Lanczos measure 6.71 and 5.57.)
  expect(grass, 'grass detail').toBeGreaterThan(5.5);
  expect(road, 'cobblestone road detail').toBeGreaterThan(5.2);
});

test('painted props keep their full detail when exported at 175 px per square', async ({ page }) => {
  await openApp(page);
  await newMap(page, 8, 6);
  await addSolidGrounds(page);
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:grass'; // plain ground: all the detail is the props'
    const kinds = ['tree', 'crate', 'chest', 'statue', 'barrel', 'well'];
    kinds.forEach((k, n) => app.doc.objects.push({
      id: 'p' + n, asset: 'starter:' + k, pos: k === 'tree' ? { x: 1, y: 1 } : { x: 1.5 + n, y: 0.5 }, rotation: 0, scale: 1, flipX: false, z: n,
    }));
    app.refresh();
    await app.renderer.settled();
  });
  await pushForest(page, 'f', 0, 3, 8, 6);
  const img = png(await prepare(page, { kind: 'image', ppg: 175 }));
  const placed = detail(img, 175, 0, 0, 8, 2);
  const forest = detail(img, 175, 0, 3, 8, 6);
  console.log(`detail at 175 px per square: hand-placed props ${placed.toFixed(2)}, forest ${forest.toFixed(2)}`);
  // Drawn with the props' mipmaps, as the screen draws them: 2.93 and 1.96; from the full-size images: 3.46 and 2.33.
  expect(placed, 'hand-placed props').toBeGreaterThan(3.2);
  expect(forest, 'forest').toBeGreaterThan(2.15);
});

test('the export dialog hints about shown roofs', async ({ page }) => {
  await openApp(page);
  await newMap(page, 8, 6);
  const hint = page.locator('dialog p[data-roof-hint]');
  const open = async () => { await menuAction(page, 'export'); await expect(page.locator('dialog select[name="ppg"]')).toBeVisible(); };
  const close = () => page.click('dialog button[data-value="cancel"]');
  // No roofs: no hint.
  await open();
  await expect(hint).toHaveCount(0);
  await close();
  await page.evaluate(() => {
    const app = (window as any).__app, rc = (window as any).__roomCommands;
    const { next } = rc.planRoomChange(app.doc, [{ x: 1, y: 1 }, { x: 2, y: 1 }], 'add', 'thatch');
    app.history.apply(rc.setRooms(next, app.doc.walls));
    app.refresh();
  });
  await open();
  await expect(hint).toHaveText('Roofs are shown. Hide the Roofs layer to export the inside.');
  await close();
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.find((l: any) => l.kind === 'roofs').hidden = true;
    app.refresh();
  });
  await open();
  await expect(hint).toHaveCount(0);
});
