import { expect, test, type Page } from '@playwright/test';
import { AccountSite, openEditor, putProject } from './accountSite';

const rail = (page: Page) => page.locator('nav.tool-rail');
const circle = (page: Page, name = 'Mira') => rail(page).getByRole('button', { name: `${name}, your account`, exact: true });
const menu = (page: Page) => page.getByRole('menu');
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name, exact: true });
const dialog = (page: Page) => page.locator('dialog[open]').last();
const status = (page: Page) => page.locator('[data-save-status]');
const tool = (page: Page) => page.evaluate(() => (window as any).__app.activeTool.id);
const put = (page: Page, id: string) => page.evaluate((id) => {
  const app = (window as any).__app;
  app.history.apply({ label: 'Place', do: (d: any) => void (d.objects = [...d.objects, { id, asset: 'starter:crate', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 }]), undo: (d: any) => void (d.objects = d.objects.filter((o: any) => o.id !== id)) });
  app.refresh();
}, id);
const keys = (page: Page) => page.evaluate(() => new Promise<string[]>((done) => {
  const req = indexedDB.open('map-maker', 1);
  req.onsuccess = () => { const all = req.result.transaction('kv').objectStore('kv').getAllKeys(); all.onsuccess = () => { req.result.close(); done(all.result.map(String).filter((k) => k.startsWith('account:'))); }; };
}));
const logOut = async (page: Page) => { await circle(page).click(); await item(page, 'Log out').click(); };
const say = (page: Page, word: string) => page.evaluate((w) => { const c = new BroadcastChannel('map-maker'); c.postMessage(w); c.close(); }, word);

