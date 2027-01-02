import { expect, test, type Page } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { openApp } from './helpers';

const tab = (page: Page, t: string) => page.locator(`aside.library [data-tab-button="${t}"]`);
const list = (page: Page) => page.locator('aside.library .asset-list[data-tab="saved"]');
/** The GM's own rooms; the ready-made ones come after them. */
const tiles = (page: Page) => list(page).locator('[data-part="own"] .room-tile');
const tile = (page: Page, name: string) => list(page).locator('[data-part="own"] .room-tile', { has: page.getByText(name, { exact: true }) });
const more = (page: Page, name: string) => list(page).locator('.room-cell', { has: page.getByText(name, { exact: true }) }).locator('[data-room-menu]');
const search = (page: Page) => page.locator('[data-library-search]');
const inHand = (page: Page): Promise<string | null> => page.evaluate(() => (window as any).__app.roomInHand);
/** Waits until the room has been read: its tile is marked from the click on, but the map takes it only now. */
const taken = (page: Page) => expect(page.locator('[data-set-down]')).toBeVisible();
const objects = (page: Page): Promise<number> => page.evaluate(() => (window as any).__app.doc.objects.length);
const names = (page: Page) => tiles(page).locator('.room-name').allTextContents();

/** Opens the app with these rooms saved, the first one first: each a table in a room of 4 × 3. */
async function withRooms(page: Page, ...rooms: string[]) {
  await openApp(page);
  await page.evaluate(async (rooms) => {
    const w = window as any, app = w.__app, t = app.tools.room, r = w.__rooms, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 }), was = app.doc;
    app.setDoc(w.__mapDoc.createMap({ name: 'x', width: 10, height: 10 }));
    t.onPointerDown(e(2.5, 2.5)); t.onPointerMove(e(5.5, 4.5)); t.onPointerUp(e(5.5, 4.5));
    app.doc.objects.push({ id: 't', asset: 'starter:table', pos: { x: 4, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
    const map = r.mapOfClip(r.clipOfMap(app.doc), 'x', () => undefined), picture = await r.drawRoom(app.renderer, map, app.library);
    for (const name of rooms) await app.saved.add([map], new Map(), { name, w: 4, h: 3 }, picture);
    app.setDoc(was);
  }, rooms);
  await tab(page, 'saved').click();
}
/** Changes a file of the last saved room, as a damaged disk or a newer version would. */
async function spoil(page: Page, how: 'cut' | 'newer' | 'large'): Promise<string> {
  const [key, was] = await page.evaluate(async () => { const app = (window as any).__app, { key } = app.saved.list()[0]; return [key as string, [...(await app.platform.appDataRead(key))] as number[]]; });
  const file = new Uint8Array(was), map = how === 'newer' ? { version: 3 } : { version: 2, width: 100, height: 100, scatter: Array(5000).fill({}) };
  const now = how === 'cut' ? file.slice(0, 200) : zipSync({ ...unzipSync(file), 'map.json': strToU8(JSON.stringify(map)) });
  await page.evaluate(([key, now]) => (window as any).__app.platform.appDataWrite(key, new Uint8Array(now as number[])), [key, [...now]] as const);
  return key;
}
async function reopen(page: Page) {
  await page.reload();
  await openApp(page);
  await page.waitForFunction(() => (window as any).__app.saved.loaded);
  await tab(page, 'saved').click();
}
const mapPoint = (page: Page, gx: number, gy: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [gx, gy]);

test("Saved lists the GM's rooms, newest first, with name and size", async ({ page }) => {
  await withRooms(page, 'Kitchen', 'Tavern bar', 'Cellar');
  expect(await names(page)).toEqual(['Cellar', 'Tavern bar', 'Kitchen']);
  await expect(tile(page, 'Tavern bar').locator('.room-size')).toHaveText('4 × 3');
  await expect(page.getByRole('button', { name: 'Tavern bar, 4 by 3 squares', exact: true })).toBeVisible();
  await expect(list(page).getByRole('heading', { level: 3, name: 'Your rooms' })).toBeVisible();
  await expect(tile(page, 'Kitchen').locator('img')).toHaveJSProperty('complete', true);
  expect(await tile(page, 'Kitchen').locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(384);
  const [a, b, c] = await Promise.all(['Cellar', 'Tavern bar', 'Kitchen'].map((n) => tile(page, n).boundingBox()));
  expect([a!.y === b!.y, a!.x === c!.x, c!.y > a!.y, b!.x > a!.x]).toEqual([true, true, true, true]);
  // What belongs to the other tabs isn't there.
  await expect(page.locator('aside.library .chips')).toBeHidden();
  await expect(page.locator('button.add-folder')).toBeHidden();
  await expect(page.locator('.library-footer')).toHaveText('Click a room, then click the map');
  await tab(page, 'object').click();
  await expect(page.locator('button.add-folder')).toBeVisible();
  // Another start of the app: they are still there.
  await reopen(page);
  expect(await names(page)).toEqual(['Cellar', 'Tavern bar', 'Kitchen']);
});

test('without rooms it says how to get one, but not while they are being read', async ({ page }) => {
  await openApp(page);
  await tab(page, 'saved').click();
  const how = list(page).getByText('Pick a room on the map, then Save to Library.');
  await expect(how).toBeVisible();
  await page.evaluate(() => { const app = (window as any).__app; app.saved.loaded = false; app.settingsChanged(); });
  await expect(how).toHaveCount(0);
});

test('a click takes it, another puts it away', async ({ page }) => {
  await withRooms(page, 'Kitchen', 'Cellar');
  await tile(page, 'Kitchen').click();
  await expect(tile(page, 'Kitchen')).toHaveClass(/active/);
  await expect(tile(page, 'Kitchen')).toHaveAttribute('aria-pressed', 'true');
  await tile(page, 'Cellar').click();
  await expect(tile(page, 'Cellar')).toHaveClass(/active/);
  await expect(tile(page, 'Kitchen')).not.toHaveClass(/active/);
  await tile(page, 'Cellar').click();
  await expect(tile(page, 'Cellar')).not.toHaveClass(/active/);
  expect(await inHand(page)).toBeNull();
  // With the keyboard, which stays on the tile.
  await tile(page, 'Kitchen').press('Enter');
  await expect(tile(page, 'Kitchen')).toHaveClass(/active/);
  await expect(tile(page, 'Kitchen')).toBeFocused();
  await taken(page);
  const p = await mapPoint(page, 10, 8);
  await page.mouse.click(p.x, p.y);
  expect([await objects(page), await inHand(page)]).toEqual([1, null]);
  await expect(tile(page, 'Kitchen')).not.toHaveClass(/active/);
});

test('a drag sets it down; let go beside the map it is put away', async ({ page }) => {
  await withRooms(page, 'Kitchen');
  const drag = async (x: number, y: number) => {
    const b = (await tile(page, 'Kitchen').boundingBox())!;
    await page.mouse.move(b.x + 30, b.y + 30);
    await page.mouse.down();
    await page.mouse.move(b.x + 50, b.y + 40);
    await expect(page.locator('img.drag-picture')).toBeVisible();
    await page.mouse.move(x, y, { steps: 4 });
  };
  const p = await mapPoint(page, 10, 8);
  await drag(p.x, p.y);
  await expect(page.locator('img.drag-picture')).toBeHidden();
  await expect.poll(() => page.evaluate(() => !!(window as any).__app.tools.select.setDown)).toBe(true);
  await page.mouse.up();
  await expect.poll(() => objects(page)).toBe(1);
  expect(await inHand(page)).toBeNull();
  const at = await page.evaluate(() => { const o = (window as any).__app.doc.objects[0]; return o.pos; });
  expect([Math.abs(at.x - 10) <= 1, Math.abs(at.y - 8) <= 1]).toEqual([true, true]);
  const head = (await page.locator('aside.library h2').boundingBox())!;
  await drag(head.x + 5, head.y + 5);
  await page.mouse.up();
  await expect.poll(() => inHand(page)).toBeNull();
  await expect(page.locator('img.drag-picture')).toHaveCount(0);
  expect(await objects(page)).toBe(1);
  // The same tile still answers to a click.
  await tile(page, 'Kitchen').click();
  await expect(tile(page, 'Kitchen')).toHaveClass(/active/);
});

test('Rename and Delete', async ({ page }) => {
  await withRooms(page, 'Kitchen', 'Tavern bar', 'Cellar');
  const pick = (what: string) => page.locator(`div.menu [data-item="${what}"]`).click(), dialog = page.locator('dialog[open]');
  await tile(page, 'Tavern bar').click();
  await expect(tile(page, 'Tavern bar')).toHaveClass(/active/);
  await more(page, 'Tavern bar').click();
  await pick('Rename…');
  await expect(dialog.locator('input[name="name"]')).toHaveValue('Tavern bar');
  await dialog.locator('input[name="name"]').fill('  The   <b>Boar</b> ');
  await page.keyboard.press('Enter');
  // As typed, but for the spaces; it stays in the hand.
  await expect(tile(page, 'The <b>Boar</b>')).toHaveClass(/active/);
  expect(await names(page)).toEqual(['Cellar', 'The <b>Boar</b>', 'Kitchen']);
  await expect(tile(page, 'The <b>Boar</b>')).toBeFocused();
  await tile(page, 'The <b>Boar</b>').click({ button: 'right' });
  await pick('Delete');
  await expect(dialog.locator('h2')).toHaveText('Delete The <b>Boar</b>?');
  await expect(dialog).toContainText('Maps that use this room keep it.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await names(page)).toHaveLength(3);
  await tile(page, 'The <b>Boar</b>').focus();
  await page.keyboard.press('Shift+F10');
  await pick('Delete');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(tiles(page)).toHaveCount(2);
  expect(await inHand(page)).toBeNull();
  await expect(tile(page, 'Kitchen')).toBeFocused();
  await reopen(page);
  expect(await names(page)).toEqual(['Cellar', 'Kitchen']);
  // Without any of their own left, the first ready-made one is next.
  for (const left of [1, 0]) {
    await tiles(page).first().click({ button: 'right' });
    await pick('Delete');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(tiles(page)).toHaveCount(left);
  }
  await expect(list(page).locator('[data-part="ready"] .room-tile').first()).toBeFocused();
});

const addFrom = async (page: Page, ...files: { name: string; buffer: Buffer }[]) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('aside.library [data-action="add-rooms"]').click()]);
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(files.map((f) => ({ ...f, mimeType: '' })));
};

