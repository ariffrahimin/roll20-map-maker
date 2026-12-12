import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const app = (page: Page) => page.evaluate(() => {
  const a = (window as any).__app;
  return { walls: a.doc.walls.length, lights: a.doc.lights.map((l: any) => l.intensity), dirty: a.history.dirty };
});

async function clickGrid(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const a = (window as any).__app;
    const s = a.renderer.viewport.gridToScreen({ x, y });
    const r = a.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

test('undo while drawing a wall only cancels that wall', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="wall"]');
  await clickGrid(page, 2, 2);
  await clickGrid(page, 6, 2);
  await page.keyboard.press('Enter');
  await clickGrid(page, 2, 5);
  await clickGrid(page, 6, 5);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).walls).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).walls).toBe(0);
});

test('changing light intensity is undoable and marks the map unsaved', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.lights.push({ id: 'L', pos: { x: 3, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    a.setTool('light');
    a.select(['L']);
  });
  expect((await app(page)).dirty).toBe(false);
  const slider = page.locator('.properties input[type="range"]');
  await slider.fill('0.3');
  expect(await app(page)).toMatchObject({ lights: [0.3], dirty: true });
  await page.keyboard.press('ControlOrMeta+z');
  expect(await app(page)).toMatchObject({ lights: [0.8], dirty: false });
});

test('a restored autosave stays unsaved after undo', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const a = (window as any).__app;
    a.setDoc((window as any).__mapDoc.createMap({ name: 'Recovered', width: 5, height: 5 }));
    const { saveProject } = (window as any).__project;
    await a.platform.appDataWrite('autosave.battlemap', saveProject(a.doc, new Map()));
  });
  await page.reload();
  await page.click('dialog button[data-value="ok"]');
  await page.waitForFunction(() => (window as any).__app?.doc.name === 'Recovered');
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).dirty).toBe(true);
});
