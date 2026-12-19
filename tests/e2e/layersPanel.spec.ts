import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

const panel = (page: Page) => page.locator('section.layers-panel');
const row = (page: Page, id: string) => page.locator(`li.layer-row[data-layer="${id}"]`);
const rowIds = (page: Page) => page.locator('li.layer-row').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.layer));
const docLayers = (page: Page) => page.evaluate(() => (window as any).__app.doc.layers.map((l: any) => l.id));

async function rowMenu(page: Page, id: string, action: string): Promise<void> {
  await row(page, id).locator('[data-action="layer-menu"]').click();
  await page.locator(`div.menu [data-action="${action}"]`).click();
}

async function addLayer(page: Page, kind: 'paint' | 'object'): Promise<void> {
  await panel(page).locator('[data-action="add-layer"]').click();
  await page.locator(`div.menu [data-action="add-${kind}-layer"]`).click();
}

/** Objects on the bottom object layer at (1.5 + i, 1.5). */
async function addCrates(page: Page, n: number, layer = 'objects'): Promise<void> {
  await page.evaluate(([n, layer]) => {
    const app = (window as any).__app;
    for (let i = 0; i < (n as number); i++) {
      app.doc.objects.push({ id: `c${i}`, asset: 'starter:crate', pos: { x: 1.5 + i, y: 1.5 }, rotation: 0, scale: 1, flipX: false, z: i, layer });
    }
    app.history.apply({ label: 'test', do: () => {}, undo: () => {} });
    app.refresh();
  }, [n, layer]);
}

async function dragOnto(page: Page, from: string, to: string): Promise<void> {
  await page.locator(from).dragTo(page.locator(to));
}

test('lists the starting layers top first', async ({ page }) => {
  await openApp(page);
  await expect(panel(page).locator('h2')).toHaveText('Layers');
  expect(await rowIds(page)).toEqual(['roofs', 'walls', 'lights', 'objects', 'base']);
  await expect(row(page, 'walls').locator('.layer-name')).toHaveText('Walls');
  await expect(row(page, 'base').locator('.layer-name')).toHaveText('Base ground');
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Empty');
  await expect(row(page, 'lights').locator('.layer-summary')).toHaveText('Empty');
  await expect(row(page, 'objects')).toHaveClass(/selected/);
  await expect(row(page, 'objects')).toHaveAttribute('aria-selected', 'true');
});

test('the Roofs row sits on top and has no Delete', async ({ page }) => {
  await openApp(page);
  expect(await rowIds(page)).toEqual(['roofs', 'walls', 'lights', 'objects', 'base']);
  await expect(row(page, 'roofs').locator('.layer-name')).toHaveText('Roofs');
  await expect(row(page, 'roofs').locator('.layer-summary')).toHaveText('Empty');
  await row(page, 'roofs').locator('[data-action="layer-menu"]').click();
  await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
});

test('adds a paint layer above the selected one and selects it', async ({ page }) => {
  await openApp(page);
  await row(page, 'base').click();
  await addLayer(page, 'paint');
  const ids = await docLayers(page);
  expect(ids).toHaveLength(6);
  const added = ids[1];
  await expect(row(page, added).locator('.layer-name')).toHaveText('Paint layer 2');
  await expect(row(page, added)).toHaveClass(/selected/);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
});

test('refuses a ninth paint layer', async ({ page }) => {
  await openApp(page);
  await row(page, 'base').click();
  for (let i = 0; i < 7; i++) await addLayer(page, 'paint');
  await panel(page).locator('[data-action="add-layer"]').click();
  const item = page.locator('div.menu [data-action="add-paint-layer"]');
  await expect(item).toBeDisabled();
  await expect(item).toHaveAttribute('title', 'A map can have at most 8 paint layers.');
});

test('rename by double-click; Escape cancels', async ({ page }) => {
  await openApp(page);
  await row(page, 'objects').locator('.layer-name').dblclick();
  const input = row(page, 'objects').locator('input.layer-name-input');
  await input.fill('Furniture');
  await input.press('Escape');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
  await row(page, 'objects').locator('.layer-name').dblclick();
  await row(page, 'objects').locator('input.layer-name-input').fill('Furniture');
  await row(page, 'objects').locator('input.layer-name-input').press('Enter');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Furniture');
  await page.evaluate(() => (window as any).__app.undo());
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
});

test('blank rename keeps the old name', async ({ page }) => {
  await openApp(page);
  await rowMenu(page, 'objects', 'rename-layer');
  const input = row(page, 'objects').locator('input.layer-name-input');
  await input.fill('   ');
  await input.press('Enter');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
});

