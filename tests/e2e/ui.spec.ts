import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { actionsIdle, openApp, menuAction, openMapSwitcher } from './helpers';

const docSignature = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const d = (window as any).__app.doc;
  let h = 0;
  for (const arr of d.layers[0].ground.weights) for (let i = 0; i < arr.length; i++) h = (h * 31 + arr[i]) | 0;
  return JSON.stringify({ ...d, layers: d.layers.map(({ ground: _g, ...l }: any) => l), ground: { slots: d.layers[0].ground.slots, hash: h } });
});

test('New map dialog creates a map of the chosen size', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.click('[data-action="new"]');
  await page.fill('dialog input[name="name"]', 'Goblin Cave');
  await page.fill('dialog input[name="width"]', '12');
  await page.fill('dialog input[name="height"]', '9');
  await page.click('dialog button[data-value="ok"]');
  const d = await page.evaluate(() => ({ w: (window as any).__app.doc.width, h: (window as any).__app.doc.height, n: (window as any).__app.doc.name }));
  expect(d).toEqual({ w: 12, h: 9, n: 'Goblin Cave' });
  await expect(page).toHaveTitle('Map Maker — Untitled project — Goblin Cave •');
});

test('New map dialog rejects sizes over 100', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.click('[data-action="new"]');
  await page.fill('dialog input[name="width"]', '250');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog .error')).toContainText('100');
  expect(await page.evaluate(() => (window as any).__app.doc.width)).toBe(30);
});

test('Save then Open restores an identical map', async ({ page }, info) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.name = 'Round trip';
    app.doc.layers[0].ground.slots[1] = 'starter:water';
    app.doc.layers[0].ground.weights[0][0] = 0;
    app.doc.layers[0].ground.weights[0][1] = 255;
    app.doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 30, scale: 1.2, flipX: true, z: 1 });
    app.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['door'] });
    app.doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 5, color: '#ff8800', intensity: 0.7 });
    app.refresh();
  });
  const before = await docSignature(page);
  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  expect(download.suggestedFilename()).toBe('Untitled project.mapproject');
  const path = info.outputPath('saved.mapproject');
  await download.saveAs(path);
  await actionsIdle(page);
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => (window as any).__app.setDoc((window as any).__mapDoc.createMap({ width: 5, height: 5 })));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'saved.mapproject', mimeType: 'application/zip', buffer: readFileSync(path) });
  await page.waitForFunction(() => (window as any).__app.doc.name === 'Round trip');
  expect(await docSignature(page)).toBe(before);
});

test('asset panel lists the starter ground textures and props', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="ground"]');
  await expect(page.locator('[data-tab="ground"] .asset-tile')).toHaveCount(12);
  await page.click('[data-tab-button="object"]');
  await expect(page.locator('[data-tab="object"] .asset-tile')).toHaveCount(89);
});

test('clicking a prop enters place mode and a canvas click places it', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="object"]');
  await page.click('[data-tab="object"] .asset-tile[data-asset="starter:barrel"]');
  const s = await page.evaluate(() => {
    const app = (window as any).__app;
    const p = app.renderer.viewport.gridToScreen({ x: 5.5, y: 5.5 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  });
  await page.mouse.click(s.x, s.y);
  const objs = await page.evaluate(() => (window as any).__app.doc.objects);
  expect(objs).toHaveLength(1);
  expect(objs[0].asset).toBe('starter:barrel');
});

test('choosing a ground texture puts it on the map and selects the brush', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="ground"]');
  await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:sand"]');
  const s = await page.evaluate(() => ({ slot: (window as any).__app.doc.layers[0].ground.slots[1], tool: (window as any).__app.activeTool.id, brushSlot: (window as any).__app.tools.brush.slot }));
  expect(s).toEqual({ slot: 'starter:sand', tool: 'brush', brushSlot: 1 });
});

test('toolbar shows the active tool and the window title marks unsaved changes', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await expect(page.locator('[data-tool="wall"]')).toHaveClass(/active/);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.history.apply({ label: 'x', do: () => {}, undo: () => {} });
  });
  await expect(page).toHaveTitle(/•$/);
});

test('the textures on the map are only shown on the Textures tab', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tab-button="ground"]');
  await expect(page.locator('.slots')).toBeVisible();
  await page.click('[data-tab-button="object"]');
  await expect(page.locator('.slots')).toBeHidden();
  await expect(page.locator('aside.library .section-label', { hasText: 'On this map' })).toBeHidden();
});

test('several lights picked: the panel counts them, changes all of them and deletes all, a step each', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app, light = (id: string, x: number, intensity: number) => ({ id, pos: { x, y: 3 }, radius: 5, color: '#ff8800', intensity });
    app.doc.lights.push(light('a', 3, 0.7), light('b', 6, 0.4), light('c', 9, 1), light('other', 12, 0.5));
    app.setTool('select');
    app.select(['a', 'b', 'c']);
  });
  const lights = (key: string) => page.evaluate((key) => (window as any).__app.doc.lights.map((l: any) => l[key]), key);
  const undo = () => page.evaluate(() => { const app = (window as any).__app; app.undo(); return app.history.canUndo(); });
  const panel = page.locator('aside.properties'), section = panel.locator('section', { has: page.getByRole('heading', { name: '3 lights', exact: true }) });
  await expect(section).toHaveCount(1);

  const radius = section.locator('input[type="number"]'), colour = section.locator('input[type="color"]'), intensity = section.locator('input[type="range"]');
  await radius.fill('8');
  await radius.press('Enter');
  expect(await lights('radius')).toEqual([8, 8, 8, 5]);
  expect(await undo()).toBe(false);
  await colour.evaluate((el: HTMLInputElement) => { el.value = '#00ff00'; el.dispatchEvent(new Event('change')); });
  expect(await lights('color')).toEqual(['#00ff00', '#00ff00', '#00ff00', '#ff8800']);
  expect(await undo()).toBe(false);

  /** Moves the slider without letting go, then lets go when `done`; a browser says nothing when it ends where it began. */
  const slide = (to: number, done: boolean) => intensity.evaluate((el: HTMLInputElement, [to, done]) => { el.value = String(to); el.dispatchEvent(new Event('input')); if (done) el.dispatchEvent(new Event('change')); }, [to, done] as const);
  await slide(0.9, false);
  expect(await lights('intensity')).toEqual([0.9, 0.9, 0.9, 0.5]);
  await slide(0.7, false);
  expect(await lights('intensity')).toEqual([0.7, 0.4, 1, 0.5]);
  await slide(0.2, true);
  expect(await lights('intensity')).toEqual([0.2, 0.2, 0.2, 0.5]);
  expect(await undo()).toBe(false);
  expect(await lights('intensity')).toEqual([0.7, 0.4, 1, 0.5]);

  await section.getByRole('button', { name: 'Delete' }).click();
  expect(await lights('id')).toEqual(['other']);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([]);
  expect(await undo()).toBe(false);
  expect(await lights('id')).toEqual(['a', 'b', 'c', 'other']);
  await page.evaluate(() => (window as any).__app.select(['b']));
  await expect(panel.getByRole('heading', { name: 'Light', exact: true })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Delete' }).click();
  expect(await lights('id')).toEqual(['a', 'c', 'other']);
});