test('a room is sent as a file and added from it, also where there is no room yet', async ({ page }) => {
  await withRooms(page, 'The <b>Boar</b>: bar');
  await more(page, 'The <b>Boar</b>: bar').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('div.menu [data-item="Save as file…"]').click()]);
  expect(download.suggestedFilename()).toBe('The b Boar b bar.maproom');
  await expect(page.locator('.map-notice .notice-text')).toContainText('The <b>Boar</b>: bar is saved as a file');
  const buffer = readFileSync(await download.path()), dialog = page.locator('dialog[open]');
  await more(page, 'The <b>Boar</b>: bar').click();
  await page.locator('div.menu [data-item="Delete"]').click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(tiles(page)).toHaveCount(0);
  await addFrom(page, { name: 'bar.maproom', buffer });
  await expect(tile(page, 'The <b>Boar</b>: bar')).toHaveAttribute('title', 'The <b>Boar</b>: bar, 4 × 3 squares');
  await expect(tile(page, 'The <b>Boar</b>: bar').locator('img')).toBeVisible();
  // What was searched for gives way to the new ones; of three files the good ones are added, and one message names the other.
  await search(page).fill('zzz');
  await addFrom(page, { name: 'a.maproom', buffer }, { name: '<i>cut</i>.maproom', buffer: buffer.subarray(0, 300) }, { name: 'c.maproom', buffer });
  await expect(dialog.locator('h2')).toHaveText('Could not add the room');
  await expect(dialog.locator('p')).toHaveText(['<i>cut</i>.maproom is damaged.']);
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(await names(page)).toEqual(['The <b>Boar</b>: bar 3', 'The <b>Boar</b>: bar 2', 'The <b>Boar</b>: bar']);
  await tile(page, 'The <b>Boar</b>: bar 3').click();
  await taken(page);
  const p = await mapPoint(page, 10, 8);
  await page.mouse.click(p.x, p.y);
  expect(await objects(page)).toBe(1);
  await reopen(page);
  await expect(tiles(page)).toHaveCount(3);
});

