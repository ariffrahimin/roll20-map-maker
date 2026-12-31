import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, menuAction, openApp, openMapSwitcher, pixelAtGrid, pixelsAtGrid, resetView, type RGB } from './helpers';
import { SECOND, website } from './packSite';

const LAWN = 'pack:small-pack:test-lawn', TREE = 'pack:small-pack:test-tree', HOUSE = 'pack:small-pack:test-house', CIRCLE = 'pack:small-pack:test-circle';
const GREEN = { r: 0x4f, g: 0x7a, b: 0x3a }, GREY = { r: 0x77, g: 0x77, b: 0x77 };
const near = (a: RGB, b: RGB) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 40;
const tab = (page: Page, t: string) => page.locator(`aside.library [data-tab-button="${t}"]`);
const tile = (page: Page, id: string) => page.locator(`aside.library .asset-tile[data-asset="${id}"]`);
const bring = (page: Page) => page.evaluate(async () => {
  const { packs } = (window as any).__app;
  await packs.look();
  return packs.download('small-pack');
});
const settled = (page: Page) => page.evaluate(() => (window as any).__app.renderer.settled());

/** Puts things on the map as they are saved, and draws them. */
async function put(page: Page, objects: { asset: string; x: number; y: number; variant?: number; z?: number }[], ground?: string) {
  await page.evaluate(async ([objects, ground]) => {
    const app = (window as any).__app;
    if (ground) app.doc.layers[0].ground.slots[0] = ground;
    objects.forEach((o, i) => app.doc.objects.push({ id: `p${i}`, asset: o.asset, pos: { x: o.x, y: o.y }, rotation: 0, scale: 1, flipX: false, z: o.z ?? i, layer: 'objects', variant: o.variant ?? 0 }));
    app.refresh();
    app.markGroundDirty();
    await app.renderer.settled();
  }, [objects, ground] as const);
}
const projectBytes = (page: Page): Promise<number[]> => page.evaluate(() => {
  const app = (window as any).__app;
  return Array.from((window as any).__project.saveProjectArchive({ name: 'Prep', maps: [{ id: 'abcd1234', name: app.doc.name, doc: app.doc }] }, app.library.userAssets()) as Uint8Array);
});
async function openProject(page: Page, bytes: number[]) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => void (window as any).__shell.actions.open())]);
  await chooser.setFiles({ name: 'prep.mapproject', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  await expect.poll(() => page.evaluate(() => (window as any).__shell.actions.session?.name)).toBe('Prep');
  await settled(page);
}

test('nothing goes to the website before its list is asked for', async ({ page }) => {
  const site = await website(page);
  await openApp(page);
  await page.evaluate(() => (window as any).__app.packs.ready);
  for (const t of ['ground', 'saved', 'object']) await tab(page, t).click();
  expect(site.asked).toEqual([]);
  expect(await bring(page)).toBe('done');
  expect(site.asked).toEqual(['packs.json', 'small-pack-1.zip'].map((f) => `https://map-maker-site.pages.dev/packs/${f}`));
});

test('a pack that came down is in the Library, and its words find its pieces', async ({ page }) => {
  await website(page);
  await openApp(page);
  await tab(page, 'object').click();
  await bring(page);
  await page.locator('[data-group-chip="Small pack"]').click();
  await expect(page.locator('aside.library .asset-list[data-tab="object"] .asset-tile')).toHaveCount(3);
  await expect(tile(page, HOUSE)).toHaveText("Tester's house3 × 4");
  await expect.poll(() => tile(page, HOUSE).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(192);
  await tab(page, 'ground').click();
  await expect(tile(page, LAWN)).toBeVisible();
  await tab(page, 'object').click();
  await page.locator('[data-library-search]').fill('oak');
  await expect(tile(page, TREE)).toBeVisible();
});

test("a pack's pieces are drawn in their own versions, with a shadow, and what lies flat goes under the rest", async ({ page }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await resetView(page);
  await put(page, [{ asset: TREE, x: 5, y: 5 }], LAWN);
  // The tree's leaves are a red disc beside its dark middle; its shadow falls beyond them.
  const [leaf, shade, bare] = await pixelsAtGrid(page, [[5.5, 5.3], [5.72, 5.74], [9.2, 9.2]]);
  expect(near(leaf, { r: 0xc0, g: 0x30, b: 0x30 })).toBe(true);
  expect(shade.r + shade.g + shade.b).toBeLessThan(bare.r + bare.g + bare.b - 15);
  await page.evaluate(() => (window as any).__app.select(['p0']));
  await expect(page.locator('[data-object-version-label]')).toHaveText('Version 1 of 3');
  await page.evaluate(() => { const w = window as any, o = w.__app.doc.objects[0]; o.variant = 1; w.__app.select([]); w.__app.refresh(); return w.__app.renderer.settled(); });
  expect(near(await pixelAtGrid(page, 5.5, 5.3), { r: 0x30, g: 0x50, b: 0xc0 })).toBe(true);
  await page.evaluate(() => (window as any).__app.select(['p0']));
  await expect(page.locator('[data-object-version-label]')).toHaveText('Version 2 of 3');
  // A circle is set down after a crate, over it, and goes beneath.
  await page.evaluate(() => { const app = (window as any).__app, r = app.renderer.canvas.getBoundingClientRect(), at = (x: number, y: number) => { const s = app.renderer.viewport.gridToScreen({ x, y }); return { x: r.left + s.x, y: r.top + s.y }; };
    app.dropAsset('starter:crate', at(9.5, 5.5)); app.dropAsset('pack:small-pack:test-circle', at(9.5, 5.5)); });
  const z = await page.evaluate(() => Object.fromEntries((window as any).__app.doc.objects.map((o: any) => [o.asset, o.z])));
  expect(z[CIRCLE]).toBeLessThan(z['starter:crate']);
});

test('the pack is there the next time without the website, with its map and its room', async ({ page }) => {
  const site = await website(page);
  await openApp(page);
  await bring(page);
  site.asked.length = 0;
  await page.reload();
  await openApp(page);
  await openMapSwitcher(page);
  await page.click('[data-action="new"]');
  const cards = page.locator('dialog label.template-card'), card = cards.nth(1);
  await expect(cards).toHaveCount(15);
  await expect(card).toContainText('Small pack · 14 × 12 squares');
  await expect.poll(() => card.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(140);
  await card.click();
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('Test glade');
  await page.click('dialog button[data-value="ok"]');
  await expect.poll(() => page.evaluate(() => { const d = (window as any).__app.doc; return [d.name, d.width, d.height, d.objects.length]; })).toEqual(['Test glade', 14, 12, 4]);
  await settled(page);
  expect(near(await pixelAtGrid(page, 7.2, 1.2), GREEN)).toBe(true);

  await tab(page, 'saved').click();
  const part = page.locator('.saved-rooms [data-part="small-pack"]');
  await expect(part.getByRole('heading', { name: 'Small pack' })).toBeVisible();
  await part.locator('.room-tile').click();
  await expect(page.locator('[data-set-down]')).toBeVisible();
  const at = await page.evaluate(() => { const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x: 7, y: 6 }), r = app.renderer.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; });
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.filter((o: any) => ['pack:small-pack:test-circle', 'starter:chest'].includes(o.asset)).length)).toBe(2);
  // Search finds the room too, by its word.
  await page.locator('[data-library-search]').fill('cell');
  await expect(part).toBeVisible();
  await page.locator('[data-library-search]').fill('kitchen');
  await expect(part).toBeHidden();
  expect(site.asked).toEqual([]);
});

