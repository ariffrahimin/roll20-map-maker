import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

const lights = (page: Page) => page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => [l.radius, l.color, l.intensity]));
const steps = (page: Page) => page.evaluate(() => (window as any).__app.history.revision);
const kind = (page: Page, k: string) => page.locator(`aside.properties [data-light-kind="${k}"]`);
const lit = (page: Page) => page.locator('aside.properties [data-light-kind].active').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lightKind));
const radius = (page: Page) => page.locator('aside.properties [data-light-radius]');
async function put(page: Page, x: number, y: number): Promise<void> {
  const p = await page.evaluate(([x, y]) => { const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect(); return [r.left + s.x, r.top + s.y]; }, [x, y]);
  await page.mouse.click(p[0], p[1]);
}
const TORCH = [4, '#ffc27a', 0.5], CANDLE = [2, '#ffd08a', 0.4], MOON = [10, '#a9c4ff', 0.35];

test('the Lights tool shows what the next light will be, and keeps it', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="light"]');
  await expect(page.locator('aside.properties h2', { hasText: 'Next light' })).toBeVisible();
  expect(await lit(page)).toEqual(['torch']);
  await put(page, 3, 3);
  await kind(page, 'candle').click(); // the torch just placed becomes a candle, and so will the next
  expect(await lights(page)).toEqual([CANDLE]);
  await put(page, 6, 3);
  expect(await lights(page)).toEqual([CANDLE, CANDLE]);
  await radius(page).fill('9');
  await radius(page).press('Enter');
  expect(await lit(page)).toEqual([]);
  await put(page, 9, 3);
  expect((await lights(page)).map((l: any) => l[0])).toEqual([2, 9, 9]);
  // Undo takes back the map's lights, not the tool's settings.
  for (let i = 0; i < 2; i++) await page.evaluate(() => (window as any).__app.undo());
  expect(await lights(page)).toEqual([CANDLE, CANDLE]);
  await page.evaluate(() => (window as any).__app.select([]));
  await expect(radius(page)).toHaveValue('9');
  // The next light's own settings make no undo step.
  const before = await steps(page);
  await kind(page, 'moonlight').click();
  expect(await lit(page)).toEqual(['moonlight']);
  expect(await steps(page)).toBe(before);
  await put(page, 9, 6);
  expect((await lights(page)).at(-1)).toEqual(MOON);
});

test('in Select a kind is for the picked lights alone, as one step', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="light"]');
  for (const x of [2, 5, 8]) await put(page, x, 3);
  await page.evaluate(() => { const app = (window as any).__app; app.setTool('select'); app.select(app.doc.lights.map((l: any) => l.id)); });
  expect(await lit(page)).toEqual(['torch']);
  const before = await steps(page);
  await kind(page, 'moonlight').click();
  expect(await lights(page)).toEqual([MOON, MOON, MOON]);
  expect(await steps(page)).toBe(before + 1);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await lights(page)).toEqual([TORCH, TORCH, TORCH]);
  await page.click('[data-tool="light"]');
  await page.evaluate(() => (window as any).__app.select([]));
  expect(await lit(page)).toEqual(['torch']);
});

test('strength and colour of the next light are kept too', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="light"]');
  const strength = page.locator('aside.properties [data-light-strength]'), before = await steps(page);
  await strength.evaluate((e: HTMLInputElement) => { e.value = '0.8'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.locator('aside.properties [data-light-color]').evaluate((e: HTMLInputElement) => { e.value = '#00ff00'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(await lit(page)).toEqual([]);
  expect(await steps(page)).toBe(before);
  await put(page, 4, 4);
  expect(await lights(page)).toEqual([[4, '#00ff00', 0.8]]);
  // One step, with all three.
  await page.evaluate(() => (window as any).__app.undo());
  expect(await page.evaluate(() => { const app = (window as any).__app; return [app.doc.lights.length, app.history.canUndo()]; })).toEqual([0, false]);
});

test('a radius typed without Enter is for the light the next click places', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="light"]');
  await radius(page).fill('9');
  await put(page, 3, 3);
  expect((await lights(page)).map((l: any) => l[0])).toEqual([9]);
  // And one typed for the light just placed is for that one, and the next.
  await radius(page).fill('3');
  await put(page, 9, 6);
  expect((await lights(page)).map((l: any) => l[0])).toEqual([3, 3]);
});

test('the kind a light has already makes no step; mixed strengths can all get the first one\'s', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.click('[data-tool="light"]');
  await put(page, 3, 3);
  const before = await steps(page);
  await kind(page, 'torch').click();
  expect(await steps(page)).toBe(before);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.lights.push({ ...app.doc.lights[0], id: 'other', pos: { x: 8, y: 3 }, intensity: 0.9 }); app.setTool('select'); app.select(app.doc.lights.map((l: any) => l.id)); });
  await page.locator('aside.properties [data-light-strength]').evaluate((e: HTMLInputElement) => { for (const [v, type] of [['0.7', 'input'], ['0.5', 'input'], ['0.5', 'change']]) { e.value = v; e.dispatchEvent(new Event(type, { bubbles: true })); } });
  expect((await lights(page)).map((l: any) => l[2])).toEqual([0.5, 0.5]);
  expect(await steps(page)).toBe(before + 1);
});