test('saving a room as a file says what only the GM knows in it, and that one is too large', async ({ page }) => {
  await withRooms(page, 'Plain');
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, map = w.__mapDoc.createMap({ name: 'x', width: 6, height: 5 });
    map.objects.push({ id: 't', asset: 'user:gone', pos: { x: 3, y: 2 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
    map.notes = { items: [{ id: 'n', pos: { x: 2, y: 2 }, number: 1, title: 'Trap', text: '' }] };
    await app.saved.add([map], new Map(), { name: 'Trapped', w: 4, h: 3 }, null);
  });
  const notice = page.locator('.map-notice .notice-text'), files: string[] = [];
  page.on('download', (d) => files.push(d.suggestedFilename()));
  const save = async (name: string) => { await more(page, name).click(); await page.locator('div.menu [data-item="Save as file…"]').click(); };
  await save('Plain');
  await expect(notice).toHaveText('Plain is saved as a file');
  await save('Trapped');
  await expect(notice).toHaveText('Trapped is saved as a file. It holds your notes too. 1 picture is missing in it.');
  // The browser tells of a file a moment after the app does.
  await expect.poll(() => files).toEqual(['Plain.maproom', 'Trapped.maproom']);
  await spoil(page, 'large');
  await save('Trapped');
  await expect(page.locator('dialog[open] p')).toHaveText('This room is too large to send.');
  expect(files).toHaveLength(2);
});

test('only sound rooms of the GM can be sent, and adding is in the Saved tab only', async ({ page }) => {
  await openApp(page);
  const add = page.locator('aside.library [data-action="add-rooms"]'), items = page.locator('div.menu [data-item]');
  for (const t of ['object', 'ground']) { await tab(page, t).click(); await expect(add).toBeHidden(); }
  await tab(page, 'saved').click();
  await expect(add).toHaveText('Add from file…');
  await expect(page.locator('aside.library [data-action="art-packs"]')).toBeVisible();
  await expect(list(page).locator('[data-part="ready"] [data-room-menu]')).toHaveCount(0);
  await withRooms(page, 'Kitchen');
  await more(page, 'Kitchen').click();
  await expect(items).toHaveText(['Rename…', 'Save as file…', 'Delete']);
  await page.keyboard.press('Escape');
  await spoil(page, 'cut');
  await reopen(page);
  await list(page).locator('.room-cell', { hasText: "Can't be read" }).locator('[data-room-menu]').click();
  await expect(items).toHaveText(['Delete']);
});

test("what the disk refuses is said, and the list stays as it is", async ({ page }) => {
  await withRooms(page, 'Kitchen');
  await page.evaluate(() => { const p = (window as any).__app.platform; p.appDataWrite = p.appDataDelete = async () => { throw new Error('The disk is full.'); }; });
  const dialog = page.locator('dialog[open]');
  await more(page, 'Kitchen').click();
  await page.locator('div.menu [data-item="Rename…"]').click();
  await dialog.locator('input[name="name"]').fill('Galley');
  await page.keyboard.press('Enter');
  await expect(dialog.locator('h2')).toHaveText('Could not rename the room');
  await expect(dialog.locator('p')).toHaveText('The room still has its old name. The disk is full.');
  await page.keyboard.press('Enter');
  await more(page, 'Kitchen').click();
  await page.locator('div.menu [data-item="Delete"]').click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.locator('h2')).toHaveText('Could not delete the room');
  await expect(dialog.locator('p')).toHaveText('The room is still in your Library. The disk is full.');
  await page.keyboard.press('Enter');
  expect(await names(page)).toEqual(['Kitchen']);
});

