import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, openApp, menuAction, openMapSwitcher } from './helpers';

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function click(page: Page, gx: number, gy: number) {
  const p = await at(page, gx, gy);
  await page.mouse.click(p.x, p.y);
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

test('make a map end to end: paint, place, walls, light, save, reopen, export', async ({ page }, info) => {
  await openApp(page);

  // New 16x12 map
  await openMapSwitcher(page);
  await page.click('[data-action="new"]');
  await page.fill('dialog input[name="name"]', 'Smoke Test');
  await page.fill('dialog input[name="width"]', '16');
  await page.fill('dialog input[name="height"]', '12');
  await page.click('dialog button[data-value="ok"]');

  // Paint two textures
  await page.click('[data-tab-button="ground"]');
  await page.click('[data-slot="1"]');
  await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:flagstone"]');
  await drag(page, [4, 4], [10, 4]);
  await drag(page, [4, 6], [10, 6]);
  await page.click('[data-slot="2"]');
  await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:dirt"]');
  await drag(page, [1, 10], [15, 10]);

  // Place three props
  await page.click('[data-tab-button="object"]');
  for (const [asset, x, y] of [['starter:table', 7, 5], ['starter:chest', 9.5, 3.5], ['starter:barrel', 4.5, 6.5]] as const) {
    await page.click(`[data-tab="object"] .asset-tile[data-asset="${asset}"]`);
    await click(page, x, y);
  }
  await page.keyboard.press('Escape');

  // Room with walls, then a door and a window converted from existing segments
  await page.click('[data-tool="wall"]');
  for (const [x, y] of [[3, 2], [11, 2], [11, 8], [3, 8], [3, 2]]) await click(page, x, y);
  await page.keyboard.press('Enter');
  const split = await page.evaluate(() => (window as any).__app.doc.walls[0].points.length);
  expect(split).toBe(5);
  await page.click('[data-kind="door"]');
  await click(page, 6.5, 8.02);
  await page.click('[data-kind="window"]');
  await click(page, 7.5, 2.02);

  // A light
  await page.click('[data-tool="light"]');
  await click(page, 7, 5);

  const doc = await page.evaluate(() => (window as any).__app.doc);
  expect(doc.objects).toHaveLength(3);
  expect(doc.walls).toHaveLength(1);
  // Door and window each cover one square of their wall; the rest stays wall.
  expect(doc.walls[0].kinds).toEqual(['wall', 'window', 'wall', 'wall', 'wall', 'door', 'wall', 'wall']);
  expect(doc.walls[0].points).toEqual(expect.arrayContaining([{ x: 7, y: 2 }, { x: 8, y: 2 }, { x: 7, y: 8 }, { x: 6, y: 8 }]));
  expect(doc.lights).toHaveLength(1);
  expect(doc.ground.slots.slice(0, 3)).toEqual(['starter:grass', 'starter:flagstone', 'starter:dirt']);

  // Save, then reopen
  const [saved] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  expect(saved.suggestedFilename()).toBe('Untitled project.mapproject');
  const savePath = info.outputPath('smoke.mapproject');
  await saved.saveAs(savePath);
  await actionsIdle(page);
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'smoke.mapproject', mimeType: 'application/zip', buffer: readFileSync(savePath) });
  // The project opens on its first map; New map added "Smoke Test" after it.
  await page.waitForFunction(() => (window as any).__shell.actions.session.maps.length === 2);
  await page.evaluate(() => {
    const s = (window as any).__shell.actions.session;
    s.switchTo(s.maps.find((m: any) => m.name === 'Smoke Test').id);
  });
  await page.waitForFunction(() => (window as any).__app.doc.name === 'Smoke Test');

  // Export for Roll20
  await menuAction(page, 'export');
  const [exported] = await Promise.all([page.waitForEvent('download'), page.click('dialog button[data-value="ok"]')]);
  expect(exported.suggestedFilename()).toBe('Smoke Test.uvtt');
  const u = JSON.parse(readFileSync(await exported.path()!, 'utf8'));
  expect(u.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 16, y: 12 }, pixels_per_grid: 70 });
  expect(u.portals.filter((p: any) => p.closed)).toHaveLength(1);
  expect(u.portals.filter((p: any) => !p.closed)).toHaveLength(1);
  expect(u.lights).toHaveLength(1);
  expect(u.line_of_sight.flat()).toEqual(expect.arrayContaining([{ x: 3, y: 2 }, { x: 11, y: 8 }]));
  const img = Buffer.from(u.image, 'base64');
  expect(img.readUInt32BE(16)).toBe(16 * 70);
  expect(img.readUInt32BE(20)).toBe(12 * 70);
});
