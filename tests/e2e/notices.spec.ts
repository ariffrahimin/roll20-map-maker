import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

const bar = (page: Page) => page.locator('.map-notice');
const text = (page: Page) => page.locator('.map-notice .notice-text');
const open = (page: Page) => page.locator('.map-notice [data-open-layer]');
const says = (page: Page, t: string, blocked?: string) => page.evaluate(([t, b]) => (window as any).__app.notify(t, b), [t, blocked] as const);
const layer = (page: Page, id: string) => page.evaluate((id) => { const { locked, hidden } = (window as any).__app.doc.layers.find((l: any) => l.id === id); return { locked: !!locked, hidden: !!hidden }; }, id);
const set = (page: Page, id: string, how: 'Locked' | 'Hidden') => page.evaluate(([id, how]) => { const w = window as any; w.__app.history.apply(w.__layerCommands[`setLayer${how}`](id, true)); }, [id, how]);
const steps = (page: Page) => page.evaluate(() => (window as any).__app.history.revision);
async function at(page: Page, x: number, y: number) {
  return page.evaluate(([x, y]) => { const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
}
async function click(page: Page, x: number, y: number) {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
}
const painted = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => { const { doc } = (window as any).__app; return doc.layers[0].ground.weights[0][((y * 16 + 8) * doc.width * 16 + x * 16 + 8) * 4 + 1]; }, [x, y]);
/** Paint with the second texture of the base layer. */
const paint = (page: Page) => page.evaluate(() => { const app = (window as any).__app; app.doc.layers[0].ground.slots[1] = 'starter:dirt'; app.setTool('brush'); app.tools.brush.slot = 1; app.refresh(); });

test('a locked layer says so over the map, and Unlock opens it in one step', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await set(page, 'base', 'Locked');
  await paint(page);
  await click(page, 3.5, 3.5);
  await expect(text(page)).toHaveText('Base ground is locked');
  await expect(open(page)).toHaveText('Unlock');
  const map = (await page.locator('main.stage').boundingBox())!, b = (await bar(page).boundingBox())!;
  expect(Math.abs(b.x + b.width / 2 - map.x - map.width / 2)).toBeLessThan(2);
  expect([b.y > map.y + map.height / 2, b.y + b.height < map.y + map.height]).toEqual([true, true]);
  const before = await steps(page);
  await open(page).click();
  expect([await layer(page, 'base'), await steps(page)]).toEqual([{ locked: false, hidden: false }, before + 1]);
  await expect(text(page)).toHaveText('');
  await click(page, 3.5, 3.5);
  expect(await painted(page, 3, 3)).toBeGreaterThan(200);
});

test('a hidden layer gets Show; the button goes when the layer is open, and the message when the map is another', async ({ page }) => {
  await openApp(page);
  await set(page, 'roofs', 'Hidden');
  await says(page, 'Roofs is hidden', 'roofs');
  await expect(open(page)).toHaveText('Show');
  await page.evaluate(() => (window as any).__app.undo());
  await expect(open(page)).toBeHidden();
  await page.evaluate(() => (window as any).__app.redo());
  await expect(open(page)).toBeVisible();
  await open(page).click();
  expect(await layer(page, 'roofs')).toEqual({ locked: false, hidden: false });
  await set(page, 'walls', 'Locked');
  await says(page, 'Walls is locked', 'walls');
  await expect(open(page)).toBeVisible();
  await page.evaluate(() => { const w = window as any; w.__app.setDoc(w.__mapDoc.createMap({ width: 10, height: 10 })); });
  await expect(text(page)).toHaveText('');
  await expect(open(page)).toBeHidden();
});

