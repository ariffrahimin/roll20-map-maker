import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGround, decodePng, frames, openApp, pushForest } from './helpers';

/** Screen and export pixels per square in these tests. */
const PX = 175;
/** A blue no starter prop contains, so a pixel of plain or shadowed ground is easy to tell from a prop. */
const GROUND = { r: 0x40, g: 0x80, b: 0xff };

type Img = { width: number; height: number; data: Buffer | Uint8Array };
type RGB = { r: number; g: number; b: number };

const px = (img: Img, x: number, y: number): RGB => {
  const i = (y * img.width + x) * 4;
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
};
/** Ground, shadowed or not: blue well above red and green. */
const groundLike = (c: RGB) => c.b > c.r + 60 && c.b > c.g + 30;
const near = (a: RGB, b: RGB, tol = 8) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
/**
 * Shadowed ground: the ground colour darkened (black over it), clearly but not to black. A prop's
 * soft edge over the ground mixes in its own colour, which this doesn't match.
 */
const shadowed = (c: RGB) => {
  const k = c.b / GROUND.b;
  return k > 0.2 && k < 0.85 && near(c, { r: GROUND.r * k, g: GROUND.g * k, b: c.b }, 5);
};

/** A `w`×`h` map of solid blue ground, no grid or borders, viewed at PX px per square from its top-left corner. */
async function setup(page: Page, w: number, h: number): Promise<void> {
  await openApp(page);
  await page.evaluate(([w, h]) => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: w, height: h }));
    app.renderer.setGridVisible(false);
  }, [w, h]);
  await addSolidGround(page, 'user:blue', `rgb(${GROUND.r},${GROUND.g},${GROUND.b})`);
  await page.evaluate((zoom) => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[0] = 'user:blue';
    app.doc.layers[0].ground.borders = false;
    app.renderer.viewport.zoom = zoom;
    app.renderer.viewport.offset = { x: 0, y: 0 };
    app.refresh();
  }, PX / 70);
}

/** Place objects (asset, position, rotation, flip) and wait for their textures and shadows. */
async function place(page: Page, objs: { asset: string; x: number; y: number; rotation?: number; flipX?: boolean }[]): Promise<void> {
  await page.evaluate(async (objs) => {
    const app = (window as any).__app;
    objs.forEach((o, i) => app.doc.objects.push({ id: `o${i}`, asset: o.asset, pos: { x: o.x, y: o.y }, rotation: o.rotation ?? 0, scale: 1, flipX: o.flipX ?? false, z: i }));
    app.refresh();
    await app.renderer.settled();
  }, objs);
}

/** Screenshot of the map's top-left `w`×`h` squares: pixel (x, y) is map point (x, y) / PX. */
async function shot(page: Page, w: number, h: number): Promise<Img> {
  await page.evaluate(() => (window as any).__app.renderer.settled());
  await frames(page);
  const r = await page.evaluate(() => {
    const b = (window as any).__app.renderer.canvas.getBoundingClientRect();
    return { x: b.left, y: b.top };
  });
  return decodePng(await page.screenshot({ clip: { x: r.x, y: r.y, width: w * PX, height: h * PX } }));
}

/**
 * From a prop's centre (squares), walk right, down, left and up to the first ground-coloured pixel:
 * the colour 4 px further on, just beyond the prop's edge.
 */
function beyondEdges(img: Img, gx: number, gy: number): Record<'right' | 'down' | 'left' | 'up', RGB> {
  const cx = Math.round(gx * PX), cy = Math.round(gy * PX);
  const walk = (dx: number, dy: number) => {
    let x = cx, y = cy;
    while (!groundLike(px(img, x, y))) {
      x += dx;
      y += dy;
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) throw new Error(`no ground beside the prop at ${gx},${gy}`);
    }
    return px(img, x + 4 * dx, y + 4 * dy);
  };
  return { right: walk(1, 0), down: walk(0, 1), left: walk(-1, 0), up: walk(0, -1) };
}

function expectShadowDownRight(img: Img, gx: number, gy: number, label: string): void {
  const e = beyondEdges(img, gx, gy);
  const show = JSON.stringify(e);
  expect(shadowed(e.right), `${label}: right of it is shadowed ${show}`).toBe(true);
  expect(shadowed(e.down), `${label}: below it is shadowed ${show}`).toBe(true);
  expect(near(e.left, GROUND), `${label}: left of it is plain ground ${show}`).toBe(true);
  expect(near(e.up, GROUND), `${label}: above it is plain ground ${show}`).toBe(true);
}

