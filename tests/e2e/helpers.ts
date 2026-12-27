import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';

export type RGB = { r: number; g: number; b: number };

/** Open the app, start a blank one-map project from the start screen and wait until the editor shows. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell, null, { timeout: 30_000 });
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  await page.locator('section.start-screen').waitFor({ state: 'hidden' });
  // Textures load in the background and draw white until they arrive; on a slow machine a test
  // could otherwise read the screen before the grass shows.
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

/** Wait until the running file action (save, open…) has finished. */
export async function actionsIdle(page: Page): Promise<void> {
  await page.evaluate(() => (window as any).__shell.actions.idle());
}

/** Wait for two animation frames so the renderer has drawn the latest state. */
export async function frames(page: Page, n = 3): Promise<void> {
  await page.evaluate((n) => new Promise<void>((res) => {
    let i = 0;
    const step = () => (++i >= n ? res() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), n);
}

/** Colour of the on-screen pixel at a grid position. */
export async function pixelAtGrid(page: Page, gx: number, gy: number): Promise<RGB> {
  await frames(page);
  const pt = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: Math.floor(r.left + s.x), y: Math.floor(r.top + s.y) };
  }, [gx, gy]);
  const buf = await page.screenshot({ clip: { x: pt.x, y: pt.y, width: 1, height: 1 } });
  const png = PNG.sync.read(buf);
  return { r: png.data[0], g: png.data[1], b: png.data[2] };
}

/**
 * Colours of several on-screen pixels at grid positions, from one screenshot. On CI's software
 * renderer every screenshot waits for a frame of several hundred ms, so tests that read many
 * pixels read them in one go.
 */
export async function pixelsAtGrid(page: Page, pts: [number, number][]): Promise<RGB[]> {
  await frames(page);
  const at: { x: number; y: number }[] = await page.evaluate((pts) => {
    const app = (window as any).__app;
    const r = app.renderer.canvas.getBoundingClientRect();
    return pts.map(([x, y]) => {
      const s = app.renderer.viewport.gridToScreen({ x, y });
      return { x: Math.floor(r.left + s.x), y: Math.floor(r.top + s.y) };
    });
  }, pts);
  const x0 = Math.min(...at.map((p) => p.x)), y0 = Math.min(...at.map((p) => p.y));
  const x1 = Math.max(...at.map((p) => p.x)), y1 = Math.max(...at.map((p) => p.y));
  const png = PNG.sync.read(await page.screenshot({ clip: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } }));
  // On a screen of twice the pixels the picture has two for each one on the page.
  const scale = png.width / (x1 - x0 + 1);
  return at.map((p) => {
    const i = ((p.y - y0) * png.width + (p.x - x0)) * scale * 4;
    return { r: png.data[i], g: png.data[i + 1], b: png.data[i + 2] };
  });
}

export const decodePng = (buf: Buffer) => PNG.sync.read(buf);

/** Register a solid-colour 256x256 PNG as a user asset with the given id, inside the page. */
export async function addSolidAsset(page: Page, id: string, color: string): Promise<void> {
  await page.evaluate(async ([id, color]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    (window as any).__app.library.addEmbedded(id, { id, name: id, category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 }, bytes);
  }, [id, color]);
}

/** Like addSolidAsset, but a tileable ground texture (256 px image, 128 px per square). */
export async function addSolidGround(page: Page, id: string, color: string): Promise<void> {
  await page.evaluate(async ([id, color]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    (window as any).__app.library.addEmbedded(id, { id, name: id, category: 'ground', group: '', pxPerSquare: 128, width: 256, height: 256 }, bytes);
  }, [id, color]);
}

/** Solid stand-ins for the starter ground textures, so rendering tests don't depend on the starter art. */
export const SOLID_GROUNDS = { grass: '#2f7d32', dirt: '#8d5a2b', water: '#2b5d8d', cobblestone: '#9e9e9e' } as const;

/** Register `user:grass`, `user:dirt`, `user:water` and `user:cobblestone` as solid ground textures. */
export async function addSolidGrounds(page: Page): Promise<void> {
  for (const [name, color] of Object.entries(SOLID_GROUNDS)) await addSolidGround(page, `user:${name}`, color);
}

/** Put the map's origin at the canvas's top-left with one square = 70 px, and wait for textures. */
export async function resetView(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const app = (window as any).__app;
    app.renderer.viewport.zoom = 1;
    app.renderer.viewport.offset = { x: 0, y: 0 };
    app.renderer.refresh();
    await app.renderer.settled();
  });
  await frames(page);
}

/** Push a forest area painted over squares x0..x1-1, y0..y1-1 (density 1, seed 1) and refresh. */
export async function pushForest(page: Page, id: string, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  await page.evaluate(([id, x0, y0, x1, y1]) => {
    const app = (window as any).__app;
    const doc = app.doc;
    const N = 8; // mask cells per square
    const cols = doc.width * N;
    const mask = new Uint8Array(cols * doc.height * N);
    for (let cy = (y0 as number) * N; cy < (y1 as number) * N; cy++) {
      for (let cx = (x0 as number) * N; cx < (x1 as number) * N; cx++) mask[cy * cols + cx] = 1;
    }
    const picks = [{ asset: 'starter:tree', more: true }, { asset: 'starter:bush', more: false }, { asset: 'starter:rock', more: false }];
    doc.scatter = [...(doc.scatter ?? []), { id, preset: 'forest', picks, density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask }];
    app.refresh();
  }, [id, x0, y0, x1, y1] as const);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

/** Append a path to the map (a new `doc.paths` array), refresh and wait for its texture. */
export async function pushPath(page: Page, path: unknown): Promise<void> {
  await page.evaluate(async (path) => {
    const app = (window as any).__app;
    app.doc.paths = [...(app.doc.paths ?? []), path];
    app.refresh();
    await app.renderer.settled();
  }, path);
  await frames(page);
}

const MENU_OF: Record<string, string> = {
  'new-project': 'file', open: 'file', save: 'file', 'save-as': 'file', export: 'file', projects: 'file', settings: 'file', shortcuts: 'file', 'check-updates': 'file',
  undo: 'edit', redo: 'edit', cut: 'edit', copy: 'edit', paste: 'edit', duplicate: 'edit', 'save-room': 'edit', 'select-all': 'edit', 'map-size': 'edit',
  grid: 'view', fit: 'view', 'zoom-actual': 'view', 'zoom-in': 'view', 'zoom-out': 'view', 'theme-system': 'view', 'theme-light': 'view', 'theme-dark': 'view',
};

/** Open the top-bar menu that holds an action and choose it. */
export async function menuAction(page: Page, action: string): Promise<void> {
  const menu = MENU_OF[action];
  if (!menu) throw new Error(`No menu holds "${action}"`);
  await page.locator(`header.top-bar [data-menu="${menu}"]`).click();
  await page.locator(`div.menu [data-action="${action}"]`).click();
}

/** Open the map switcher in the top bar (if it isn't already) and wait for its panel. */
export async function openMapSwitcher(page: Page): Promise<void> {
  const panel = page.locator('section.map-switcher');
  if (await panel.isVisible()) return;
  await page.locator('[data-action="maps"]').click();
  await panel.waitFor({ state: 'visible' });
}

/** Waits until every settings change so far is written, as before a reload. */
export async function settingsSaved(page: Page): Promise<void> {
  await page.evaluate(() => (window as any).__settings.set({}));
}