test("a pack's map with floors comes as a whole building, as often as one likes, and stays whole without the pack", async ({ page, browser }) => {
  const names = (p: Page) => p.evaluate(() => { const s = (window as any).__shell.actions.session; return s.maps.map((m: any) => `${m.name} ${m.floor?.level}`); });
  await website(page);
  await openApp(page);
  await bring(page);
  const add = async (name?: string) => {
    await openMapSwitcher(page);
    await page.click('[data-action="new"]');
    const card = page.locator('dialog label.template-card[data-template="pack:small-pack:test-tower"]');
    await expect(card).toContainText('Small pack · 10 × 10 squares · 3 floors');
    await expect(page.locator('dialog label.template-card[data-template="pack:small-pack:test-glade"] .template-size')).toHaveText('Small pack · 14 × 12 squares');
    await card.click();
    if (name) await page.fill('dialog input[name="name"]', name);
    await page.click('dialog button[data-value="ok"]');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  };
  await add();
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Test tower');
  await expect(page.locator('.floors-list .floor-row')).toHaveText(['Lookout', 'Ground floor', 'Vault']);
  await add('Old tower');
  const six = ['Test tower, lookout 1', 'Test tower 0', 'Test tower, vault -1', 'Old tower, lookout 1', 'Old tower 0', 'Old tower, vault -1'];
  expect((await names(page)).slice(1)).toEqual(six);
  const buildings = () => page.evaluate(() => new Set((window as any).__shell.actions.session.maps.map((m: any) => m.floor?.building)).size);
  expect(await buildings()).toBe(3);
  // Saved, and opened where the pack isn't.
  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  const file = await download.path(), context = await browser.newContext(), bare = await context.newPage();
  await openApp(bare);
  const [chooser] = await Promise.all([bare.waitForEvent('filechooser'), bare.evaluate(() => void (window as any).__shell.actions.open())]);
  await chooser.setFiles({ name: 'towers.mapproject', mimeType: 'application/octet-stream', buffer: readFileSync(file) });
  await expect.poll(async () => (await names(bare)).slice(1)).toEqual(six);
  const art = await bare.evaluate(() => {
    const app = (window as any).__app, s = (window as any).__shell.actions.session;
    return s.maps.slice(1).map((m: any) => s.mapDoc(m.id).objects.map((o: any) => o.asset).filter((a: string) => a.startsWith('pack:')).map((a: string) => [a.split(':')[2], !!app.library.get(a)]));
  });
  const one = [[['test-circle', true]], [['test-house', true]], [['test-tree', true]]];
  expect(art).toEqual([...one, ...one]);
  await context.close();
});

