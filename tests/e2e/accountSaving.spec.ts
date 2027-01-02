import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { AccountSite, openEditor } from './accountSite';
import { addSolidAsset, menuAction, openApp } from './helpers';

const at = (page: Page, gx: number, gy: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [gx, gy]);
/** Puts a thing on the map, as a step of its own. */
const put = (page: Page, id: string, x = 5, asset = 'starter:crate') => page.evaluate(([id, x, asset]) => {
  const app = (window as any).__app;
  app.history.apply({ label: 'Place', do: (d: any) => void (d.objects = [...d.objects, { id, asset, pos: { x, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 }]), undo: (d: any) => void (d.objects = d.objects.filter((o: any) => o.id !== id)) });
  app.refresh();
}, [id, x, asset] as const);
const status = (page: Page) => page.locator('[data-save-status]');
const things = (site: AccountSite, p?: any) => site.maps(p)[0].objects.map((o) => o.id);
const dialog = (page: Page) => page.locator('dialog[open]');

test('a change is online ten seconds later, without a click', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await expect(status(page)).toHaveText('Saved');
  await put(page, 'crate');
  await expect(status(page)).toHaveText('Saving…');
  expect(site.saves()).toEqual([]);
  await page.clock.fastForward(10_500);
  await expect(status(page)).toHaveText('Saved');
  expect([site.saves(), things(site), site.living()[0].name]).toEqual([['ok'], ['crate'], 'Untitled project']);
  await put(page, 'two', 7);
  // Save saves at once, also with its key.
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  expect(things(site)).toEqual(['crate', 'two']);
  await expect(page).toHaveTitle('Cartogrim — Untitled project — Untitled map');
});

/** Everything in the map as one number, paint included. */
const sum = (page: Page) => page.evaluate(() => {
  let n = 0;
  const add = (t: string) => { for (let i = 0; i < t.length; i++) n = (Math.imul(n, 31) + t.charCodeAt(i)) | 0; };
  add(JSON.stringify((window as any).__app.doc, (_, v) => {
    if (!ArrayBuffer.isView(v)) return v;
    for (const b of v as Uint8Array) n = (Math.imul(n, 31) + b) | 0;
    return 'bytes';
  }));
  return n;
});
const dirt = async (page: Page) => { await page.click('[data-tab-button="ground"]'); await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:dirt"]'); await save(page); await expect(status(page)).toHaveText('Saved'); };
const save = (page: Page) => page.keyboard.press('Control+s');
const nothing = async () => {}, enter = (page: Page) => page.keyboard.press('Enter');
const TOOLS: [string, (page: Page) => Promise<unknown>, (page: Page) => Promise<unknown>][] = [
  ['select', async (page) => { await put(page, 'crate'); await save(page); }, nothing],
  ['brush', dirt, nothing],
  ['room', nothing, nothing],
  ['wall', async (page) => { const p = await at(page, 2, 2); await page.mouse.click(p.x, p.y); }, enter],
  // A point of a path that is there.
  ['path', async (page) => { for (const g of [2, 5]) { const p = await at(page, g, g); await page.mouse.click(p.x, p.y); } await enter(page); await save(page); }, nothing],
  ['scatter', nothing, nothing],
  ['light', nothing, nothing],
];
for (const [tool, ready, end] of TOOLS) {
  test(`nothing half done is saved: ${tool}`, async ({ page }) => {
    const site = new AccountSite();
    await openEditor(page, site);
    await page.click(`[data-tool="${tool}"]`);
    await ready(page);
    await expect(status(page)).toHaveText('Saved');
    const before = site.saves().length, was = await sum(page), a = await at(page, 5, 5), b = await at(page, 9, 8);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.clock.fastForward(45_000);
    await page.clock.fastForward(5_000);
    expect(site.saves()).toHaveLength(before);
    await page.mouse.up();
    await end(page);
    const now = await sum(page);
    expect(now).not.toBe(was);
    await page.clock.fastForward(31_000);
    await expect(status(page)).toHaveText('Saved');
    expect(site.saves()).toHaveLength(before + 1);
    await page.evaluate(() => (window as any).__app.undo());
    expect(await sum(page)).toBe(was);
  });
}

test("typing a name doesn't save half a word, and hiding the page saves it whole", async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await page.click('[data-tool="text"]');
  const p = await at(page, 6, 6);
  await page.mouse.click(p.x, p.y);
  for (const c of 'The Drowned') {
    await page.keyboard.type(c);
    await page.clock.fastForward(3500);
  }
  expect(site.saves()).toEqual([]);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => site.saves()).toEqual(['ok']);
  expect(site.maps()[0].names?.items.map((n) => n.text)).toEqual(['The Drowned']);
});

