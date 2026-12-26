import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const slots = (page: Page) => page.evaluate(() => [...(window as any).__app.doc.layers[0].ground.slots]);

async function clickMap(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

test('objects tab is the default and places on click', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('aside.library [data-tab-button="object"]')).toHaveClass(/active/);
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await clickMap(page, 5, 5);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('a texture goes into a free slot and arms Paint', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tab-button="ground"]').click();
  await expect(page.locator('aside.library .slots button.slot')).toHaveCount(1);
  await page.locator('aside.library [data-asset="starter:dirt"]').click();
  await expect(page.locator('aside.library .slots button.slot[data-slot="1"]')).toBeVisible();
  expect((await slots(page))[1]).toBe('starter:dirt');
  expect(await page.evaluate(() => [(window as any).__app.activeTool.id, (window as any).__app.tools.brush.slot])).toEqual(['brush', 1]);
  // Choosing a texture already on the map just chooses its slot.
  await page.locator('aside.library [data-asset="starter:grass"]').click();
  expect(await page.evaluate(() => (window as any).__app.tools.brush.slot)).toBe(0);
  expect((await slots(page)).filter(Boolean)).toHaveLength(2);
});

test('ninth texture asks which to replace', async ({ page }) => {
  await openApp(page);
  const ninth = await page.evaluate(() => {
    const app = (window as any).__app;
    const ids = app.library.list('ground').map((m: any) => m.id);
    ids.slice(0, 8).forEach((id: string, i: number) => (app.doc.layers[0].ground.slots[i] = id));
    app.refresh();
    return ids[8];
  });
  const before = await slots(page);
  await page.locator('[data-tab-button="ground"]').click();
  await page.locator(`aside.library [data-asset="${ninth}"]`).click();
  await expect(page.locator('div.menu [data-action^="replace-slot-"]')).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(page.locator('div.menu')).toHaveCount(0);
  expect(await slots(page)).toEqual(before);
  // Choosing one replaces that slot.
  await page.locator(`aside.library [data-asset="${ninth}"]`).click();
  await page.locator('div.menu [data-action="replace-slot-3"]').click();
  expect((await slots(page))[3]).toBe(ninth);
});

test('swap texture replaces everywhere', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[1] = 'starter:dirt';
    app.doc.layers[0].ground.weights[0][1] = 255;
    app.refresh();
  });
  await page.locator('[data-tab-button="ground"]').click();
  await page.locator('aside.library [data-slot-menu="1"]').click();
  await page.locator('div.menu button[data-item="Swap texture…"]').click();
  await page.locator('aside.library .asset-list [data-asset="starter:flagstone"]').click();
  await expect(page.locator('dialog')).toContainText('Everywhere it is painted will change');
  await page.click('dialog button[data-value="ok"]');
  expect((await slots(page))[1]).toBe('starter:flagstone');
  // Undo puts it back.
  await page.evaluate(() => (window as any).__app.undo());
  expect((await slots(page))[1]).toBe('starter:dirt');
});

test('search and source chips filter the tiles; no match says so', async ({ page }) => {
  await openApp(page);
  const tiles = page.locator('aside.library .asset-list:not([hidden]) .asset-tile');
  const all = await tiles.count();
  await page.locator('[data-library-search]').fill('barr');
  await expect(tiles).toHaveCount(1);
  await page.locator('[data-library-search]').fill('zzzz');
  await expect(tiles).toHaveCount(0);
  await expect(page.locator('aside.library p.no-matches')).toBeVisible();
  await page.locator('[data-library-search]').fill('');
  await expect(tiles).toHaveCount(all);
  await expect(page.locator('[data-group-chip=""]')).toHaveClass(/active/);
  await page.locator('[data-group-chip="Starter"]').click();
  // Buildings, dungeon props, furniture and outdoor pieces have their own chips.
  await expect(tiles).toHaveCount(5);
  await page.locator('[data-group-chip="Buildings"]').click();
  await expect(tiles).toHaveCount(9);
  await page.locator('[data-group-chip="Dungeon"]').click();
  await expect(tiles).toHaveCount(19);
  await page.locator('[data-group-chip="Furniture"]').click();
  await expect(tiles).toHaveCount(30);
  await page.locator('[data-group-chip="Outdoors"]').click();
  await expect(tiles).toHaveCount(26);
});

test('Paint shows the textures with the current one marked, Select the objects; other tools leave the tab alone', async ({ page }) => {
  await openApp(page);
  const tab = (t: string) => page.locator(`aside.library [data-tab-button="${t}"]`), search = page.locator('[data-library-search]');
  await tab('ground').click();
  await page.click('aside.library [data-asset="starter:dirt"]');
  await page.click('[data-tool="select"]');
  await search.fill('barr');
  await page.click('[data-tool="wall"]');
  await expect(tab('object')).toHaveClass(/active/);
  await expect(search).toHaveValue('barr');
  await page.click('[data-tool="brush"]');
  await expect(tab('ground')).toHaveClass(/active/);
  await expect(search).toHaveValue('');
  await expect(page.locator('aside.library .asset-tile.active')).toHaveAttribute('data-asset', 'starter:dirt');
  await search.fill('dirt');
  await page.click('[data-tool="room"]');
  await expect(tab('ground')).toHaveClass(/active/);
  await expect(search).toHaveValue('dirt');
  // The tab doesn't change, so what was searched for stays.
  await page.click('[data-tool="brush"]');
  await expect(search).toHaveValue('dirt');
  await search.blur();
  await page.keyboard.press('v');
  await expect(tab('object')).toHaveClass(/active/);
  await expect(search).toHaveValue('');
  // Also when the tool is on already.
  await tab('ground').click();
  await page.keyboard.press('v');
  await expect(tab('object')).toHaveClass(/active/);
  await page.keyboard.press('b');
  await tab('object').click();
  await page.keyboard.press('b');
  await expect(tab('ground')).toHaveClass(/active/);
});

test('an object picked among the search results leaves the search as it was', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('b');
  await page.click('[data-tab-button="object"]');
  await page.locator('[data-library-search]').fill('barr');
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await expect(page.locator('[data-library-search]')).toHaveValue('barr');
  await expect(page.locator('aside.library [data-asset="starter:barrel"]')).toHaveClass(/active/);
});

test('Duplicate, Paste and a click in the Layers panel leave the tab and the search alone while Select is on', async ({ page }) => {
  await openApp(page);
  const search = page.locator('[data-library-search]'), texturesStay = async () => {
    await expect(page.locator('aside.library [data-tab-button="ground"]')).toHaveClass(/active/);
    await expect(search).toHaveValue('sto');
  };
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await clickMap(page, 5, 5);
  await page.locator('[data-tab-button="ground"]').click();
  await search.fill('sto');
  await search.blur();
  await page.keyboard.press('Control+d');
  await texturesStay();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await texturesStay();
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(3);
  await page.evaluate(() => (window as any).__app.select([]));
  const items = page.locator('li.layer-item'), expand = page.locator('li.layer-row[data-layer="objects"] [data-action="expand"]');
  if ((await expand.getAttribute('aria-expanded')) === 'false') await expand.click();
  await items.first().click();
  expect(await page.evaluate(() => (window as any).__app.selected().length)).toBe(1);
  await texturesStay();
});