test("a damaged room can only be deleted, and a newer one is left alone", async ({ page }) => {
  await withRooms(page, 'Whole', 'Broken');
  const broken = await spoil(page, 'cut');
  await reopen(page);
  const bad = list(page).locator('.room-cell', { hasText: "Can't be read" });
  await expect(bad).toHaveCount(1);
  await bad.locator('.room-tile').click();
  expect(await inHand(page)).toBeNull();
  await bad.locator('[data-room-menu]').click();
  await expect(page.locator('div.menu [data-item]')).toHaveCount(1);
  await page.locator('div.menu [data-item="Delete"]').click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Delete this room?');
  await page.locator('dialog[open]').getByRole('button', { name: 'Delete' }).click();
  await expect(bad).toHaveCount(0);
  expect(await page.evaluate((k) => (window as any).__app.platform.appDataRead(k), broken)).toBeNull();
  await spoil(page, 'newer');
  await reopen(page);
  const newer = list(page).locator('.room-cell', { hasText: 'Made by a newer version' });
  await expect(newer).toContainText('Whole');
  await expect(newer.locator('[data-room-menu]')).toHaveCount(0);
  await newer.locator('.room-tile').click();
  await newer.locator('.room-tile').click({ button: 'right' });
  await expect(page.locator('div.menu')).toHaveCount(0);
  expect(await inHand(page)).toBeNull();
});