test('the start screen is on show before a kept pack is read', async ({ page }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get, w = window as any;
    // A frame that starts with the start screen on the page is drawn before the next timer.
    const look = () => (document.querySelector('section.start-screen button') ? setTimeout(() => (w.__startDrawn = true)) : requestAnimationFrame(look));
    requestAnimationFrame(look);
    IDBObjectStore.prototype.get = function (key) {
      if (String(key).startsWith('pack-')) w.__packRead ??= { startDrawn: !!w.__startDrawn };
      return get.call(this, key);
    };
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__packRead);
  expect(await page.evaluate(() => (window as any).__packRead)).toEqual({ startDrawn: true });
  await page.evaluate(() => (window as any).__app.packs.ready);
  expect(await page.evaluate(() => (window as any).__app.packs.maps().length)).toBe(2);
});

test('a project with pack art looks the same where the pack is not', async ({ page, browser }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await put(page, [{ asset: TREE, x: 4, y: 4, variant: 2 }, { asset: CIRCLE, x: 9, y: 4 }, { asset: HOUSE, x: 13, y: 5 }], LAWN);
  await page.evaluate(async (TREE) => {
    const app = (window as any).__app, N = 8, cols = app.doc.width * N, mask = new Uint8Array(cols * app.doc.height * N);
    for (let y = 10 * N; y < 17 * N; y++) mask.fill(1, y * cols + 3 * N, y * cols + 25 * N);
    app.doc.scatter = [{ id: 'wood', preset: 'custom', picks: [{ asset: TREE, more: false }], density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 3, mask }];
    app.refresh();
    await app.renderer.settled();
  }, TREE);
  const look = async (p: Page) => { await p.mouse.move(2, 2); await frames(p); return decodePng(await p.locator('canvas').first().screenshot()); };
  const bytes = await projectBytes(page), context = await browser.newContext(), bare = await context.newPage();
  await openApp(bare);
  expect(await bare.evaluate(() => (window as any).__app.library.list('object').filter((m: any) => m.id.startsWith('pack:')).length)).toBe(0);
  await openProject(bare, bytes);
  await expect(bare.locator('dialog')).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.renderer.viewport.fit((window as any).__app.doc, (window as any).__app.renderer.screenSize.width, (window as any).__app.renderer.screenSize.height));
  await bare.evaluate(() => (window as any).__app.renderer.viewport.fit((window as any).__app.doc, (window as any).__app.renderer.screenSize.width, (window as any).__app.renderer.screenSize.height));
  await page.evaluate(() => (window as any).__app.refresh());
  await bare.evaluate(() => (window as any).__app.refresh());
  await expect(bare.locator('.notice:visible')).toHaveCount(0);
  const [a, b] = [await look(page), await look(bare)];
  expect([b.width, b.height]).toEqual([a.width, a.height]);
  let differ = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 12) differ++;
  expect(differ).toBe(0);
  await context.close();
});

