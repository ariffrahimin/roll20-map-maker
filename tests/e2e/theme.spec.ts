import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

/** Whether a bundled font face of `family` has really loaded (fonts.check alone is true for undeclared fonts). */
const loaded = (page: Page, font: string, family: string) => page.evaluate(async ([font, family]) => {
  await document.fonts.load(font);
  return [...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.status === 'loaded');
}, [font, family]);

test('light theme uses the bundled journal fonts and colours', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Source Sans 3');
  expect(await loaded(page, 'italic 600 20px "EB Garamond"', 'EB Garamond')).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panel').trim())).toBe('#f6efdf');
});

test('dark theme follows the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('IBM Plex Sans');
});

test('fonts load with the internet blocked', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  expect(await loaded(page, '600 12px "IBM Plex Sans Condensed"', 'IBM Plex Sans Condensed')).toBe(true);
});