test('long names are cut with an ellipsis', async ({ page }) => {
  await openApp(page);
  const before = (await row(page, 'objects').boundingBox())!.height;
  const long = 'The long dark hallway of the abandoned dwarven treasury';
  await row(page, 'objects').locator('.layer-name').dblclick();
  await row(page, 'objects').locator('input.layer-name-input').fill(long);
  await row(page, 'objects').locator('input.layer-name-input').press('Enter');
  const name = row(page, 'objects').locator('.layer-name');
  await expect(name).toHaveAttribute('title', long);
  expect(await name.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect((await row(page, 'objects').boundingBox())!.height).toBe(before);
});

test('eye hides the layer; summary says left out of export', async ({ page }) => {
  await openApp(page);
  const eye = row(page, 'objects').locator('[data-action="toggle-hidden"]');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Hidden · left out of export');
  expect(await page.evaluate(() => (window as any).__app.doc.layers[1].hidden)).toBe(true);
  await eye.click();
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Empty');
});

test('lock blocks painting with a notice', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await row(page, 'base').locator('[data-action="toggle-locked"]').click();
  await expect(row(page, 'base').locator('[data-action="toggle-locked"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => (window as any).__app.setTool('brush'));
  const p = await page.evaluate(() => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x: 3.5, y: 3.5 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => (window as any).__app.notice)).toBe('Base ground is locked');
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(true); // only the lock
});

test('Move up / Move down by menu and by dragging give the same order', async ({ page }) => {
  await openApp(page);
  await rowMenu(page, 'objects', 'move-layer-up');
  expect(await docLayers(page)).toEqual(['base', 'lights', 'objects', 'walls', 'roofs']);
  await rowMenu(page, 'objects', 'move-layer-down');
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  await dragOnto(page, 'li.layer-row[data-layer="objects"]', 'li.layer-row[data-layer="lights"]');
  expect(await docLayers(page)).toEqual(['base', 'lights', 'objects', 'walls', 'roofs']);
  await dragOnto(page, 'li.layer-row[data-layer="objects"]', 'li.layer-row[data-layer="lights"]');
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  // Dropping onto the base row is clamped: the base stays at the bottom.
  await dragOnto(page, 'li.layer-row[data-layer="walls"]', 'li.layer-row[data-layer="base"]');
  expect(await docLayers(page)).toEqual(['base', 'walls', 'objects', 'lights', 'roofs']);
});

test('deleting a layer with contents asks first; undo brings everything back', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2];
  await rowMenu(page, added, 'delete-layer');
  expect(await docLayers(page)).not.toContain(added); // empty: no question
  await page.evaluate(() => (window as any).__app.undo());
  await addCrates(page, 3, added);
  await rowMenu(page, added, 'delete-layer');
  await expect(page.locator('dialog h2')).toHaveText('Delete Object layer 2?');
  await expect(page.locator('dialog')).toContainText('This deletes the layer and the 3 things on it. You can undo this.');
  await page.locator('dialog button[data-value="ok"]').click();
  expect(await docLayers(page)).not.toContain(added);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(0);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await docLayers(page)).toContain(added);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(3);
});

test('base row has no drag, hide or delete', async ({ page }) => {
  await openApp(page);
  await expect(row(page, 'base')).not.toHaveAttribute('draggable', 'true');
  await expect(row(page, 'objects')).toHaveAttribute('draggable', 'true');
  await expect(row(page, 'base').locator('[data-action="toggle-hidden"]')).toBeDisabled();
  await row(page, 'base').locator('[data-action="layer-menu"]').click();
  await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
  await expect(page.locator('div.menu [data-action="move-layer-down"]')).toBeDisabled();
});

test('walls and lights have no delete', async ({ page }) => {
  await openApp(page);
  for (const id of ['walls', 'lights']) {
    await row(page, id).locator('[data-action="layer-menu"]').click();
    await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
    await page.keyboard.press('Escape');
  }
});

test('an open object layer lists its contents with Show N more', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 7);
  const expand = row(page, 'objects').locator('[data-action="expand"]');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  const items = row(page, 'objects').locator('ul.layer-contents li.layer-item');
  await expect(items).toHaveCount(5);
  await expect(items.first()).toContainText('Crate');
  await expect(row(page, 'objects').locator('button.show-more')).toHaveText('Show 2 more');
  await row(page, 'objects').locator('button.show-more').click();
  await expect(items).toHaveCount(7);
});

test('clicking a contents row selects it on the map', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 2);
  await page.evaluate(() => (window as any).__app.setTool('wall'));
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await row(page, 'objects').locator('li.layer-item[data-item="c1"]').click();
  expect(await page.evaluate(() => [...(window as any).__app.selected()])).toEqual(['c1']);
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('select');
  await expect(row(page, 'objects').locator('li.layer-item[data-item="c1"]')).toHaveClass(/selected/);
});

test('selecting an item on the map opens its layer and highlights it', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 2);
  await page.evaluate(() => (window as any).__app.select(['c0']));
  await expect(row(page, 'objects').locator('[data-action="expand"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'objects').locator('li.layer-item[data-item="c0"]')).toHaveClass(/selected/);
});

test('dropping a contents row on another object layer moves it', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2];
  await addCrates(page, 2);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await dragOnto(page, 'li.layer-item[data-item="c1"]', `li.layer-row[data-layer="${added}"] .layer-name`);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.find((o: any) => o.id === 'c1').layer)).toBe(added);
  await expect(row(page, added).locator('.layer-summary')).toHaveText('1 object');
});

for (const scheme of ['light', 'dark'] as const) test(`layout: the right panel fits at 1024×720 (${scheme} theme)`, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.emulateMedia({ colorScheme: scheme });
  await openApp(page);
  await row(page, 'base').click();
  for (let i = 0; i < 4; i++) await addLayer(page, 'paint');
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => [...document.querySelectorAll('aside.panel.properties *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); })
    .map((e) => e.className || e.tagName));
  expect(over).toEqual([]);
  const box = (await panel(page).boundingBox())!;
  const aside = (await page.locator('aside.panel.properties').boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(aside.height * 0.45 + 1);
});
