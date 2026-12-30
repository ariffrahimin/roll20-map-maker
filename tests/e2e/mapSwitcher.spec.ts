import { expect, test } from '@playwright/test';
import { openApp, openMapSwitcher } from './helpers';

const switcher = (page: import('@playwright/test').Page) => page.locator('[data-action="maps"]');

test('switcher shows project and map name', async ({ page }) => {
  await openApp(page);
  await expect(switcher(page)).toContainText('Untitled project');
  await expect(switcher(page)).toContainText('Untitled map');
  await expect(page.locator('section.maps-panel')).toHaveCount(0);
});

test('switcher lists maps and opens one', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.locator('section.map-switcher [data-action="new"]').click();
  await page.fill('dialog input[name="name"]', 'Cellar');
  await page.click('dialog button[data-value="ok"]');
  await expect(switcher(page)).toContainText('Cellar');
  await openMapSwitcher(page);
  await expect(page.locator('section.map-switcher li.map')).toHaveCount(2);
  await expect(page.locator('section.map-switcher li.map.active')).toContainText('Cellar');
  await page.locator('section.map-switcher li.map button.map-name').first().click();
  await expect(switcher(page)).toContainText('Untitled map');
  await expect(page.locator('section.map-switcher')).toBeHidden();
});

test('Escape closes the switcher and returns focus', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('section.map-switcher')).toBeHidden();
  await expect(switcher(page)).toBeFocused();
});

test('a click outside closes the switcher', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.locator('footer.status-bar').click();
  await expect(page.locator('section.map-switcher')).toBeHidden();
});

test('map menu still offers rename, duplicate, move, export, delete', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await page.locator('section.map-switcher li.map button.map-menu').click();
  await expect(page.locator('div.menu button')).toHaveText(['Rename', 'Duplicate', 'Floor above', 'Floor below', 'Move up', 'Move down', 'Export as .battlemap…', 'Delete']);
  await page.locator('div.menu button[data-item="Rename"]').click();
  await page.fill('dialog input[name="name"]', 'Tavern');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('section.map-switcher li.map.active')).toContainText('Tavern');
  await expect(switcher(page)).toContainText('Tavern');
});
