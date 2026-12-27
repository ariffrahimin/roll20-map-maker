import { expect, test } from '@playwright/test';
import { actionsIdle, menuAction, openApp, openMapSwitcher } from './helpers';

test('menus hold the file actions with their shortcuts', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-menu="file"]').click();
  for (const a of ['new-project', 'open', 'save', 'save-as', 'export', 'projects']) await expect(page.locator(`div.menu [data-action="${a}"]`)).toBeVisible();
  await expect(page.locator('div.menu [data-action="save"]')).toContainText(/S/);
  await expect(page.locator('div.menu [data-action="save"] .hint')).toHaveText(/Ctrl\+S|⌘S/);
});

test('view menu switches theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await menuAction(page, 'theme-light');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  await page.locator('[data-menu="view"]').click();
  await expect(page.locator('div.menu [data-action="theme-light"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('div.menu [data-action="theme-system"]')).toHaveAttribute('aria-checked', 'false');
});

test('view menu shows and hides the grid', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'grid');
  expect(await page.evaluate(() => (window as any).__app.renderer.gridVisible)).toBe(false);
  await expect(page.locator('[data-action="grid-toggle"]')).not.toHaveClass(/active/);
  await page.locator('[data-menu="view"]').click();
  await expect(page.locator('div.menu [data-action="grid"]')).toHaveAttribute('aria-checked', 'false');
});

test('tool rail selects tools and shows labels', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="wall"]').click();
  await expect(page.locator('[data-tool="wall"]')).toHaveClass(/active/);
  await expect(page.locator('[data-tool="wall"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-tool="wall"]')).toContainText('Walls');
  await expect(page.locator('[data-tool="wall"]')).toHaveAttribute('title', /\(W\)/);
});

test('status bar shows the map size, export size and zoom', async ({ page }) => {
  await openApp(page);
  const bar = page.locator('footer.status-bar');
  await expect(bar).toContainText('squares');
  await expect(bar).toContainText('70 px a square');
  const before = await page.locator('[data-zoom]').textContent();
  await page.locator('[data-action="zoom-in"]').click();
  const after = await page.locator('[data-zoom]').textContent();
  expect(after).not.toBe(before);
  expect(after).toMatch(/^\d+%$/);
});

test('save status follows unsaved changes', async ({ page }) => {
  await openApp(page);
  const status = page.locator('[data-save-status]');
  await expect(status).toHaveText('All changes saved');
  await page.evaluate(() => (window as any).__app.history.markUnsaved());
  await expect(status).toHaveText('Unsaved changes');
  await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  await actionsIdle(page);
  await expect(status).toHaveText('All changes saved');
});

test('undo and redo work from the top bar and the Edit menu', async ({ page }) => {
  await openApp(page);
  const lights = () => page.evaluate(() => (window as any).__app.doc.lights.length);
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.history.apply({ label: 'add light', do: (d: any) => d.lights.push({ id: 'L', pos: { x: 3, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 }), undo: (d: any) => d.lights.pop() });
  });
  expect(await lights()).toBe(1);
  await page.locator('[data-action="undo-button"]').click();
  expect(await lights()).toBe(0);
  await menuAction(page, 'redo');
  expect(await lights()).toBe(1);
  await menuAction(page, 'undo');
  await page.locator('[data-action="redo-button"]').click();
  expect(await lights()).toBe(1);
});

test('small window keeps export visible', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await openApp(page);
  await openMapSwitcher(page);
  await page.locator('section.map-switcher [data-action="rename-project"]').click();
  await page.locator('dialog input[name="name"]').fill('A'.repeat(80));
  await page.locator('dialog button[data-value="ok"]').click();
  const box = await page.locator('[data-action="export-button"]').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(1024);
});

for (const scheme of ['light', 'dark'] as const) test(`small window keeps the zoom buttons inside the status bar (${scheme} theme)`, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.emulateMedia({ colorScheme: scheme });
  await openApp(page);
  await page.evaluate(() => document.fonts.ready);
  const bar = (await page.locator('footer.status-bar').boundingBox())!;
  for (const a of ['zoom-out', 'zoom-in']) {
    const b = (await page.locator(`[data-action="${a}"]`).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(bar.x);
    expect(b.x + b.width).toBeLessThanOrEqual(bar.x + bar.width);
  }
});

test('clicking an open menu\'s button closes it; another menu button switches to that menu', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-menu="file"]').click();
  await expect(page.locator('div.menu')).toHaveCount(1);
  await page.locator('[data-menu="file"]').click();
  await expect(page.locator('div.menu')).toHaveCount(0);
  await page.locator('[data-menu="file"]').click();
  await page.locator('[data-menu="edit"]').click();
  await expect(page.locator('div.menu [data-action="undo"]')).toBeVisible();
  await expect(page.locator('div.menu')).toHaveCount(1);
});

test('the status bar shows what fits, whole, and leaves out the rest', async ({ page }) => {
  await openApp(page);
  const facts = page.locator('.status-facts');
  const seen = (sel: string) => facts.evaluate((box, sel) => { const b = box.getBoundingClientRect(), e = box.querySelector(sel)!.getBoundingClientRect(); return e.bottom <= b.bottom + 1 && e.right <= b.right + 1 ? 'whole' : e.top >= b.bottom - 1 ? 'out' : 'cut'; }, sel);
  await page.setViewportSize({ width: 1366, height: 768 });
  expect([await seen('.status-size'), await seen('.status-ppg')]).toEqual(['whole', 'whole']);
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  expect([await seen('.status-size'), await seen('.status-ppg')]).toEqual(['whole', 'out']);
});