test('the circle tells whose account it is, and its menu has everything', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  for (let i = 0; i < 3; i++) putProject(site, `P${i}`, Date.now());
  await expect(circle(page)).toHaveText('MMira');
  await circle(page).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Profile', 'My maps', 'Settings…', 'How to use Cartogrim', 'Report something…', 'Log out']);
  await expect(menu(page)).toContainText('Mira 3 of 10 projects · ');
  await expect(menu(page)).toHaveAccessibleName(/^Mira 3 of 10 projects · .* of 100 MB$/);
  putProject(site, 'One more', Date.now());
  await say(page, 'person');
  await expect(menu(page)).toContainText('4 of 10 projects');
  const box = (await menu(page).boundingBox())!, at = (await circle(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(at.x + at.width);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await circle(page).click();
  await expect(menu(page)).toHaveCount(0);

  await circle(page).click();
  await item(page, 'Settings…').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('Escape');
  const guide = page.waitForEvent('popup');
  await circle(page).click();
  await item(page, 'How to use Cartogrim').click();
  expect(new URL((await guide).url()).pathname).toBe('/guide/');
  await circle(page).click();
  await item(page, 'My maps').click();
  await expect(page.getByRole('region', { name: 'My maps' })).toBeVisible();
});

test('by keyboard', async ({ page }) => {
  await openEditor(page, new AccountSite());
  const before = await tool(page);
  await rail(page).getByRole('button', { name: /^(Show|Hide)? ?grid/i }).focus();
  await page.keyboard.press('Tab');
  await expect(circle(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(item(page, 'Profile')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item(page, 'Log out')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(circle(page)).toBeFocused();
  expect(await tool(page)).toBe(before);
});

for (const [name, letter] of [['👩‍🚀 Ada', '👩‍🚀'], ['Aleksandra '.repeat(7) + 'Ilu', 'A'], ['<img src=x onerror=boom()>', '<']]) {
  test(`any name: ${name}`, async ({ page }) => {
    const site = new AccountSite();
    site.me.name = name;
    await openEditor(page, site);
    await expect(circle(page, name)).toHaveAttribute('title', name);
    await expect(circle(page, name).locator('.face')).toHaveText(letter);
    const inside = await rail(page).evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(inside).toBe(true);
    await circle(page, name).click();
    await expect(menu(page)).toContainText(name.trim());
    expect((await menu(page).boundingBox())!.width).toBeLessThan(300);
    expect(await page.locator('img[src="x"]').count()).toBe(0);
  });
}

test('a login that ended', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await site.serve(context);
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Saved');
  site.someone = null;
  await circle(page).click();
  const out = rail(page).getByRole('button', { name: 'Log in', exact: true });
  await expect(out).toBeVisible();
  await page.keyboard.press('Escape');
  const opened = page.waitForEvent('popup');
  await out.click();
  const login = await opened;
  expect(new URL(login.url()).pathname + new URL(login.url()).search).toBe('/login/?to=window');
  site.someone = undefined;
  await login.waitForLoadState();
  await say(login, 'login');
  await expect(circle(page)).toBeVisible();
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('the circle stays the same person when somebody else logs in', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.someone = { id: 'acc-tom', name: 'Tom' };
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(dialog(page)).toContainText("This project is Mira's");
  await expect(circle(page)).toHaveCount(1);
});

for (const [width, height] of [[1440, 900], [1366, 625], [1280, 585], [1024, 700]]) for (const text of ['normal', 'large'])
  test(`fits at ${width} × ${height} with ${text} text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openEditor(page, new AccountSite());
    await page.evaluate((t) => (window as any).__settings.set({ textSize: t }), text);
    await expect.poll(() => rail(page).evaluate((el) => {
      const tools = el.querySelector('.rail-tools')!, me = el.querySelector('.rail-person')!.getBoundingClientRect(), all = [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
      return { scrolls: tools.scrollHeight > tools.clientHeight, inside: me.bottom <= innerHeight && me.top >= tools.getBoundingClientRect().bottom, tall: all.every((r) => r.height >= 24) };
    })).toEqual({ scrolls: false, inside: true, tall: true });
    await expect(rail(page).getByRole('button', { name: 'Walls' })).toBeVisible();
  });

test('lower still, the tools scroll and the circle stays', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openEditor(page, new AccountSite());
  await expect(circle(page)).toBeInViewport({ ratio: 1 });
  const last = rail(page).getByRole('button', { name: /grid/i });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
});

test('logging out with a wall half drawn', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await page.keyboard.press('w');
  const at = (x: number, y: number) => page.evaluate(([x, y]) => { const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
  for (const [x, y] of [[3, 3], [7, 3]]) { const p = await at(x, y); await page.mouse.click(p.x, p.y); }
  expect(await page.evaluate(() => (window as any).__app.doc.walls.length)).toBe(0);
  await logOut(page);
  await page.waitForURL('**/login/');
  expect((site.maps()[0] as any).walls).toHaveLength(1);
  expect(await keys(page)).toEqual([]);
});

test('logging out while not online asks, and changes nothing when it fails', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.offline = true;
  await put(page, 'a');
  await logOut(page);
  await expect(dialog(page)).toContainText('Some of your work is only on this computer. Logging out deletes it here.');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await logOut(page);
  await dialog(page).getByRole('button', { name: 'Log out' }).click();
  await expect(dialog(page)).toContainText("The website can't be reached.");
  await dialog(page).getByRole('button', { name: 'OK' }).click();
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
  expect((await keys(page)).some((k) => k.includes('copy:'))).toBe(true);
  site.offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveText('Saved');
});

test('nothing can be painted while logging out is on its way', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'a');
  let on!: () => void;
  const held = new Promise<void>((r) => (on = r));
  site.on = async (_, path) => { if (path === 'logout') await held; return null; };
  await logOut(page);
  const busy = page.getByRole('dialog', { name: 'Logging out…' });
  await expect(busy).toBeVisible();
  await expect.poll(() => site.calls.some((c) => c.path === 'logout')).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(busy).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
  on();
  await page.waitForURL('**/login/');
  expect(site.maps()[0].objects).toHaveLength(1);
});

test('a name that is still being typed is there after logging out', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await page.keyboard.press('n');
  const box = (await page.locator('main.stage canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type('The Crypt');
  await logOut(page);
  await page.waitForURL('**/login/');
  expect(site.maps()[0].names?.items.map((n) => n.text)).toEqual(['The Crypt']);
});

test('logging out takes another window along, its map saved', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const other = await context.newPage();
  await openEditor(other, site);
  await put(other, 'b');
  await other.clock.fastForward(11_000);
  await expect(status(other)).toHaveText('Saved');
  await logOut(page);
  await page.waitForURL('**/login/');
  await other.waitForURL('**/login/');
  expect(site.living()).toHaveLength(1);
});
