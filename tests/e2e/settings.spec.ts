import { expect, test, type Page } from '@playwright/test';
import { menuAction, openApp } from './helpers';

const change = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => (window as any).__settings.set(p), patch);

test('a grid hidden at start stays a button away', async ({ page }) => {
  await openApp(page);
  await change(page, { gridAtStart: false });
  // It is about the next start; the grid shown now stays.
  await expect(page.locator('[data-action="grid-toggle"]')).toHaveAttribute('aria-pressed', 'true');
  await openApp(page);
  const visible = () => page.evaluate(() => (window as any).__app.renderer.gridVisible);
  expect(await visible()).toBe(false);
  await expect(page.locator('[data-action="grid-toggle"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-action="grid-toggle"]').click();
  expect(await visible()).toBe(true);
});

test('the wheel zooms the other way when reversed, and further when fast', async ({ page }) => {
  await openApp(page);
  await page.mouse.move(700, 450);
  const step = () => page.evaluate(() => {
    const v = (window as any).__app.renderer.viewport, canvas = document.querySelector('main.stage canvas')!;
    const before = v.zoom;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: 700, clientY: 450, bubbles: true, cancelable: true }));
    return v.zoom / before;
  });
  expect(await step()).toBeCloseTo(Math.exp(-0.15), 5);
  await change(page, { wheelReversed: true });
  expect(await step()).toBeCloseTo(Math.exp(0.15), 5);
  await change(page, { wheelReversed: false, wheelSpeed: 'fast' });
  expect(await step()).toBeCloseTo(Math.exp(-0.3), 5);
});

test('the Walls panel says what Alt does, with and without snapping', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="wall"]').click();
  const panel = page.locator('aside.properties');
  await expect(panel).toContainText('Hold Alt to place freely.');
  await change(page, { snap: false });
  await expect(panel).toContainText('Hold Alt to snap to the grid.');
});

test('the export window starts from the settings, and keeps a choice made in it', async ({ page }) => {
  await openApp(page);
  await change(page, { exportKind: 'image', exportPpg: 140, exportFormat: 'webp' });
  const bar = page.locator('.status-ppg');
  await expect(bar).toHaveText('Exports at 140 px a square');
  const dlg = page.locator('dialog.modal');
  const chosen = async () => {
    await menuAction(page, 'export');
    const now = [await dlg.locator('input[name=kind]:checked').inputValue(), await dlg.locator('select[name=ppg]').inputValue(), await dlg.locator('select[name=format]').inputValue()];
    return now;
  };
  expect(await chosen()).toEqual(['image', '140', 'webp']);
  await dlg.locator('select[name=ppg]').selectOption('70');
  const saved = page.waitForEvent('download');
  await dlg.locator('[data-value="ok"]').click();
  await saved;
  // The message that the map was exported.
  await dlg.getByRole('button', { name: 'OK' }).click();
  expect(await chosen()).toEqual(['image', '70', 'webp']);
  await dlg.locator('[data-value="cancel"]').click();
  await change(page, { exportFormat: 'png' });
  expect(await chosen()).toEqual(['image', '140', 'png']);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`large text fits the smallest window (${scheme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);
    const cut = () => page.evaluate(() => {
      const bad: string[] = [];
      for (const b of document.querySelectorAll<HTMLElement>('header.top-bar button, nav.tool-rail button, footer.status-bar button, aside button')) {
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        // A long name in the library ends in "…" by design.
        const clipped = b.scrollWidth > b.clientWidth && getComputedStyle(b).textOverflow !== 'ellipsis';
        if (clipped || r.left < 0 || r.right > innerWidth) bad.push(`${b.className} ${b.textContent}`);
      }
      const bar = document.querySelector('header.top-bar')!, foot = document.querySelector('footer.status-bar')!;
      if (bar.scrollWidth > bar.clientWidth) bad.push('top bar');
      if (foot.scrollWidth > foot.clientWidth) bad.push('status bar');
      if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) bad.push('page');
      return bad;
    });
    const picture = () => page.evaluate(async () => {
      const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', r.data))].join();
    });
    const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('nav.tool-rail button span')!).fontSize));
    const before = await picture(), small = await size();
    const normal: string[][] = [], large: string[][] = [];
    const tools = ['select', 'brush', 'wall', 'room', 'scatter', 'path', 'light'];
    for (const t of tools) { await page.locator(`[data-tool="${t}"]`).click(); normal.push(await cut()); }
    await change(page, { textSize: 'large' });
    expect(await size()).toBeCloseTo(small * 1.15, 1);
    for (const t of tools) { await page.locator(`[data-tool="${t}"]`).click(); large.push(await cut()); }
    expect(normal).toEqual(tools.map(() => []));
    expect(large).toEqual(tools.map(() => []));
    expect(await picture()).toBe(before);
    await page.screenshot({ path: test.info().outputPath('large.png') });
  });
}