test("a room that another program holds isn't called damaged, and can't be deleted", async ({ page }) => {
  await withRooms(page, 'Whole');
  // As at the next start, with its file held.
  const load = () => page.evaluate(async () => {
    const { saved } = (window as any).__app, fresh = new saved.constructor(saved.platform, async () => {});
    await fresh.load();
    for (const k of ['rooms', 'unread']) saved[k] = fresh[k];
    saved.changed();
  });
  await page.evaluate(() => { const p = (window as any).__app.platform; (window as any).__read = p.appDataRead; p.appDataRead = async () => { throw new Error('held'); }; });
  await load();
  const held = list(page).locator('.room-cell', { hasText: "Can't be opened now" });
  await expect(held).toHaveCount(1);
  await expect(held.locator('.room-tile')).toHaveAttribute('title', "Another program is using this room's file. Close Cartogrim and start it again.");
  await expect(held.locator('[data-room-menu]')).toHaveCount(0);
  await page.evaluate(() => { (window as any).__app.platform.appDataList = async () => { throw new Error('no'); }; });
  await load();
  await expect(list(page).locator('[data-part="own"] .hint')).toHaveText("Your rooms can't be read now. Close Cartogrim and start it again.");
});

test('search finds rooms by name, and each tab says what the others have', async ({ page }) => {
  await withRooms(page, 'Tavern bar', 'Zorn tavern', 'Barrel store');
  const other = (t: string) => page.locator(`aside.library [data-search-other-tab="${t}"]`);
  await expect(search(page)).toHaveAttribute('placeholder', 'Search saved rooms');
  await search(page).fill('TAV');
  expect(await names(page)).toEqual(['Zorn tavern', 'Tavern bar']);
  await search(page).fill('zorn');
  await tab(page, 'object').click();
  await expect(other('saved')).toHaveText('1 in Saved');
  await other('saved').click();
  await expect(tab(page, 'saved')).toHaveClass(/active/);
  expect(await names(page)).toEqual(['Zorn tavern']);
  await search(page).fill('snow');
  await expect(page.locator('aside.library .no-matches')).toBeVisible();
  await expect(other('ground')).toHaveText('1 in Textures');
  await expect(other('object')).toHaveCount(0);
  // The line about getting a first room is not for a search that finds nothing.
  await expect(list(page).getByText('Pick a room on the map')).toHaveCount(0);
  await search(page).fill('throne');
  await expect(other('object')).toHaveText('1 in Objects');
  await other('object').click();
  await expect(tab(page, 'object')).toHaveClass(/active/);
});

