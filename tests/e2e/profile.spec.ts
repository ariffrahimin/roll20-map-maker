import { expect, test, type Page } from '@playwright/test';
import { AccountSite, openEditor, putProject } from './accountSite';

const circle = (page: Page, name = 'Mira') => page.locator('nav.tool-rail').getByRole('button', { name: `${name}, your account`, exact: true });
const profile = (page: Page) => page.getByRole('dialog', { name: 'Profile' });
const top = (page: Page) => page.locator('dialog[open]').last();
const openProfile = async (page: Page, name = 'Mira') => { await circle(page, name).click(); await page.getByRole('menuitem', { name: 'Profile' }).click(); await expect(profile(page)).toBeVisible(); };
const put = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app;
  app.history.apply({ label: 'Place', do: (d: any) => void (d.objects = [...d.objects, { id: 'a', asset: 'starter:crate', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 }]), undo: () => {} });
  app.select(['a']);
});
const things = (page: Page) => page.evaluate(() => (window as any).__app.doc.objects.length);
const keys = (page: Page) => page.evaluate(() => new Promise<string[]>((done) => {
  const req = indexedDB.open('map-maker', 1);
  req.onsuccess = () => { const all = req.result.transaction('kv').objectStore('kv').getAllKeys(); all.onsuccess = () => { req.result.close(); done(all.result.map(String).filter((k) => k.startsWith('account:'))); }; };
}));

test('shows the person over the map', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  for (let i = 0; i < 3; i++) putProject(site, `P${i}`, Date.now());
  await put(page);
  await openProfile(page);
  await expect(profile(page).getByRole('heading', { level: 2 })).toHaveText('Mira');
  await expect(profile(page)).toContainText('Here since January 2027');
  await expect(profile(page)).toContainText('3 of 10');
  await expect(profile(page)).toContainText(/ of 100 MB/);
  await expect(profile(page).locator('[data-login=google]')).toContainText('In use');
  await expect(profile(page).locator('[data-login=discord]')).toContainText('A second way keeps your maps safe if you lose the first.');
  await profile(page).getByRole('button', { name: 'Done' }).click();
  await expect(profile(page)).toHaveCount(0);
  expect(await things(page)).toBe(1);
  await expect(circle(page)).toBeFocused();
});

test('a new name is everywhere at once', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const other = await context.newPage();
  await openEditor(other, site);
  await openProfile(page);
  const change = async (name: string, button = 'Save') => {
    await profile(page).getByRole('button', { name: 'Change name…' }).click();
    await top(page).getByLabel('Name').fill(name);
    await top(page).getByRole('button', { name: button }).click();
  };
  await change('', 'Save');
  await change('Tom', 'Cancel');
  expect(site.calls.filter((c) => c.method === 'PATCH')).toEqual([]);
  await change(' Ash  of Vale ');
  await expect(profile(page).getByRole('heading', { level: 2 })).toHaveText('Ash of Vale');
  await expect(circle(other, 'Ash of Vale')).toBeVisible();
  site.offline = true;
  await change('Tom');
  await expect(top(page)).toContainText("The website can't be reached.");
  await top(page).getByRole('button', { name: 'OK' }).click();
  await expect(profile(page).getByRole('heading', { level: 2 })).toHaveText('Ash of Vale');
  await page.keyboard.press('Escape');
  await expect(circle(page, 'Ash of Vale').locator('.face')).toHaveText('A');
});

test('a second login, without leaving the map', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await context.route('**/api/login/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Discord</title>' }));
  await openProfile(page);
  const opened = page.waitForEvent('popup');
  await profile(page).getByRole('button', { name: 'Add Discord' }).click();
  const login = await opened;
  await login.waitForLoadState();
  expect(new URL(login.url()).pathname + new URL(login.url()).search).toBe('/api/login/discord?to=add-window&for=acc-mira');
  site.me.logins = ['google', 'discord'];
  await login.evaluate(() => new BroadcastChannel('map-maker').postMessage('login'));
  await expect(profile(page).locator('[data-login=discord]')).toContainText('In use');
  await expect(profile(page)).not.toContainText('A second way');
});

