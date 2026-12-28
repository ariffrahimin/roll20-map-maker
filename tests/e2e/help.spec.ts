import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const SITE = 'https://map-maker-site.pages.dev/';
const helpMenu = async (page: Page) => {
  await page.locator('header.top-bar [data-menu="help"]').click();
  return page.getByRole('menuitem');
};
const version = JSON.parse(await (await import('node:fs/promises')).readFile('package.json', 'utf8')).version as string;

test('Help has the guide, what is new and the report page, each in a tab of its own', async ({ page, context }) => {
  await context.route(`${SITE}**`, (r) => r.fulfill({ contentType: 'text/html', body: '<title>The website</title>' }));
  await openApp(page);
  await expect(page.locator('header.top-bar [data-menu]')).toHaveText(['File', 'Edit', 'View', 'Help']);
  await expect(await helpMenu(page)).toHaveText(['How to use Map Maker', "What's new", 'Report something…']);
  await page.keyboard.press('Escape');
  const system = await page.evaluate(() => ((window as any).__app.platform.isMac ? 'Mac' : 'Windows'));
  for (const [name, address] of [['How to use Map Maker', 'guide/'], ["What's new", 'changelog/'], ['Report something…', `report/?version=${version}&system=${system}`]]) {
    await helpMenu(page);
    const [tab] = await Promise.all([context.waitForEvent('page'), page.getByRole('menuitem', { name }).click()]);
    await tab.waitForLoadState();
    expect(tab.url()).toBe(SITE + address);
    // The site can't reach back into the app.
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await tab.close();
  }
  await page.locator('header.top-bar [data-menu="file"]').click();
  await expect(page.getByRole('menuitem', { name: 'Check for updates…' })).toBeVisible();
});

test('when no browser opens, the address to type is shown', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { (window as any).__app.platform.openWeb = () => Promise.reject('no browser'); });
  await helpMenu(page);
  await page.getByRole('menuitem', { name: 'Report something…' }).click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog.locator('h2')).toHaveText("Couldn't open your browser");
  await expect(dialog).toContainText('map-maker-site.pages.dev/report/');
  await expect(dialog).not.toContainText('version=');
});
