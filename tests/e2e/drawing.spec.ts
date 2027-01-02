import { expect, test, type Page } from '@playwright/test';
import { AccountSite, openEditor, putProject } from './accountSite';
import { openApp } from './helpers';

/** The browser hands out lost drawing contexts for as long as `window.__lost` says, as Safari's engine can right after a reload. */
const loseContexts = (page: Page, ms: number) => page.addInitScript((ms) => {
  const w = window as any, make = HTMLCanvasElement.prototype.getContext as any, until = performance.now() + ms;
  w.__handedOut = 0;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
    const gl = make.call(this, kind, ...more);
    if (kind.startsWith('webgl') && performance.now() < until) {
      w.__handedOut++;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return gl;
  } as any;
}, ms);

test('the editor waits for a browser that can’t draw yet', async ({ page }) => {
  await loseContexts(page, 1500);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  expect(await page.evaluate(() => (window as any).__handedOut)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  // And it draws: the grass of a new map is there.
  expect(await page.evaluate(() => (window as any).__app.renderer.framesDrawn)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__app.renderer.app.renderer.gl.isContextLost())).toBe(false);
});

test('a browser that can’t draw at all is told of, with a way to try again', async ({ page }) => {
  await loseContexts(page, 1e9);
  await page.goto('/');
  await expect(page.locator('.gate')).toContainText("Map Maker can't draw right now.", { timeout: 15_000 });
  await expect(page.locator('#app > *')).toHaveCount(1);
  expect((await page.locator('.gate').boundingBox())!.width).toBe(page.viewportSize()!.width);
  const again = page.waitForEvent('framenavigated');
  await page.getByRole('button', { name: 'Try again' }).click();
  await again;
  await expect(page.locator('.gate')).toContainText("Map Maker can't draw right now.", { timeout: 15_000 });
});

test('My maps comes up after a reload that began without drawing', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now());
  await openEditor(page, site, { project: false });
  await loseContexts(page, 1500);
  await page.reload();
  await page.clock.resume().catch(() => {});
  await expect(page.getByRole('button', { name: 'Open Keep', exact: true })).toBeVisible({ timeout: 15_000 });
});

for (const [what, missing] of [['WebGL', ['webgl', 'webgl2']], ['its second version', ['webgl2']]] as const) {
  test(`a browser without ${what} is no place for the editor: the ground would not show`, async ({ page }) => {
    await page.addInitScript((missing) => {
      const make = HTMLCanvasElement.prototype.getContext as any;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) { return missing.includes(kind) ? null : make.call(this, kind, ...more); } as any;
    }, missing as readonly string[]);
    await page.goto('/');
    await expect(page.locator('.gate')).toContainText("Map Maker can't draw right now.", { timeout: 15_000 });
  });
}
