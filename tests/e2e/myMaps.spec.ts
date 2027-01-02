import { devices, expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { AccountSite, openEditor, putProject } from './accountSite';
import { SMALL } from './packSite';

const status = (page: Page) => page.locator('[data-save-status]');
const dialog = (page: Page) => page.locator('dialog[open]');
const maps = (page: Page) => page.getByRole('region', { name: 'My maps' });
const me = (page: Page) => maps(page).getByRole('button', { name: 'Mira, your account' });
const card = (page: Page, name: string) => maps(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: `Open ${name}`, exact: true }) });
const open = (page: Page, name: string) => card(page, name).getByRole('button', { name: `Open ${name}`, exact: true });
const names = (page: Page) => maps(page).locator('[data-maps] .map-name');
const choose = async (page: Page, name: string, item: string) => {
  await card(page, name).getByRole('button', { name: `More for ${name}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};
const put = (page: Page, id: string, asset = 'starter:crate', x = 5) => page.evaluate(([id, asset, x]) => {
  const app = (window as any).__app;
  app.history.apply({ label: 'Place', do: (d: any) => void (d.objects = [...d.objects, { id, asset, pos: { x, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 }]), undo: (d: any) => void (d.objects = d.objects.filter((o: any) => o.id !== id)) });
  app.refresh();
}, [id, asset, x] as const);
const keys = (page: Page) => page.evaluate(() => new Promise<string[]>((done) => {
  const req = indexedDB.open('map-maker', 1);
  req.onsuccess = () => { const all = req.result.transaction('kv').objectStore('kv').getAllKeys(); all.onsuccess = () => { req.result.close(); done(all.result.map(String)); }; };
}));
const settled = (page: Page) => page.evaluate(() => (window as any).__app.renderer.settled());
const packArt = 'pack:' + JSON.parse(strFromU8(unzipSync(SMALL)['pack.json'])).id;
const DAY = 86_400_000;

test('a map made in one browser opens in another', async ({ page, browser }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const own = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d')!;
    g.fillStyle = '#d02090'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#20d0a0'; g.fillRect(0, 0, 32, 32);
    const bytes = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!)))).arrayBuffer());
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await (window as any).__app.library.addEmbeddedIfReadable(`user:${hash}`, { id: `user:${hash}`, name: 'owl.png', category: 'object', group: '', pxPerSquare: 64, width: 64, height: 64 }, bytes);
    return `user:${hash}`;
  });
  const pack = `${packArt}:test-tree`;
  expect(await page.evaluate(async (id) => { const { packs } = (window as any).__app; await packs.look(); return packs.download(id); }, packArt.slice(5))).toBe('done');
  await put(page, 'own', own, 4);
  await put(page, 'pack', pack, 8);
  await settled(page);
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  const shot = (p: Page) => p.evaluate(async () => { const app = (window as any).__app; app.fitMap(); await app.renderer.settled(); }).then(() => p.locator('main.stage canvas').screenshot());
  const here = await shot(page);

  const there = await (await browser.newContext()).newPage();
  await openEditor(there, site, { project: false });
  await expect(names(there)).toHaveText(['Untitled project']);
  await open(there, 'Untitled project').click();
  await expect(maps(there)).toBeHidden();
  await settled(there);
  expect(await keys(there)).toContain(`pack-${packArt.slice(5)}.zip`);
  expect((await shot(there)).equals(here)).toBe(true);
  await expect(status(there)).toHaveText('Saved');
  await there.clock.fastForward(60_000);
  expect(site.saves()).toEqual(['ok']);
  await there.context().close();
});

test('the list: newest first, with when and how many', async ({ page }) => {
  const site = new AccountSite(), now = new Date(2027, 0, 20, 21, 30).getTime();
  site.now = () => now;
  putProject(site, 'Stillfjord', new Date(2027, 0, 20, 21, 4).getTime(), 2);
  putProject(site, 'Old keep', new Date(2026, 11, 3).getTime());
  putProject(site, 'Curse night', new Date(2027, 0, 19, 20, 0).getTime(), 5);
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveText(['Stillfjord', 'Curse night', 'Old keep']);
  await expect(card(page, 'Stillfjord')).toContainText('2 maps');
  await expect(card(page, 'Stillfjord')).toContainText('today 21:04');
  await expect(card(page, 'Curse night')).toContainText('yesterday 20:00');
  await expect(card(page, 'Old keep')).toContainText('1 map');
  await expect(card(page, 'Old keep')).toContainText('3 December 2026');
  await expect(maps(page)).toContainText(/3 of 10 projects · 0(\.\d)? of 100 MB/);
});

test('rename, duplicate, download, delete, bring back, delete for good', async ({ page }) => {
  const site = new AccountSite(), id = putProject(site, 'Keep', Date.now() - DAY);
  await openEditor(page, site, { project: false });
  await choose(page, 'Keep', 'Rename…');
  await dialog(page).locator('input').fill('Castle');
  await page.keyboard.press('Enter');
  await expect(names(page)).toHaveText(['Castle']);
  expect(site.projects.get(id)!.name).toBe('Castle');

  await choose(page, 'Castle', 'Duplicate');
  await expect(names(page)).toHaveText(['Castle (copy)', 'Castle']);
  const copy = site.living().find((p) => p.id !== id)!;
  expect(copy.file.equals(site.projects.get(id)!.file)).toBe(true);

  const download = page.waitForEvent('download');
  await choose(page, 'Castle', 'Download a copy');
  const file = await download, parts: Buffer[] = [];
  for await (const c of await file.createReadStream()) parts.push(c as Buffer);
  expect([file.suggestedFilename(), JSON.parse(strFromU8(unzipSync(new Uint8Array(Buffer.concat(parts)))['project.json'])).name]).toEqual(['Castle.mapproject', 'Castle']);

  await choose(page, 'Castle', 'Delete');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(site.projects.get(id)!.deleted).toBe(null);
  await choose(page, 'Castle', 'Delete');
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(names(page)).toHaveText(['Castle (copy)']);
  const gone = maps(page).locator('details');
  await gone.locator('summary').click();
  await expect(gone).toContainText('30 days left');
  await gone.getByRole('button', { name: 'Bring back Castle' }).click();
  await expect(names(page)).toHaveCount(2);
  await expect(gone).toBeHidden();
  await choose(page, 'Castle', 'Delete');
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await maps(page).locator('summary').click();
  await gone.getByRole('button', { name: 'Delete Castle for good' }).click();
  await dialog(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(gone).toBeHidden();
  expect([...site.projects.keys()]).toEqual([copy.id]);
  // The editor opens the one that was renamed and copied under its new name.
  await open(page, 'Castle (copy)').click();
  await expect(page).toHaveTitle(/— Castle \(copy\) —/);
});

test('a window that closes while My maps looks for copies', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'a');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  site.offline = true;
  await put(page, 'b');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toContainText('kept on this computer');
  const lock = await page.evaluate(() => navigator.locks.query().then((l) => l.held![0].name!));
  await page.close();
  site.offline = false;
  const other = await context.newPage();
  await site.serve(other);
  // Open at the first question, gone at the next.
  await other.addInitScript((name) => {
    const ask = navigator.locks.query.bind(navigator.locks);
    let times = 0;
    navigator.locks.query = async () => { const l = await ask(); return times++ ? l : { ...l, held: [...l.held!, { name, mode: 'exclusive', clientId: '' }] }; };
  }, lock);
  await other.goto('/editor/');
  await expect(other.getByRole('button', { name: 'Go on with it' })).toBeVisible();
});

test('the list comes before the art', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now());
  await site.serve(page);
  // A line so slow that no picture has come yet.
  const asked: string[] = [];
  page.on('request', (r) => { const path = new URL(r.url()).pathname; if (/\/api\/my\/projects$|\.webp$/.test(path)) asked.push(path); });
  await page.route('**/*.webp', () => {});
  await page.goto('/editor/');
  await expect(names(page)).toHaveText(['Keep']);
  expect(asked[0]).toBe('/api/my/projects');
  expect(site.calls.filter((c) => c.path === 'projects')).toHaveLength(1);
});

test('a fresh list that comes in the middle of a click takes nothing away from it', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Crypt', site.now() - DAY);
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveText(['Crypt']);
  // As when the GM comes back to this tab, while another window has made one.
  const comes = async (name: string) => {
    putProject(site, name, site.now());
    await Promise.all([page.waitForResponse('**/api/my/projects'), page.waitForResponse('**/api/my/account'), page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))]);
    await page.waitForTimeout(300);
  };
  const box = (await open(page, 'Crypt').boundingBox())!;
  // Pressed, and let go somewhere else: nothing opens, and the list is the fresh one then.
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await comes('Glade');
  await expect(names(page)).toHaveText(['Crypt']);
  await page.mouse.move(3, 3);
  await page.mouse.up();
  await expect(names(page)).toHaveText(['Glade', 'Crypt']);
  // By a key.
  await open(page, 'Crypt').focus();
  await page.keyboard.down('Space');
  await comes('Keep');
  await page.keyboard.up('Space');
  await expect(maps(page)).toBeHidden();
  await expect(page).toHaveTitle(/— Crypt —/);
  // By the mouse.
  await page.click('[data-menu="file"]');
  // The list of before is there at once; only the one that is asked for now stays where it is measured.
  await page.locator('[data-maps]').evaluate((e) => { (e.firstElementChild as HTMLElement).dataset.before = ''; });
  await page.getByRole('menuitem', { name: 'My maps' }).click();
  await expect(page.locator('[data-before]')).toHaveCount(0);
  await expect(names(page)).toHaveCount(3);
  const glade = (await open(page, 'Glade').boundingBox())!;
  await page.mouse.move(glade.x + 20, glade.y + 20);
  await page.mouse.down();
  await comes('Mill');
  await page.mouse.up();
  await expect(maps(page)).toBeHidden();
  await expect(page).toHaveTitle(/— Glade —/);
});

test('ten projects are enough', async ({ page }) => {
  const site = new AccountSite();
  for (let i = 0; i < 10; i++) putProject(site, `P${i}`, Date.now() - i * DAY);
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveCount(10);
  const full = async () => {
    await expect(dialog(page)).toContainText('room for 10 projects');
    await dialog(page).getByRole('button', { name: 'OK' }).click();
  };
  await maps(page).getByRole('button', { name: 'New project' }).click();
  await full();
  await choose(page, 'P3', 'Duplicate');
  await full();
  await maps(page).getByRole('button', { name: 'Open a file…' }).click();
  await full();
  expect(site.saves()).toEqual([]);
});

test('New project and a file go into the account', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site, { project: false });
  await expect(maps(page)).toContainText('No maps yet');
  await maps(page).getByRole('button', { name: 'New project' }).click();
  await dialog(page).locator('input').first().fill('Crypt');
  await page.keyboard.press('Enter');
  await dialog(page).locator('button.primary').click();
  await expect(maps(page)).toBeHidden();
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Saved');
  // A file from the desktop app.
  const chooser = page.waitForEvent('filechooser'), from = new AccountSite();
  putProject(from, 'From my computer', 0);
  await page.keyboard.press('Control+o');
  await (await chooser).setFiles({ name: 'x.mapproject', mimeType: 'application/zip', buffer: from.living()[0].file });
  await expect(page).toHaveTitle(/From my computer/);
  await page.clock.fastForward(11_000);
  await expect.poll(() => site.living().map((p) => p.name).sort()).toEqual(['Crypt', 'From my computer']);
  await page.click('[data-menu="file"]');
  await page.getByRole('menuitem', { name: 'My maps' }).click();
  await expect(names(page)).toHaveText(['From my computer', 'Crypt']);
});

test('the tab closed in the middle of work', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'a');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  // Only this window has no connection: it would save as soon as another one opens.
  await page.route('**/api/my/**', (r) => r.abort());
  await put(page, 'b', 'starter:crate', 7);
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  // Another window, while this one is open, is offered nothing.
  const other = await context.newPage();
  await openEditor(other, site, { project: false });
  await expect(names(other)).toHaveText(['Untitled project']);
  await expect(other.locator('[data-copies]')).toBeHidden();
  // Once it has closed, they are, without a reload.
  await page.close();
  const copies = other.locator('[data-copies]');
  await expect(copies.getByRole('heading', { name: 'Changes that are only on this computer' })).toBeVisible();
  await copies.getByRole('button', { name: 'Go on with it' }).click();
  await expect(maps(other)).toBeHidden();
  await expect(status(other)).toHaveText('Saved');
  expect(await other.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.id))).toEqual(['a', 'b']);
  expect(site.maps()[0].objects.map((o) => o.id)).toEqual(['a', 'b']);
  await expect.poll(async () => (await keys(other)).filter((k) => k.includes(':copy:'))).toEqual([]);
});

test('work that came online after all is not offered, and its picture follows', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const hash = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), bytes = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!)))).arrayBuffer());
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await (window as any).__app.library.addEmbeddedIfReadable(`user:${hash}`, { id: `user:${hash}`, name: 'x.png', category: 'object', group: '', pxPerSquare: 8, width: 8, height: 8 }, bytes);
    return hash;
  });
  site.on = (_m, path) => (path.startsWith('pictures/') ? 'down' : null);
  await put(page, 'x', `user:${hash}`);
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  site.on = () => null;
  await page.reload();
  await expect(names(page)).toHaveText(['Untitled project']);
  await expect.poll(async () => [site.pictures.has(hash), (await keys(page)).filter((k) => k.includes(':copy:'))]).toEqual([true, []]);
  await expect(page.locator('[data-copies]')).toBeHidden();
});

test('a project opened from its card leaves the work that waits here alone', async ({ page }) => {
  const site = new AccountSite(), objects = () => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.id)), copies = page.locator('[data-copies]');
  const toMaps = async () => { await page.click('[data-menu="file"]'); await page.getByRole('menuitem', { name: 'My maps' }).click(); await expect(maps(page)).toBeVisible(); };
  await openEditor(page, site);
  await put(page, 'a');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  site.offline = true;
  await put(page, 'hours', 'starter:crate', 7);
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  await toMaps();
  await expect(copies.getByRole('button', { name: 'Go on with it' })).toBeVisible();
  const again = maps(page).getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  site.offline = false;
  await again.click();
  await open(page, 'Untitled project').click();
  await expect(dialog(page)).toContainText('has changes that are only on this computer');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(maps(page)).toBeVisible();
  await open(page, 'Untitled project').click();
  await dialog(page).getByRole('button', { name: 'Open the one online' }).click();
  await expect(maps(page)).toBeHidden();
  expect(await objects()).toEqual(['a']);
  await put(page, 'barrel', 'starter:crate', 9);
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  await toMaps();
  // Still there, and the card says so again.
  await expect(copies.getByRole('button', { name: 'Go on with it' })).toBeVisible();
  await open(page, 'Untitled project').click();
  await dialog(page).getByRole('button', { name: 'Go on with the changes' }).click();
  await expect(maps(page)).toBeHidden();
  expect(await objects()).toEqual(['a', 'hours']);
  // Another's work is online by now: the GM is asked, and nothing was overwritten.
  await expect(dialog(page)).toBeVisible();
  expect(site.maps()[0].objects.map((o) => o.id)).toEqual(['a', 'barrel']);
});

test('a copy can be let go', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.offline = true;
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  site.offline = false;
  // Without a save on the way out.
  site.on = (m) => (m === 'PUT' ? 'down' : null);
  await page.reload();
  const copies = page.locator('[data-copies]');
  await copies.getByRole('button', { name: 'Discard' }).click();
  await dialog(page).getByRole('button', { name: 'Discard' }).click();
  await expect(copies).toBeHidden();
  expect((await keys(page)).filter((k) => k.includes(':copy:'))).toEqual([]);
});

test('logging out leaves nothing here', async ({ page }) => {
  const site = new AccountSite();
  site.kept.set('settings.json', { revision: 'r', file: Buffer.from('{"theme":"dark"}') });
  putProject(site, 'Keep', Date.now());
  await openEditor(page, site, { project: false });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.evaluate(async (id) => { const { packs } = (window as any).__app; await packs.look(); await packs.download(id); }, packArt.slice(5));
  expect((await keys(page)).some((k) => k.startsWith('account:'))).toBe(true);
  await me(page).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await page.waitForURL('**/login/');
  expect(await keys(page)).toEqual([`pack-${packArt.slice(5)}.zip`]);
  await page.goto('/editor/');
  await page.waitForURL('**/login/');
});

test('logging out asks when a copy is left, and another window goes too', async ({ page, context }) => {
  const site = new AccountSite();
  await site.serve(context);
  await openEditor(page, site);
  site.on = (m, path) => (m === 'PUT' && path.startsWith('projects/') ? 'projects' : null);
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await dialog(page).getByRole('button', { name: 'OK' }).click();
  await page.click('[data-menu="file"]');
  await page.getByRole('menuitem', { name: 'My maps' }).click();
  await expect(page.locator('[data-copies]')).toBeVisible();
  const other = await context.newPage();
  await openEditor(other, site, { project: false });
  await expect(maps(other)).toBeVisible();
  const logOut = async () => { await me(page).click(); await page.getByRole('menuitem', { name: 'Log out' }).click(); };
  await logOut();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(site.someone).toBe(undefined);
  await logOut();
  await dialog(page).getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL('**/login/');
  await other.waitForURL('**/login/');
  expect((await keys(page)).filter((k) => k.startsWith('account:'))).toEqual([]);
});

test('all of it by keyboard, and read right by a screen reader', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now(), 2);
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveText(['Keep']);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My maps');
  await expect(maps(page).getByRole('list', { name: 'Projects' })).toBeVisible();
  await open(page, 'Keep').focus();
  await page.keyboard.press('Tab');
  await expect(card(page, 'Keep').getByRole('button', { name: 'More for Keep' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
  await page.keyboard.press('Enter');
  await dialog(page).locator('input').fill('Tower');
  await page.keyboard.press('Enter');
  await expect(names(page)).toHaveText(['Tower']);
  await expect(card(page, 'Tower').getByRole('button', { name: 'More for Tower' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(maps(page)).toBeHidden();
  await expect(page).toHaveTitle(/Tower/);
});

test('the bar', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now());
  await openEditor(page, site, { project: false });
  const bar = maps(page).getByRole('navigation', { name: 'Cartogrim' });
  await expect(bar.getByRole('button')).toHaveText(['My maps', 'Art packs', 'Settings', 'MMira']);
  await expect(bar.getByRole('button', { name: 'My maps' })).toHaveAttribute('aria-current', 'page');
  await bar.getByRole('button', { name: 'Art packs' }).click();
  await expect(page.getByRole('dialog', { name: 'Art packs' })).toBeVisible();
  await page.keyboard.press('Escape');
  await me(page).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Profile', 'Settings…', 'How to use Cartogrim', 'Report something…', 'Log out']);
  await page.getByRole('menuitem', { name: 'Profile' }).click();
  await expect(page.getByRole('dialog', { name: 'Profile' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(names(page)).toHaveText(['Keep']);
});

test('a finished map is one click away', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site, { project: false });
  const finished = maps(page).getByRole('list', { name: 'Finished maps' });
  await expect(finished.getByRole('button')).toHaveText(['The Crossing Inn', 'The Sunken Crypt', 'Alder Bridge', 'Greywatch Keep']);
  await expect.poll(() => finished.locator('img').evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await finished.getByRole('button', { name: 'The Crossing Inn' }).click();
  await expect(maps(page)).toBeHidden();
  await expect(page).toHaveTitle(/The Crossing Inn/);
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Saved');
  expect(site.living().map((p) => [p.name, p.maps])).toEqual([['The Crossing Inn', 3]]);
});

test('all finished maps, those of the art packs too', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site, { project: false });
  await page.evaluate(async (id) => { const { packs } = (window as any).__app; await packs.look(); await packs.download(id); }, packArt.slice(5));
  await maps(page).getByRole('button', { name: 'All finished maps…' }).click();
  const packed = await page.evaluate(() => (window as any).__app.packs.maps()[0].id);
  await dialog(page).locator(`[data-template="${packed}"]`).click();
  await dialog(page).getByLabel('Name', { exact: true }).fill('Ambush');
  await dialog(page).getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveTitle(/Ambush/);
});

test('nothing lies on top of anything in a narrow or a low window', async ({ page }) => {
  const site = new AccountSite();
  for (let i = 0; i < 5; i++) putProject(site, `Project number ${i}`, Date.now());
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveCount(5);
  for (const [width, height] of [[700, 800], [1280, 420]]) {
    await page.setViewportSize({ width, height });
    const wrong = await maps(page).evaluate((el) => {
      const all = [...el.querySelectorAll('.maps-page button, .side-rail button')].filter((b) => b.getClientRects().length).map((b) => ({ b, r: b.getBoundingClientRect() })), bad: string[] = [];
      for (const { b, r } of all) {
        if (r.right > innerWidth || r.left < 0) bad.push(`${b.textContent} is cut off`);
        for (const o of all) if (o.b !== b && !b.classList.contains('map-open') && !o.b.classList.contains('map-open') && !!b.closest('.side-rail') === !!o.b.closest('.side-rail') && r.left < o.r.right - 1 && o.r.left < r.right - 1 && r.top < o.r.bottom - 1 && o.r.top < r.bottom - 1) bad.push(`${b.textContent} on ${o.b.textContent}`);
      }
      return bad;
    });
    expect(wrong).toEqual([]);
    await expect(me(page)).toBeInViewport({ ratio: 1 });
  }
});

test('not online, and back', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now());
  await openEditor(page, site, { project: false });
  await expect(names(page)).toHaveText(['Keep']);
  site.offline = true;
  await open(page, 'Keep').click();
  await expect(dialog(page)).toContainText("can't be reached");
  await dialog(page).getByRole('button', { name: 'OK' }).click();
  await expect(maps(page)).toBeVisible();
  // From the start.
  await page.reload();
  await expect(page.locator('.gate')).toContainText("can't be reached");
  expect((await page.locator('.gate').boundingBox())!.width).toBe(page.viewportSize()!.width);
  site.offline = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(names(page)).toHaveText(['Keep']);
});

test('Try again on My maps asks anew', async ({ page }) => {
  const site = new AccountSite();
  putProject(site, 'Keep', Date.now());
  site.on = (_m, path) => (path === 'projects' ? 'down' : null);
  await openEditor(page, site, { project: false });
  await expect(maps(page)).toContainText("can't be reached");
  site.on = () => null;
  await maps(page).getByRole('button', { name: 'Try again' }).click();
  await expect(names(page)).toHaveText(['Keep']);
});

test('without a login it goes to the login page', async ({ page }) => {
  const site = new AccountSite();
  site.someone = null;
  await site.serve(page);
  await page.goto('/editor/');
  await page.waitForURL('**/login/');
});

for (const [name, colorScheme] of [['iPhone 13', 'light'], ['iPhone SE', 'dark'], ['Pixel 7', 'light'], ['iPhone 13 landscape', 'dark']] as const) test.describe(`a phone: ${name}`, () => {
  const { viewport, hasTouch, userAgent } = devices[name];
  test.use({ viewport, hasTouch, userAgent, isMobile: true, colorScheme });
  test('is told why, where it can be read', async ({ page }) => {
    const site = new AccountSite();
    await site.serve(page);
    await page.goto('/editor/');
    await expect(page.locator('.gate')).toContainText('Cartogrim needs a computer with a mouse or trackpad.');
    const link = page.getByRole('link', { name: 'Your account' });
    await expect(link).toHaveAttribute('href', '/account/');
    for (const part of [page.getByRole('heading', { name: 'Cartogrim' }), page.getByRole('status'), link]) {
      const box = (await part.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    const colours = await page.locator('.gate').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(colours).toEqual(colorScheme === 'dark' ? ['rgb(18, 20, 24)', 'rgb(232, 234, 237)'] : ['rgb(231, 220, 196)', 'rgb(42, 33, 25)']);
  });
});

test('while it is coming, and when it never comes, the page is not empty', async ({ page }) => {
  await page.clock.install();
  await new AccountSite().serve(page);
  await page.route('**/main.ts*', (r) => r.abort());
  await page.route(/assets\/index-[^/]+\.js$/, (r) => r.abort());
  await page.goto('/editor/');
  await expect(page.getByText('Cartogrim is starting…')).toBeVisible();
  await expect.poll(() => page.locator('#starting').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  const late = page.getByText('This takes longer than it should.');
  expect(await late.evaluate((e) => e.getAnimations()[0].effect!.getComputedTiming().delay)).toBe(12_000);
  await late.evaluate((e) => e.getAnimations()[0].finish());
  await expect(late).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '');
});