test('looking at another tab leaves a half-drawn wall as it is', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'crate');
  await page.keyboard.press('w');
  for (const [x, y] of [[2, 2], [6, 2]]) { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); }
  const walls = () => page.evaluate(() => (window as any).__app.doc.walls.length), away = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await away(true);
  // What was whole is saved.
  await expect.poll(() => site.saves()).toEqual(['ok']);
  expect(things(site)).toEqual(['crate']);
  await away(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  expect(await walls()).toBe(0);
  const p = await at(page, 6, 6);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Enter');
  expect(await walls()).toBeGreaterThan(0);
  // One wall with both its corners: one step back takes all of it.
  await page.keyboard.press('Control+z');
  expect(await walls()).toBe(0);
});

test('a second window asks, and either answer keeps what it says', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'mine');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  const [project] = site.living(), theirs = async (name: string) => {
    const other = await context.newPage();
    await openEditor(other, site, { project: false });
    await other.evaluate((id) => (window as any).__shell.actions.openOnline(id), project.id);
    await put(other, name, 8);
    await other.keyboard.press('Control+s');
    await expect(status(other)).toHaveText('Saved');
    await other.close();
  };
  await theirs('theirs');
  await put(page, 'mine too', 6);
  await page.clock.fastForward(11_000);
  await expect(dialog(page)).toContainText('This project was changed in another window.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Not saved online: kept on this computer');
  // It doesn't ask again by itself, but Save does.
  await page.clock.fastForward(60_000);
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.press('Control+s');
  await dialog(page).getByRole('button', { name: 'Keep mine as a copy' }).click();
  await expect(status(page)).toHaveText('Saved');
  const [copy] = site.living().filter((p) => p.id !== project.id);
  expect([copy.name, things(site, copy), things(site, site.projects.get(project.id))]).toEqual(['Untitled project (copy)', ['mine', 'mine too'], ['mine', 'theirs']]);

  // The other answer, in the copy's place.
  await page.evaluate((id) => (window as any).__shell.actions.openOnline(id), project.id);
  await expect(page).toHaveTitle(/— Untitled project —/);
  await theirs('theirs again');
  await put(page, 'lost', 6);
  await page.keyboard.press('Control+s');
  await dialog(page).getByRole('button', { name: 'Open the newer one' }).click();
  await expect(status(page)).toHaveText('Saved');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.id))).toEqual(['mine', 'theirs', 'theirs again']);
  await page.clock.fastForward(60_000);
  expect(things(site, site.projects.get(project.id))).toEqual(['mine', 'theirs', 'theirs again']);
});

test('a project deleted in another window can be kept', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await put(page, 'a');
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  site.living()[0].deleted = 1;
  await put(page, 'b', 7);
  await page.keyboard.press('Control+s');
  await expect(dialog(page)).toContainText('This project was deleted in another window.');
  await expect(dialog(page).getByRole('button')).toHaveText(['Keep mine as a copy']);
  await dialog(page).getByRole('button').click();
  await expect(status(page)).toHaveText('Saved');
  expect(things(site)).toEqual(['a', 'b']);
});

test('offline work comes online by itself', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.offline = true;
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  await expect(dialog(page)).toHaveCount(0);
  site.offline = false;
  await page.clock.fastForward(31_000);
  await expect(status(page)).toHaveText('Saved');
  expect(things(site)).toEqual(['a']);
  // Or as soon as the browser says it is back.
  site.offline = true;
  await put(page, 'b', 7);
  await page.clock.fastForward(11_000);
  await expect(status(page)).toHaveText('Not online: kept on this computer');
  site.offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveText('Saved');
});

test('an ended login, then another person, then the same', async ({ page, context }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await site.serve(context);
  site.someone = null;
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(dialog(page)).toContainText("You're logged out. Your work is kept on this computer.");
  const opened = page.waitForEvent('popup');
  await dialog(page).getByRole('button', { name: 'Log in' }).click();
  const login = await opened;
  await login.waitForLoadState();
  expect(new URL(login.url()).pathname + new URL(login.url()).search).toBe('/login/?to=window');
  const loggedIn = () => login.evaluate(() => new BroadcastChannel('map-maker').postMessage('login'));
  site.someone = { id: 'acc-tom', name: 'Tom' };
  await loggedIn();
  await expect(dialog(page)).toContainText("You're logged in as Tom now. This project is Mira's, and nothing of it was saved to Tom's account.");
  expect(site.projects.size).toBe(0);
  site.someone = undefined;
  await loggedIn();
  await expect(status(page)).toHaveText('Saved');
  await expect(dialog(page)).toHaveCount(0);
  expect(things(site)).toEqual(['a']);
});