test('a click through the message reaches the map; a new message has its own time', async ({ page }) => {
  await page.clock.install();
  await openApp(page);
  await resetView(page);
  await paint(page);
  await says(page, 'Saved');
  const b = (await text(page).boundingBox())!;
  const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const g = await page.evaluate(({ x, y }) => { const { renderer } = (window as any).__app, r = renderer.canvas.getBoundingClientRect(), q = renderer.viewport.screenToGrid({ x: x - r.left, y: y - r.top }); return { x: Math.floor(q.x), y: Math.floor(q.y) }; }, p);
  await page.mouse.click(p.x, p.y);
  expect(await painted(page, g.x, g.y)).toBeGreaterThan(200);
  await page.clock.runFor(4000);
  await says(page, 'Saved');
  await page.clock.runFor(4000);
  await expect(text(page)).toHaveText('Saved');
  await page.clock.runFor(1500);
  await expect(text(page)).toHaveText('');
});

test('clicking on something locked with Select says which layer', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' }); app.refresh(); });
  await set(page, 'objects', 'Locked');
  await click(page, 8.5, 4.5);
  await expect(text(page)).toHaveText('');
  await click(page, 4.5, 4.5);
  await expect(text(page)).toHaveText('Objects is locked');
  await open(page).click();
  await click(page, 4.5, 4.5);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['c']);
});

test('the longest message is there in full in a small window with large text', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await openApp(page);
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  await set(page, 'roofs', 'Hidden');
  await says(page, 'Roofs is hidden. What is on Upper floor furniture, Trees and hedges and Lights stayed where it was.', 'roofs');
  const map = (await page.locator('main.stage').boundingBox())!, b = (await bar(page).boundingBox())!, t = (await text(page).boundingBox())!, o = (await open(page).boundingBox())!;
  expect([b.x >= map.x + 15, b.x + b.width <= map.x + map.width - 15, b.y + b.height <= map.y + map.height]).toEqual([true, true, true]);
  expect([t.x + t.width <= o.x, o.x + o.width <= b.x + b.width, t.height <= b.height]).toEqual([true, true, true]);
  expect(await text(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline')).toBe(true);
});

test('Show brings the layer back on the map', async ({ page }) => {
  await openApp(page);
  const seen = (id: string) => page.evaluate(async (id) => {
    const { renderer } = (window as any).__app, canvas = renderer.canvas;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    renderer.app.render();
    const s = renderer.viewport.gridToScreen(id === 'top' ? { x: 3.5, y: 3.5 } : { x: 8.5, y: 3.5 }), gl = renderer.pixi.gl as WebGL2RenderingContext, k = canvas.width / canvas.clientWidth, px = new Uint8Array(4);
    gl.readPixels(Math.round(s.x * k), canvas.height - Math.round(s.y * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [...px].join();
  }, id);
  await page.evaluate(async () => {
    const w = window as any, app = w.__app;
    app.doc.lights.push({ id: 'l', pos: { x: 8.5, y: 3.5 }, radius: 3, color: '#ff0000', intensity: 1 });
    app.refresh();
    await app.renderer.settled();
  });
  await resetView(page);
  const lit = await seen('lights');
  await set(page, 'lights', 'Hidden');
  await page.evaluate(() => (window as any).__app.refresh());
  const dark = await seen('lights');
  expect(dark).not.toBe(lit);
  await says(page, 'Lights is hidden', 'lights');
  await open(page).click();
  expect(await seen('lights')).toBe(lit);
});

test('a message and the card of an update leave each other in sight', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__updates.offer({ version: '9.9.9', notes: '' }));
  await set(page, 'walls', 'Locked');
  await says(page, 'Walls is locked', 'walls');
  const card = page.locator('section.update-notice');
  await expect(card).toBeVisible();
  const gap = async () => { const c = (await card.boundingBox())!, b = (await bar(page).boundingBox())!; return c.y - b.y - b.height; };
  await expect.poll(gap).toBeGreaterThanOrEqual(6);
  await open(page).click();
  expect((await layer(page, 'walls')).locked).toBe(false);
  // Without the card, the message is where it was.
  await card.locator('[data-update="later"]').click();
  await says(page, 'Copied');
  const low = async () => { const m = (await page.locator('main.stage').boundingBox())!, b = (await bar(page).boundingBox())!; return Math.round(m.y + m.height - b.y - b.height); };
  await expect.poll(low).toBe(16);
});
