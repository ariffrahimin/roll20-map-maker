import { expect, test, type Page } from '@playwright/test';
import { frames, menuAction, openApp } from './helpers';

const win = (page: Page) => page.locator('dialog.modal');
const field = (page: Page, name: 'width' | 'height') => win(page).locator(`input[name=${name}]`);
const sides = (page: Page) => win(page).locator('[data-size-change]');
const loss = (page: Page) => win(page).locator('[data-size-loss]');
const note = (page: Page) => win(page).locator('[data-size-note]');
const inPanel = (page: Page) => page.locator('aside.properties [data-action="map-size"]');
const size = (page: Page) => page.evaluate(() => { const d = (window as any).__app.doc; return [d.width, d.height]; });
const canUndo = (page: Page) => page.evaluate(() => (window as any).__app.history.canUndo() as boolean);
const objectsAt = (page: Page) => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => [o.pos.x, o.pos.y]));

/** Opens the finished map with this id as a project of its own. */
async function openTemplate(page: Page, id: string): Promise<void> {
  await openApp(page);
  await menuAction(page, 'new-project');
  await win(page).locator('[data-value="ok"]').click();
  await win(page).locator(`[data-template="${id}"]`).click();
  await win(page).locator('[data-value="ok"]').click();
  await expect(win(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

/** Puts trees and lights with their middles at these places on the open map, outside its history. */
async function put(page: Page, trees: [number, number][], lights: [number, number][] = []): Promise<void> {
  await page.evaluate(([trees, lights]) => {
    const app = (window as any).__app;
    trees.forEach(([x, y], z) => app.doc.objects.push({ id: `t${z}`, asset: 'starter:tree', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z }));
    lights.forEach(([x, y], i) => app.doc.lights.push({ id: `l${i}`, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1 }));
    app.refresh();
  }, [trees, lights] as const);
}

test('Enter in the window changes the map and the size in the panel', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  await expect(win(page).locator('h2')).toHaveText('Map size');
  await expect(sides(page)).toHaveText('The size stays as it is.');
  await expect(win(page).getByRole('radio', { name: 'Top left' })).toBeChecked();
  await field(page, 'width').fill('40');
  await field(page, 'height').fill('25');
  await expect(sides(page)).toHaveText('10 squares added on the right, 5 at the bottom.');
  await expect(loss(page)).toHaveText('');
  await expect(note(page)).toHaveText('');
  await field(page, 'height').press('Enter');
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([40, 25]);
  await expect(page.locator('aside.properties')).toContainText('40 × 25 squares');
});

test('Bottom right, from the panel\'s button, adds squares on the left and at the top', async ({ page }) => {
  await openApp(page);
  await put(page, [[2.5, 3.5]]);
  await inPanel(page).click();
  await win(page).getByRole('radio', { name: 'Bottom right' }).check();
  await field(page, 'width').fill('33');
  await field(page, 'height').fill('24');
  await expect(sides(page)).toHaveText('3 squares added on the left, 4 at the top.');
  await win(page).getByRole('button', { name: 'Change size' }).click();
  expect(await size(page)).toEqual([33, 24]);
  expect(await objectsAt(page)).toEqual([[5.5, 7.5]]);
});

test('cutting says what goes, and Undo brings it back in one step', async ({ page }) => {
  await openApp(page);
  await put(page, [[2.5, 3.5], [27.5, 3.5], [28.5, 4.5]], [[29, 10]]);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('25');
  await expect(sides(page)).toHaveText('5 squares cut from the right.');
  await expect(loss(page)).toHaveText('Cuts off 2 objects and 1 light.');
  await win(page).getByRole('radio', { name: 'Top right', exact: true }).check();
  await expect(sides(page)).toHaveText('5 squares cut from the left.');
  await expect(loss(page)).toHaveText('Cuts off 1 object.');
  await win(page).getByRole('radio', { name: 'Top left' }).check();
  await win(page).getByRole('button', { name: 'Change size' }).click();
  expect(await size(page)).toEqual([25, 20]);
  expect(await objectsAt(page)).toEqual([[2.5, 3.5]]);
  await menuAction(page, 'undo');
  expect(await size(page)).toEqual([30, 20]);
  expect(await objectsAt(page)).toEqual([[2.5, 3.5], [27.5, 3.5], [28.5, 4.5]]);
  expect(await canUndo(page)).toBe(false);
  await expect(page.locator('aside.properties')).toContainText('30 × 20 squares');
});

test('0, 101 and 2.5 are refused, and nothing is said about them until they are right', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  const error = win(page).locator('.error');
  for (const wrong of ['0', '101', '2.5', '']) {
    await field(page, 'width').fill(wrong);
    await expect(sides(page)).toHaveText('');
    await expect(note(page)).toHaveText('');
    await field(page, 'width').press('Enter');
    await expect(error).toHaveText('Width and height must be whole numbers from 1 to 100.');
    await expect(win(page)).toBeVisible();
  }
  expect(await size(page)).toEqual([30, 20]);
  await field(page, 'width').fill('100');
  await expect(error).toHaveText('');
  await expect(note(page)).toHaveText('At 175 pixels per square this map is too large to export, and at 140 Roll20 would shrink it. 70 is fine.');
});

test('Esc, Cancel and the same size leave the map and its history alone', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('12');
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await menuAction(page, 'map-size');
  await expect(field(page, 'width')).toHaveValue('30');
  await field(page, 'width').fill('12');
  await win(page).getByRole('button', { name: 'Cancel' }).click();
  await menuAction(page, 'map-size');
  await win(page).getByRole('radio', { name: 'Middle' }).check();
  await win(page).getByRole('button', { name: 'Change size' }).click();
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([30, 20]);
  expect(await canUndo(page)).toBe(false);
});