test("a full account says which picture didn't fit", async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  const ids = await page.evaluate(async () => {
    const lib = (window as any).__app.library, out: string[] = [];
    for (const color of ['red', 'blue']) {
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d')!;
      g.fillStyle = color; g.fillRect(0, 0, 64, 64);
      const bytes = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!)))).arrayBuffer());
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
      lib.addEmbedded(`user:${hash}`, { id: `user:${hash}`, name: `${color}.png`, category: 'object', group: '', pxPerSquare: 64, width: 64, height: 64 }, bytes);
      out.push(hash);
    }
    return out;
  });
  await put(page, 'r', 5, `user:${ids[0]}`);
  await put(page, 'b', 7, `user:${ids[1]}`);
  site.on = (method, path) => (method === 'PUT' && path === `pictures/${ids[1]}` ? 'space' : null);
  await page.clock.fastForward(11_000);
  await expect(dialog(page)).toContainText('“blue.png”');
  await expect(dialog(page)).toContainText('100 MB');
  await dialog(page).getByRole('button', { name: 'OK' }).click();
  await expect(status(page)).toHaveText('Not saved online: kept on this computer');
  expect([things(site), [...site.pictures.keys()]]).toEqual([['r', 'b'], [ids[0]]]);
  // The project goes on being saved, and the window doesn't come back for the same picture.
  await put(page, 'c', 8);
  await page.clock.fastForward(31_000);
  await expect.poll(() => things(site)).toEqual(['r', 'b', 'c']);
  await expect(dialog(page)).toHaveCount(0);
  site.on = () => null;
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  expect(site.pictures.size).toBe(2);
});

test('an account with ten projects keeps the eleventh here', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.on = (method, path) => (method === 'PUT' && path.startsWith('projects/') ? 'projects' : null);
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  await expect(dialog(page)).toContainText('10 projects');
});

test('Download a copy… holds everything and saves nothing', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await addSolidAsset(page, `user:${'a'.repeat(64)}`, '#ff0000');
  await put(page, 'mine', 5, `user:${'a'.repeat(64)}`);
  const download = page.waitForEvent('download');
  await menuAction(page, 'save-as');
  const file = await download, chunks: Buffer[] = [];
  for await (const c of await file.createReadStream()) chunks.push(c as Buffer);
  const files = unzipSync(new Uint8Array(Buffer.concat(chunks)));
  expect([file.suggestedFilename(), Object.keys(files).filter((k) => k.endsWith('.png')), JSON.parse(strFromU8(files['project.json'])).name]).toEqual(['Untitled project.mapproject', [`assets/${'a'.repeat(64)}.png`], 'Untitled project']);
  await expect(status(page)).toHaveText('Saving…');
  expect(site.saves()).toEqual([]);
});

test('a new version offers to reload, and nothing is lost', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  site.editor = 'newer';
  await put(page, 'a');
  await page.clock.fastForward(11_000);
  const card = page.locator('.update-notice');
  await expect(card).toContainText('A new version of Cartogrim is ready.');
  await put(page, 'b', 7);
  const loaded = page.waitForEvent('load');
  await card.getByRole('button', { name: 'Reload' }).click();
  await loaded;
  expect(things(site)).toEqual(['a', 'b']);
});

test('the menus and settings say what is so here', async ({ page }) => {
  const site = new AccountSite();
  await openEditor(page, site);
  await page.click('[data-menu="file"]');
  await expect(page.locator('[role="menuitem"]')).toHaveText([/^New project/, /^Open a file…/, /^Save/, /^Download a copy…/, /^Export for Roll20…/, /^My maps/, /^Settings…/, /^Keyboard shortcuts…/]);
  await page.keyboard.press('Escape');
  await menuAction(page, 'settings');
  await expect(page.locator('[data-setting="theme"]')).toBeVisible();
  await expect(page.locator('[data-setting="recoveryMinutes"], [data-setting="checkUpdates"]')).toHaveCount(0);
});

test('without an account everything is as it was', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) asked.push(r.url()); });
  await openApp(page);
  await expect(status(page)).toHaveText('All changes saved');
  await expect(page.locator('.rail-person, .side-rail')).toHaveCount(0);
  await put(page, 'a');
  await expect(status(page)).toHaveText('Unsaved changes');
  await page.click('[data-menu="file"]');
  await expect(page.locator('[role="menuitem"]')).toHaveText([/^New project/, /^Open project…/, /^Save/, /^Save as…/, /^Export for Roll20…/, /^Close project/, /^Settings…/, /^Keyboard shortcuts…/, /^Check for updates…/]);
  expect(asked).toEqual([]);
});