test('log out everywhere asks first', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await openProfile(page);
  const sent = page.waitForRequest('**/api/my/logout');
  await profile(page).getByRole('button', { name: 'Log out everywhere' }).click();
  await expect(top(page)).toContainText('This logs you out on every computer and browser, this one too.');
  await top(page).getByRole('button', { name: 'Log out everywhere' }).click();
  expect((await sent).postData()).toBe('{"everywhere":true}');
  await page.waitForURL('**/login/');
});

test('deleting needs the name, and then nothing is left in any window', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const other = await context.newPage();
  await openEditor(other, site);
  await put(other);
  await put(page);
  await openProfile(page);
  await profile(page).getByRole('button', { name: 'Delete my account…' }).click();
  for (const word of ['projects', 'pictures', 'saved rooms', 'logins']) await expect(top(page)).toContainText(word);
  const sure = top(page).getByRole('button', { name: 'Delete for good' });
  await expect(sure).toBeDisabled();
  await top(page).getByLabel('Type your name').fill('mira');
  await expect(sure).toBeDisabled();
  await top(page).getByLabel('Type your name').fill('Mira ');
  await sure.click();
  await page.waitForURL('**/login/');
  await other.waitForURL('**/login/');
  expect([site.gone, site.projects.size]).toEqual([true, 0]);
  await expect.poll(() => keys(page)).toEqual([]);
});

test('another account deleted in this browser leaves this work alone', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.someone = { id: 'acc-tom', name: 'Tom' };
  await put(page);
  const tab = await context.newPage();
  await site.serve(tab);
  await tab.goto('/account/');
  await tab.evaluate(() => { const w = new BroadcastChannel('map-maker'); w.postMessage({ deleted: 'acc-tom' }); w.postMessage('logout'); });
  await expect.poll(async () => (await keys(page)).filter((k) => k.includes('copy:')).length).toBe(1);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
  await expect(page).not.toHaveURL(/login/);
});

test('a refused deletion says so in its own words', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await openProfile(page);
  site.on = (method, path) => (method === 'DELETE' && path === 'account' ? 'bad' : null);
  await profile(page).getByRole('button', { name: 'Delete my account…' }).click();
  await top(page).getByLabel('Type your name').fill('Mira');
  await top(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(top(page)).toContainText("Nothing was deleted: the website didn't accept the name.");
});

test('deleting while not online deletes nothing', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page);
  await openProfile(page);
  site.offline = true;
  await profile(page).getByRole('button', { name: 'Delete my account…' }).click();
  await top(page).getByLabel('Type your name').fill('Mira');
  await top(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(top(page)).toContainText("The website can't be reached.");
  await top(page).getByRole('button', { name: 'OK' }).click();
  site.offline = false;
  await page.keyboard.press('Escape');
  await page.clock.fastForward(40_000);
  await expect(page.locator('[data-save-status]')).toHaveText('Saved');
  expect(site.maps()[0].objects).toHaveLength(1);
});

test('a name changed elsewhere in the meantime', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await openProfile(page);
  await profile(page).getByRole('button', { name: 'Delete my account…' }).click();
  site.me.name = 'Ash';
  await top(page).getByLabel('Type your name').fill('Mira');
  await top(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(top(page)).toContainText('Your name is Ash now.');
  await top(page).getByRole('button', { name: 'OK' }).click();
  await expect(profile(page).getByRole('heading', { level: 2 })).toHaveText('Ash');
  expect(site.gone).toBe(false);
});

test('the keys of the editor rest', async ({ page }) => {
  await openEditor(page, new AccountSite());
  await put(page);
  const tool = () => page.evaluate(() => (window as any).__app.activeTool.id), before = await tool();
  await openProfile(page);
  for (const k of ['b', 'Delete', 'Control+z']) await page.keyboard.press(k);
  expect([await things(page), await tool()]).toEqual([1, before]);
  await page.keyboard.press('Escape');
  await expect(profile(page)).toHaveCount(0);
  await expect(circle(page)).toBeFocused();
});

test('with large text in a low window everything can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openEditor(page, new AccountSite());
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  await openProfile(page);
  const done = profile(page).getByRole('button', { name: 'Done' });
  await done.scrollIntoViewIfNeeded();
  await expect(done).toBeInViewport({ ratio: 1 });
  expect(await profile(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
