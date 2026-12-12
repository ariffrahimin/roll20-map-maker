import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';

export type RGB = { r: number; g: number; b: number };

/** Open the app and wait until window.__app is ready. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app?.ready === true, null, { timeout: 30_000 });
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

export const decodePng = (buf: Buffer) => PNG.sync.read(buf);