test("a starter prop casts a shadow down-right, an imported one doesn't", async ({ page }) => {
  await setup(page, 5, 3);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await place(page, [{ asset: 'starter:crate', x: 1.5, y: 1.5 }, { asset: 'user:red', x: 3.5, y: 1.5 }]);
  const img = await shot(page, 5, 3);
  expect(near(px(img, 20, 20), GROUND), `the ground is solid ${JSON.stringify(px(img, 20, 20))}`).toBe(true);
  expectShadowDownRight(img, 1.5, 1.5, 'crate');
  const red = beyondEdges(img, 3.5, 1.5);
  for (const [side, c] of Object.entries(red)) expect(near(c, GROUND), `imported prop, ${side}: ${JSON.stringify(c)}`).toBe(true);
});

test("a rotated prop's shadow still falls down-right", async ({ page }) => {
  await setup(page, 5, 3);
  await place(page, [{ asset: 'starter:crate', x: 1.5, y: 1.5, rotation: 90 }, { asset: 'starter:crate', x: 3.5, y: 1.5, rotation: 270 }]);
  const img = await shot(page, 5, 3);
  expectShadowDownRight(img, 1.5, 1.5, 'crate at 90°');
  expectShadowDownRight(img, 3.5, 1.5, 'crate at 270°');
});

test('export shadows match the screen', async ({ page }) => {
  await setup(page, 5, 3);
  // Hand-placed props at odd angles, some flipped, and a scatter forest (random angles and flips).
  await place(page, [
    { asset: 'starter:tree', x: 1.1, y: 1.1, rotation: 30, flipX: true },
    { asset: 'starter:bush', x: 0.6, y: 2.4, rotation: 200 },
    { asset: 'starter:rock', x: 2.3, y: 2.4, rotation: 270, flipX: true },
    { asset: 'starter:table', x: 2.3, y: 0.6, rotation: 90, flipX: true },
  ]);
  await pushForest(page, 'f', 3, 0, 5, 3);
  const screen = await shot(page, 5, 3);
  const base64: string = await page.evaluate(async (ppg) => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', format: 'png', ppg });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  }, PX);
  const out = decodePng(Buffer.from(base64, 'base64'));
  expect([out.width, out.height]).toEqual([5 * PX, 3 * PX]);
  // Every shadowed ground pixel of either image is the same colour in the other, within the
  // tolerance of "export matches the screen at a crossing". Pixels within PROP_EDGE px of a prop
  // in either image are skipped: export draws props at full detail while the screen draws them
  // mipmapped, so prop outlines differ by a pixel or two.
  const PROP_EDGE = 2;
  const nearProp = new Uint8Array(out.width * out.height);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      if (groundLike(px(screen, x, y)) && groundLike(px(out, x, y))) continue;
      for (let dy = -PROP_EDGE; dy <= PROP_EDGE; dy++) {
        for (let dx = -PROP_EDGE; dx <= PROP_EDGE; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < out.width && ny < out.height) nearProp[ny * out.width + nx] = 1;
        }
      }
    }
  }
  let shadows = 0, scatterShadows = 0;
  const bad: string[] = [];
  for (const [a, b, name] of [[screen, out, 'screen'], [out, screen, 'export']] as const) {
    for (let y = 0; y < a.height; y++) {
      for (let x = 0; x < a.width; x++) {
        const c = px(a, x, y);
        if (!shadowed(c) || nearProp[y * a.width + x]) continue;
        shadows++;
        if (x >= 3 * PX) scatterShadows++;
        const d = px(b, x, y);
        if (!near(c, d) && bad.length < 10) bad.push(`${name} ${x},${y}: ${JSON.stringify(c)} vs ${JSON.stringify(d)}`);
      }
    }
  }
  expect(shadows, 'shadows are drawn').toBeGreaterThan(2000);
  expect(scatterShadows, 'scatter props cast shadows').toBeGreaterThan(200);
  expect(bad, 'shadow pixels that differ').toEqual([]);
});
