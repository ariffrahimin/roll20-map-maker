import { expect, test, type Page } from '@playwright/test';
import { menuAction, openApp } from './helpers';

const notice = (page: Page) => page.locator('section.update-notice');
const counts = (page: Page) => page.evaluate(() => {
  const u = (window as any).__updates;
  return { installs: u.installs() as number, relaunches: u.relaunches() as number };
});
const offer = (page: Page, o: { version: string; notes: string; fail?: string; hold?: boolean | 'install' }) =>
  page.evaluate((o) => (window as any).__updates.offer(o), o);

/** Makes an unsaved change: a light from the Lights tool. */
async function editMap(page: Page) {
  await page.keyboard.press('l');
  const p = await page.evaluate(() => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x: 5, y: 5 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => (window as any).__shell.actions.session.dirty)).toBe(true);
}

test('no notice when there is no update', async ({ page }) => {
  await openApp(page);
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});

test('the notice offers the update; What\'s new shows the notes; Later hides it', async ({ page }) => {
  await openApp(page);
  await offer(page, { version: '9.9.9', notes: 'Templates!' });
  await expect(notice(page)).toContainText('Map Maker 9.9.9 is ready.');
  await notice(page).locator('[data-update="notes"]').click();
  await expect(page.locator('dialog[open] h2')).toHaveText('What\'s new in 9.9.9');
  await expect(page.locator('dialog[open]')).toContainText('Templates!');
  await page.click('dialog[open] button[data-value="ok"]');
  await notice(page).locator('[data-update="later"]').click();
  await expect(notice(page)).toHaveCount(0);
});

test('empty notes say so', async ({ page }) => {
  await openApp(page);
  await offer(page, { version: '9.9.9', notes: '' });
  await notice(page).locator('[data-update="notes"]').click();
  await expect(page.locator('dialog[open]')).toContainText('No notes for this version.');
});

test('Update and restart with unsaved changes asks first; Cancel keeps the map', async ({ page }) => {
  await openApp(page);
  await editMap(page);
  await offer(page, { version: '9.9.9', notes: '' });
  await notice(page).locator('[data-update="install"]').click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg.locator('h2')).toHaveText('Unsaved changes');
  for (const label of ['Save and update', 'Update without saving', 'Cancel']) await expect(dlg.getByRole('button', { name: label })).toBeVisible();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  expect(await counts(page)).toEqual({ installs: 0, relaunches: 0 });
  expect(await page.evaluate(() => (window as any).__app.doc.lights.length)).toBe(1);
  await expect(notice(page)).toHaveCount(1);
});

test('Update without saving installs and restarts', async ({ page }) => {
  await openApp(page);
  await editMap(page);
  await offer(page, { version: '9.9.9', notes: '' });
  await notice(page).locator('[data-update="install"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Update without saving' }).click();
  await expect.poll(() => counts(page)).toEqual({ installs: 1, relaunches: 1 });
});

test('a failed update says why and keeps the map', async ({ page }) => {
  await openApp(page);
  await offer(page, { version: '9.9.9', notes: '', fail: 'network down' });
  await notice(page).locator('[data-update="install"]').click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Couldn\'t update');
  await expect(page.locator('dialog[open]')).toContainText('network down');
  await page.click('dialog[open] button[data-value="ok"]');
  expect((await counts(page)).relaunches).toBe(0);
  await expect(notice(page)).toContainText('Map Maker 9.9.9 is ready.');
  await expect(notice(page).locator('[data-update="install"]')).toBeEnabled();
});

test('Check for updates… says the app is up to date', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'check-updates');
  await expect(page.locator('dialog[open]')).toContainText('is the latest version.');
});

test('Update and restart asks about a wall being drawn', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="wall"]');
  for (const [x, y] of [[2, 2], [6, 2]]) {
    const p = await page.evaluate(([x, y]) => {
      const a = (window as any).__app, s = a.renderer.viewport.gridToScreen({ x, y }), r = a.renderer.canvas.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }, [x, y]);
    await page.mouse.click(p.x, p.y);
  }
  await offer(page, { version: '9.9.9', notes: '' });
  await notice(page).locator('[data-update="install"]').click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Unsaved changes');
  expect(await page.evaluate(() => (window as any).__app.doc.walls.length)).toBe(1);
});

test('work done during the download is asked about before the restart: Cancel keeps the notice, Save writes it', async ({ page }) => {
  await openApp(page);
  await offer(page, { version: '9.9.9', notes: '', hold: true });
  const install = notice(page).locator('[data-update="install"]'), dlg = page.locator('dialog[open]');
  await install.click();
  await expect(notice(page)).toContainText('Downloading…');
  // A light, and a name that is still being typed when the download ends.
  await editMap(page);
  await page.click('[data-tool="select"]');
  await page.evaluate(() => (window as any).__app.select([]));
  await page.locator('aside.properties label.field', { hasText: 'Name' }).locator('input').fill('Old mill');
  await page.evaluate(() => (window as any).__updates.release());
  await expect(dlg.locator('h2')).toHaveText('Unsaved changes');
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Old mill');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(notice(page)).toContainText('Map Maker 9.9.9 is ready.');
  expect(await counts(page)).toEqual({ installs: 0, relaunches: 0 });

  await install.click();
  const [download] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Save and update' }).click()]);
  expect(download.suggestedFilename()).toBe('Untitled project.mapproject');
  await expect.poll(() => counts(page)).toEqual({ installs: 1, relaunches: 1 });
  expect(await page.evaluate(() => (window as any).__updates.downloads())).toBe(1);
});

test('work done during the install is asked about before the restart; after Cancel the update waits for the next start', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const p = (window as any).__app.platform;
    p.checkForUpdate = async () => ({ version: '9.9.9', notes: '', download: async () => {}, install: async () => {} });
  });
  await offer(page, { version: '9.9.9', notes: '', hold: 'install' });
  await notice(page).locator('[data-update="install"]').click();
  await expect(notice(page)).toContainText('Installing…');
  await editMap(page);
  await page.evaluate(() => (window as any).__updates.release());
  const dlg = page.locator('dialog[open]');
  await expect(dlg).toContainText('The update is installed. Save your changes before the restart?');
  await expect(dlg.locator('.buttons button')).toHaveText(['Cancel', 'Restart without saving', 'Save and restart']);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  const waits = async () => {
    await expect(notice(page)).toHaveCount(1);
    await expect(notice(page)).toContainText('Map Maker 9.9.9 is installed. It starts the next time you open Map Maker.');
    await expect(notice(page).locator('[data-update="install"]')).toHaveCount(0);
    await notice(page).locator('[data-update="later"]').click();
    await expect(notice(page)).toHaveCount(0);
  };
  // The longest words the notice has: they fit the smallest window with Large text.
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  const card = (await notice(page).boundingBox())!, ok = (await notice(page).locator('[data-update="later"]').boundingBox())!;
  expect(ok.x + ok.width).toBeLessThan(card.x + card.width);
  await waits();
  expect(await counts(page)).toEqual({ installs: 1, relaunches: 0 });
  // The app that runs is still the old one, so a check finds the same update.
  await menuAction(page, 'check-updates');
  await waits();
});

test('Check for updates… says so when neither address answers', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { (window as any).__app.platform.checkForUpdate = async () => { throw new Error('error sending request'); }; });
  await menuAction(page, 'check-updates');
  await expect(page.locator('dialog[open]')).toContainText("Couldn't reach the update service. Check your internet connection, or try again later.");
});