test('the tile of a house says how many floors it has', async ({ page }) => {
  await withRooms(page, 'Kitchen');
  await page.evaluate(async () => {
    const w = window as any, app = w.__app, r = w.__rooms, map = r.mapOfClip(r.clipOfMap(w.__templates.TEMPLATES[0].build()), 'x', () => undefined);
    const floors = [0, 1, -1].map((level) => ({ ...map, floor: { building: 'house', level } }));
    await app.saved.add(floors, new Map(), { name: 'Mill', w: 12, h: 6 }, await r.drawRoom(app.renderer, map, app.library));
  });
  const check = async () => {
    await expect(tile(page, 'Mill').locator('.room-size')).toHaveText('12 × 6, 3 floors');
    await expect(tile(page, 'Mill')).toHaveAttribute('title', 'Mill, 12 × 6 squares, 3 floors');
    await expect(page.getByRole('button', { name: 'Mill, 12 by 6 squares, 3 floors', exact: true })).toBeVisible();
    await expect(tile(page, 'Kitchen').locator('.room-size')).toHaveText('4 × 3');
  };
  await check();
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  expect(await tile(page, 'Mill').locator('.room-size').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await reopen(page);
  await check();
});

test('an inn with three floors and ten ready-made rooms stand below, without a menu, and are found by other words too', async ({ page }) => {
  await withRooms(page, 'Kitchen');
  const ready = list(page).locator('[data-part="ready"]'), shown = () => ready.locator('.room-tile:visible .room-name').allTextContents();
  await expect(ready.locator('h3')).toHaveText('Ready-made');
  expect(await shown()).toEqual(['Crossing Inn', 'Tavern bar', 'Bedroom', 'Kitchen', 'Study', 'Guard post', 'Chapel', 'Cells', 'Crypt', 'Stable', 'Campsite']);
  await expect(ready.locator('[data-room-menu]')).toHaveCount(0);
  await expect(ready.locator('.room-tile').first()).toHaveAttribute('title', 'Crossing Inn, 12 × 6 squares, 3 floors');
  await expect(ready.locator('.room-size').first()).toHaveText('12 × 6, 3 floors');
  await expect(ready.locator('.room-tile').nth(1)).toHaveAttribute('title', 'Tavern bar, 8 × 6 squares');
  expect(await ready.locator('img').evaluateAll((is) => Promise.all(is.map((i) => (i as HTMLImageElement).decode().then(() => true))))).toHaveLength(11);
  await search(page).fill('jail');
  expect([await shown(), await names(page)]).toEqual([['Cells'], []]);
  await expect(list(page).locator('[data-part="own"]')).toBeHidden();
  await search(page).fill('inn');
  expect(await shown()).toEqual(['Crossing Inn', 'Tavern bar', 'Bedroom']);
  await search(page).fill('kitchen');
  expect([await shown(), await names(page)]).toEqual([['Kitchen'], ['Kitchen']]);
  await tab(page, 'ground').click();
  await expect(page.locator('aside.library [data-search-other-tab="saved"]')).toHaveText('2 in Saved');
  await tab(page, 'saved').click();
  await search(page).fill('zzz');
  await expect(ready).toBeHidden();
});

test('the ready-made inn is taken with all its floors', async ({ page }) => {
  await openApp(page);
  await tab(page, 'saved').click();
  const got = page.evaluate(() => new Promise((done) => {
    (window as any).__app.takeRoom = async (id: string, open: () => Promise<any>) => { const r = await open(); done([id, r.lost, r.clip.others.map((o: any) => o.by), r.picture.w, r.picture.h]); };
  }));
  await list(page).locator('[data-room="ready:crossing-inn"]').click();
  expect(await got).toEqual(['ready:crossing-inn', 0, [1, -1], 14, 8]);
});

test('a click and a click set each ready-made room down, one step each', async ({ page }) => {
  await openApp(page);
  await tab(page, 'saved').click();
  const counts = () => page.evaluate(() => { const { doc } = (window as any).__app; return [doc.objects.length, doc.walls.length, doc.lights.length]; });
  const none = await counts(), mid = await mapPoint(page, 12, 9);
  for (const t of await list(page).locator('[data-part="ready"] .room-tile').all()) {
    const id = (await t.getAttribute('data-room'))!;
    await t.click();
    await taken(page);
    expect(await inHand(page)).toBe(id);
    await page.mouse.click(mid.x, mid.y);
    const now = await counts();
    expect([now[0] > 0, now[1] > 0, now[2] > 0], id).toEqual([true, id !== 'ready:campsite', true]);
    expect(await inHand(page), id).toBeNull();
    await page.evaluate(() => (window as any).__app.undo());
    expect(await counts(), id).toEqual(none);
  }
});

test('picking Select keeps Saved open, Paint shows the textures', async ({ page }) => {
  await withRooms(page, 'Kitchen');
  await page.locator('[data-tool="select"]').click();
  await expect(tab(page, 'saved')).toHaveClass(/active/);
  await page.locator('[data-tool="wall"]').click();
  await tile(page, 'Kitchen').click();
  await expect(tile(page, 'Kitchen')).toHaveClass(/active/);
  await expect(tab(page, 'saved')).toHaveClass(/active/);
  await page.locator('[data-tool="brush"]').click();
  await expect(tab(page, 'ground')).toHaveClass(/active/);
  expect(await inHand(page)).toBeNull();
});

for (const theme of ['dark', 'light']) {
  test(`with Large text on a small window nothing is cut off: ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await withRooms(page, 'Kitchen', 'W'.repeat(60));
    await page.evaluate((theme) => (window as any).__settings.set({ textSize: 'large', theme }), theme);
    const tops = await page.locator('aside.library .tab').evaluateAll((bs) => bs.map((b) => [b.getBoundingClientRect().top, b.scrollWidth <= b.clientWidth, b.getBoundingClientRect().height < 45]));
    expect(tops).toHaveLength(3);
    for (const t of tops) expect(t).toEqual([tops[0][0], true, true]);
    const box = (await list(page).boundingBox())!;
    for (const t of await tiles(page).all()) { const b = (await t.boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width); }
    expect(await list(page).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    for (const b of await page.locator('aside.library .foot-buttons button:visible').all()) expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= e.closest('aside')!.getBoundingClientRect().right)).toBe(true);
    // A long name is shortened on the tile and whole in its tip.
    await expect(tiles(page).first()).toHaveAttribute('title', `${'W'.repeat(60)}, 4 × 3 squares`);
  });
}
