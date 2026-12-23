import { expect, test, type Page } from '@playwright/test';
import { openApp, openMapSwitcher } from './helpers';

const openNewMap = async (page: Page) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.click('[data-action="new"]');
  await expect(page.locator('dialog h2')).toHaveText('New map');
};
const doc = (page: Page) => page.evaluate(() => {
  const d = (window as any).__app.doc;
  return { name: d.name, width: d.width, height: d.height, walls: d.walls.length, objects: d.objects.length };
});

test('the New map window offers Blank and the eleven templates, each with a picture', async ({ page }) => {
  await openNewMap(page);
  const cards = page.locator('dialog label.template-card');
  await expect(cards).toHaveCount(12);
  await expect(cards.first()).toHaveAttribute('data-template', 'blank');
  await expect(cards.first().locator('input')).toBeChecked();
  const imgs = page.locator('dialog label.template-card img');
  await expect(imgs).toHaveCount(11);
  await expect.poll(() => imgs.evaluateAll((els) => els.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

test('Create with a template makes that map, named after it, with nothing to undo', async ({ page }) => {
  await openNewMap(page);
  await page.click('dialog label.template-card[data-template="greywatch-keep"]');
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('Greywatch Keep');
  await expect(page.locator('dialog input[name="width"]')).toBeDisabled();
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const made = await doc(page);
  expect(made).toMatchObject({ name: 'Greywatch Keep', width: 32, height: 22 });
  expect(made.walls).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__app.undo());
  expect((await doc(page)).walls).toBe(made.walls);
});

test('a typed name is kept and sizes don\'t apply', async ({ page }) => {
  await openNewMap(page);
  await page.fill('dialog input[name="name"]', 'My Keep');
  await page.fill('dialog input[name="width"]', '0');
  await page.click('dialog label.template-card[data-template="millbrook"]');
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('My Keep');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await doc(page)).toMatchObject({ name: 'My Keep', width: 32, height: 22 });
});

test('Blank still uses the size fields, and switching back to Blank restores its name', async ({ page }) => {
  await openNewMap(page);
  await page.click('dialog label.template-card[data-template="bog-hut"]');
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('Bog Hut');
  await page.click('dialog label.template-card[data-template="blank"]');
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('Untitled map');
  await expect(page.locator('dialog input[name="width"]')).toBeEnabled();
  await page.fill('dialog input[name="width"]', '12');
  await page.fill('dialog input[name="height"]', '9');
  await page.click('dialog button[data-value="ok"]');
  expect(await doc(page)).toMatchObject({ name: 'Untitled map', width: 12, height: 9, objects: 0 });
});