test('works with the keyboard alone', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-menu="edit"]').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp'); // the last item
  await expect(page.locator('div.menu [data-action="map-size"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field(page, 'width')).toBeFocused();
  await page.keyboard.type('36');
  await page.keyboard.press('Tab');
  await page.keyboard.type('26');
  await page.keyboard.press('Tab');
  const at = (name: string) => win(page).getByRole('radio', { name, exact: true });
  await expect(at('Top left')).toBeFocused();
  // The arrows go the way they point, and stop at the sides.
  for (const [key, name] of [['ArrowDown', 'Left'], ['ArrowRight', 'Middle'], ['ArrowUp', 'Top'], ['ArrowUp', 'Top'], ['ArrowDown', 'Middle'], ['ArrowDown', 'Bottom'], ['ArrowRight', 'Bottom right'], ['ArrowRight', 'Bottom right'], ['ArrowLeft', 'Bottom']] as const) {
    await page.keyboard.press(key);
    await expect(at(name)).toBeFocused();
    await expect(at(name)).toBeChecked();
  }
  const ring = await at('Bottom').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(ring).toBe('solid');
  await expect(sides(page)).toHaveText('3 squares added on the left, 6 at the top, 3 on the right.');
  await page.keyboard.press('Enter');
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([36, 26]);
});

test('the picture shows plain squares at once, then the map, and keeps its place while numbers change', async ({ page }) => {
  await openApp(page);
  const renders = () => page.evaluate(() => (window as any).__renders as number);
  await page.evaluate(() => {
    const extract = (window as any).__app.renderer.pixi.extract, real = extract.canvas.bind(extract);
    (window as any).__renders = 0;
    extract.canvas = (o: unknown) => { (window as any).__renders++; return real(o); };
  });
  /** The colour in the middle of the picture, read in the same breath as the window opens if asked to. */
  const middle = (open = false) => page.evaluate((open) => {
    if (open) document.querySelector<HTMLButtonElement>('aside.properties [data-action="map-size"]')!.click();
    const c = document.querySelector<HTMLCanvasElement>('canvas[data-size-picture]')!;
    return [...c.getContext('2d')!.getImageData(c.width / 2 + 2, c.height / 2 + 2, 1, 1).data].join() + (open ? ` after ${(window as any).__renders}` : '');
  }, open);
  const [plain, drawn] = (await middle(true)).split(' after ');
  expect(plain).toMatch(/,255$/);
  expect(drawn).toBe('0');
  await expect.poll(renders).toBe(1);
  await expect.poll(() => middle()).not.toBe(plain);
  const box = () => win(page).locator('[data-size-picture]').boundingBox();
  const frame = () => win(page).boundingBox();
  const before = [await box(), await frame()];
  for (const w of ['5', '58', '100', '7.5', '30']) {
    await field(page, 'width').fill(w);
    expect([await box(), await frame()], `at ${w}`).toEqual(before);
  }
  expect(await renders()).toBe(1);
  await page.keyboard.press('Escape');
});

test('an unfinished road is finished first, so the window counts it', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="path"]').click();
  const click = async (x: number, y: number) => {
    const at = await page.evaluate(([x, y]) => {
      const { viewport, canvas } = (window as any).__app.renderer, s = viewport.gridToScreen({ x, y }), r = canvas.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }, [x, y]);
    await page.mouse.click(at.x, at.y);
  };
  await click(5, 5);
  await click(25, 5);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('15');
  await expect(loss(page)).toHaveText('Cuts through 1 road or river.');
  await page.keyboard.press('Escape');
});

for (const theme of ['light', 'dark'] as const) {
  test(`fits 1024 × 700 with Large text (${theme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.emulateMedia({ colorScheme: theme });
    await openTemplate(page, 'crossing-inn');
    const picture = async (name: string) => {
      await frames(page);
      await page.screenshot({ path: test.info().outputPath(`${name}-${theme}.png`) });
    };
    const fits = () => win(page).evaluate((d) => {
      const r = d.getBoundingClientRect(), bad: string[] = [];
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push('window');
      if (d.scrollHeight > d.clientHeight || d.scrollWidth > d.clientWidth) bad.push('scrolls');
      return bad;
    });
    for (const text of ['normal', 'large']) {
      await page.evaluate((textSize) => (window as any).__settings.set({ textSize }), text);
      await inPanel(page).click();
      await page.waitForTimeout(1500);
      const [w, h] = await size(page);
      await picture(`same-${text}`);
      await field(page, 'width').fill(String(w + 12));
      await field(page, 'height').fill(String(h + 6));
      await picture(`grow-${text}`);
      expect(await fits()).toEqual([]);
      await win(page).getByRole('radio', { name: 'Middle' }).check();
      await field(page, 'width').fill(String(w - 9));
      await field(page, 'height').fill(String(h - 7));
      await picture(`cut-${text}`);
      expect(await fits()).toEqual([]);
      await field(page, 'width').fill('100');
      await field(page, 'height').fill(String(h - 7));
      await picture(`both-${text}`);
      expect(await fits()).toEqual([]);
      await field(page, 'width').fill('0');
      await field(page, 'width').press('Enter');
      await picture(`wrong-${text}`);
      expect(await fits()).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });
}