test('a new version of the pack shows at once on the map and in the Library, also in place of what a project carries', async ({ page }) => {
  const site = await website(page);
  await openApp(page);
  await bring(page);
  await put(page, [], LAWN);
  await resetView(page);
  await tab(page, 'ground').click();
  const colour = () => tile(page, LAWN).locator('img').evaluate(async (i: HTMLImageElement) => { await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d')!; x.drawImage(i, 0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data; return { r, g, b }; });
  expect([near(await pixelAtGrid(page, 3.2, 3.2), GREEN), near(await colour(), GREY)]).toEqual([true, false]);
  const first = await projectBytes(page);
  site.zip = SECOND;
  expect(await bring(page)).toBe('done');
  await settled(page);
  expect([near(await pixelAtGrid(page, 3.2, 3.2), GREY), near(await colour(), GREY)]).toEqual([true, true]);
  await openProject(page, first);
  await resetView(page);
  expect([near(await pixelAtGrid(page, 3.2, 3.2), GREY), near(await colour(), GREY)]).toEqual([true, true]);
});

test('a map that lost its pack pictures shows them as soon as the pack is there', async ({ page }) => {
  await website(page);
  await openApp(page);
  await put(page, [{ asset: TREE, x: 5.5, y: 5.5 }], LAWN);
  await page.evaluate(async (LAWN) => {
    const app = (window as any).__app;
    app.doc.paths = [{ id: 'way', points: [{ x: 1, y: 9.5 }, { x: 12, y: 9.5 }], style: 'custom', texture: LAWN, width: 2, edges: 0, bank: false, layer: 'objects' }];
    app.refresh();
    await app.renderer.settled();
  }, LAWN);
  await resetView(page);
  const [LAWN_AT, WAY_AT, TREE_AT] = [[2.2, 3.2], [8.2, 9.3], [5.7, 5.3]];
  const now = () => pixelsAtGrid(page, [LAWN_AT, WAY_AT, TREE_AT] as any);
  const before = await now();
  expect(before.map((p: RGB) => near(p, GREEN))).toEqual([false, false, false]);
  await bring(page);
  await settled(page);
  await frames(page, 2);
  const after = await now();
  expect([near(after[0], GREEN), near(after[1], GREEN)]).toEqual([true, true]);
  await page.evaluate(async () => { const app = (window as any).__app; app.setDoc(app.doc); await app.renderer.settled(); });
  await frames(page, 2);
  // As a map drawn from the start with the pack there.
  expect(after).toEqual(await now());
});

test('what the project uses stays when the pack goes, and no tool still holds a piece of it', async ({ page }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await put(page, [{ asset: TREE, x: 5, y: 5 }]);
  const held = await page.evaluate(async ([LAWN, HOUSE, TREE, CIRCLE]) => {
    const app = (window as any).__app, { room, path, scatter, select } = app.tools;
    room.floor = room.caveFloor = LAWN;
    path.settings = { style: 'custom', texture: LAWN, width: 3, edges: 0.5, bank: true };
    scatter.settings = { ...scatter.settings, preset: 'custom', picks: [{ asset: CIRCLE, more: false }, { asset: TREE, more: false }] };
    select.startPlacing(HOUSE);
    const was = select.placeAsset;
    await app.packs.remove('small-pack');
    return [was, select.placeAsset, room.floor, room.caveFloor, path.settings.style, path.settings.texture, scatter.settings.picks.map((p: any) => p.asset)];
  }, [LAWN, HOUSE, TREE, CIRCLE]);
  expect(held).toEqual([HOUSE, null, 'starter:flagstone', 'starter:cave-rock', 'river', 'starter:water', [TREE]]);
  await tab(page, 'object').click();
  await expect(tile(page, TREE)).toBeVisible();
  await expect(tile(page, HOUSE)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.platform.appDataList('pack-'))).toEqual([]);
  const bytes = await projectBytes(page);
  await openProject(page, bytes);
  await expect(page.locator('dialog')).toHaveCount(0);
  await resetView(page);
  expect(near(await pixelAtGrid(page, 5.5, 5.3), { r: 0xc0, g: 0x30, b: 0x30 })).toBe(true);
});

test("a pack's room in the hand goes with the pack", async ({ page }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await tab(page, 'saved').click();
  await page.locator('[data-part="small-pack"] .room-tile').click();
  await expect(page.locator('[data-set-down]')).toBeVisible();
  await page.evaluate(() => (window as any).__app.packs.remove('small-pack'));
  expect(await page.evaluate(() => (window as any).__app.roomInHand)).toBeNull();
  await expect(page.locator('[data-part="small-pack"]')).toHaveCount(0);
});

test("the export blocks sight at a pack house's walls", async ({ page }) => {
  await website(page);
  await openApp(page);
  await bring(page);
  await put(page, [{ asset: HOUSE, x: 7.5, y: 6 }]);
  const lines = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'uvtt', ppg: 70, format: 'png' });
    return JSON.parse(new TextDecoder().decode(r.data)).line_of_sight as { x: number; y: number }[][];
  });
  const at = lines.flat();
  // The box of the picture, 16 px in from its edges at 64 px a square.
  expect([Math.min(...at.map((p) => p.x)), Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.x)), Math.max(...at.map((p) => p.y))].map((n) => Math.round(n * 100) / 100)).toEqual([6.25, 4.25, 8.75, 7.75]);
});

test('a kept pack that is damaged is told at the start', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__app.platform.appDataWrite('pack-haunted-valley.zip', new Uint8Array(200)));
  await page.reload();
  const dialog = page.locator('dialog[open]');
  await expect(dialog.locator('h2')).toHaveText('Some art packs could not be loaded');
  await expect(dialog).toContainText("Haunted Valley can't be read. Open Art packs… and download it again. Your projects keep the pictures they use.");
});
