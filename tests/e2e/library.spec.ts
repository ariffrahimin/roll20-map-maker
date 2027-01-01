import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, openApp, pixelAtGrid, resetView } from './helpers';

const slots = (page: Page) => page.evaluate(() => [...(window as any).__app.doc.layers[0].ground.slots]);

async function clickMap(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

test('objects tab is the default and places on click', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('aside.library [data-tab-button="object"]')).toHaveClass(/active/);
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await clickMap(page, 5, 5);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('a texture goes into a free slot and arms Paint', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tab-button="ground"]').click();
  await expect(page.locator('aside.library .slots button.slot')).toHaveCount(1);
  await page.locator('aside.library [data-asset="starter:dirt"]').click();
  await expect(page.locator('aside.library .slots button.slot[data-slot="1"]')).toBeVisible();
  expect((await slots(page))[1]).toBe('starter:dirt');
  expect(await page.evaluate(() => [(window as any).__app.activeTool.id, (window as any).__app.tools.brush.slot])).toEqual(['brush', 1]);
  // Choosing a texture already on the map just chooses its slot.
  await page.locator('aside.library [data-asset="starter:grass"]').click();
  expect(await page.evaluate(() => (window as any).__app.tools.brush.slot)).toBe(0);
  expect((await slots(page)).filter(Boolean)).toHaveLength(2);
});

test('ninth texture asks which to replace', async ({ page }) => {
  await openApp(page);
  const ninth = await page.evaluate(() => {
    const app = (window as any).__app;
    const ids = app.library.list('ground').map((m: any) => m.id);
    ids.slice(0, 8).forEach((id: string, i: number) => (app.doc.layers[0].ground.slots[i] = id));
    app.refresh();
    return ids[8];
  });
  const before = await slots(page);
  await page.locator('[data-tab-button="ground"]').click();
  await page.locator(`aside.library [data-asset="${ninth}"]`).click();
  await expect(page.locator('div.menu [data-action^="replace-slot-"]')).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(page.locator('div.menu')).toHaveCount(0);
  expect(await slots(page)).toEqual(before);
  // Choosing one replaces that slot.
  await page.locator(`aside.library [data-asset="${ninth}"]`).click();
  await page.locator('div.menu [data-action="replace-slot-3"]').click();
  expect((await slots(page))[3]).toBe(ninth);
});

test('swap texture replaces everywhere', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers[0].ground.slots[1] = 'starter:dirt';
    app.doc.layers[0].ground.weights[0][1] = 255;
    app.refresh();
  });
  await page.locator('[data-tab-button="ground"]').click();
  await page.locator('aside.library [data-slot-menu="1"]').click();
  await page.locator('div.menu button[data-item="Swap texture…"]').click();
  await page.locator('aside.library .asset-list [data-asset="starter:flagstone"]').click();
  await expect(page.locator('dialog')).toContainText('Everywhere it is painted will change');
  await page.click('dialog button[data-value="ok"]');
  expect((await slots(page))[1]).toBe('starter:flagstone');
  // Undo puts it back.
  await page.evaluate(() => (window as any).__app.undo());
  expect((await slots(page))[1]).toBe('starter:dirt');
});

test('search and source chips filter the tiles; no match says so', async ({ page }) => {
  await openApp(page);
  const tiles = page.locator('aside.library .asset-list:not([hidden]) .asset-tile');
  const all = await tiles.count();
  await page.locator('[data-library-search]').fill('ches');
  await expect(tiles).toHaveCount(1);
  await page.locator('[data-library-search]').fill('zzzz');
  await expect(tiles).toHaveCount(0);
  await expect(page.locator('aside.library p.no-matches')).toBeVisible();
  await page.locator('[data-library-search]').fill('');
  await expect(tiles).toHaveCount(all);
  await expect(page.locator('[data-group-chip=""]')).toHaveClass(/active/);
  await page.locator('[data-group-chip="Basics"]').click();
  // Buildings, dungeon props, furniture and outdoor pieces have their own chips.
  await expect(tiles).toHaveCount(5);
  await page.locator('[data-group-chip="Buildings"]').click();
  await expect(tiles).toHaveCount(9);
  await page.locator('[data-group-chip="Dungeon"]').click();
  await expect(tiles).toHaveCount(19);
  await page.locator('[data-group-chip="Furniture"]').click();
  await expect(tiles).toHaveCount(30);
  await page.locator('[data-group-chip="Outdoors"]').click();
  await expect(tiles).toHaveCount(26);
});

test('Paint shows the textures with the current one marked, Select the objects; other tools leave the tab alone', async ({ page }) => {
  await openApp(page);
  const tab = (t: string) => page.locator(`aside.library [data-tab-button="${t}"]`), search = page.locator('[data-library-search]');
  await tab('ground').click();
  await page.click('aside.library [data-asset="starter:dirt"]');
  await page.click('[data-tool="select"]');
  await search.fill('barr');
  await page.click('[data-tool="wall"]');
  await expect(tab('object')).toHaveClass(/active/);
  await expect(search).toHaveValue('barr');
  await page.click('[data-tool="brush"]');
  await expect(tab('ground')).toHaveClass(/active/);
  await expect(search).toHaveValue('');
  await expect(page.locator('aside.library .asset-tile.active')).toHaveAttribute('data-asset', 'starter:dirt');
  await search.fill('dirt');
  await page.click('[data-tool="room"]');
  await expect(tab('ground')).toHaveClass(/active/);
  await expect(search).toHaveValue('dirt');
  // The tab doesn't change, so what was searched for stays.
  await page.click('[data-tool="brush"]');
  await expect(search).toHaveValue('dirt');
  await search.blur();
  await page.keyboard.press('v');
  await expect(tab('object')).toHaveClass(/active/);
  await expect(search).toHaveValue('');
  // Also when the tool is on already.
  await tab('ground').click();
  await page.keyboard.press('v');
  await expect(tab('object')).toHaveClass(/active/);
  await page.keyboard.press('b');
  await tab('object').click();
  await page.keyboard.press('b');
  await expect(tab('ground')).toHaveClass(/active/);
});

test('an object picked among the search results leaves the search as it was', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('b');
  await page.click('[data-tab-button="object"]');
  await page.locator('[data-library-search]').fill('barr');
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await expect(page.locator('[data-library-search]')).toHaveValue('barr');
  await expect(page.locator('aside.library [data-asset="starter:barrel"]')).toHaveClass(/active/);
});

test('Duplicate, Paste and a click in the Layers panel leave the tab and the search alone while Select is on', async ({ page }) => {
  await openApp(page);
  const search = page.locator('[data-library-search]'), texturesStay = async () => {
    await expect(page.locator('aside.library [data-tab-button="ground"]')).toHaveClass(/active/);
    await expect(search).toHaveValue('sto');
  };
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await clickMap(page, 5, 5);
  await page.locator('[data-tab-button="ground"]').click();
  await search.fill('sto');
  await search.blur();
  await page.keyboard.press('Control+d');
  await texturesStay();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await texturesStay();
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(3);
  await page.evaluate(() => (window as any).__app.select([]));
  const items = page.locator('li.layer-item'), expand = page.locator('li.layer-row[data-layer="objects"] [data-action="expand"]');
  if ((await expand.getAttribute('aria-expanded')) === 'false') await expand.click();
  await items.first().click();
  expect(await page.evaluate(() => (window as any).__app.selected().length)).toBe(1);
  await texturesStay();
});

const shown = (page: Page) => page.locator('aside.library .asset-list:not([hidden]) .asset-tile');
const search = (page: Page) => page.locator('[data-library-search]');
const answer = (page: Page) => page.locator('aside.library .library-answer');
const active = (page: Page, tab: string) => expect(page.locator(`aside.library [data-tab-button="${tab}"]`)).toHaveClass(/active/);

test('other words find things, and each object says how big it is', async ({ page }) => {
  await openApp(page);
  await search(page).fill('fire');
  expect((await shown(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.asset!.slice(8)))).sort()).toEqual(['brazier', 'campfire', 'forge', 'hearth', 'stove', 'torch-stand']);
  await expect(answer(page)).toBeHidden();
  await search(page).fill('house');
  await expect(shown(page).first().locator('.asset-size')).toHaveText('6 × 8');
  await expect(shown(page).first()).toHaveAttribute('title', 'House, 6 × 8 squares');
  const file = await page.evaluate(async () => { const w = window as any; w.__app.setTool('select'); return JSON.stringify([...w.__app.library.list('object'), ...w.__app.library.list('ground')]); });
  expect(file).not.toContain('chimney');
});

test('nothing found says where to look', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-group-chip="Dungeon"]').click();
  await search(page).fill('house');
  await expect(answer(page).locator('.no-matches span')).toHaveText('No matches in Dungeon');
  await expect(answer(page).locator('[data-search-other-tab]')).toHaveText('1 in Saved'); // the ready-made inn
  await page.locator('[data-search-everything]').click();
  await expect(shown(page)).toHaveCount(2); // the house, and the gatehouse
  await expect(page.locator('[data-group-chip=""]')).toHaveClass(/active/);
  await search(page).fill('snow');
  await expect(answer(page).locator('.no-matches span')).toHaveText('No matches');
  await expect(page.locator('[data-search-other-tab]')).toHaveText('1 in Textures');
  await page.locator('[data-search-other-tab]').click();
  await active(page, 'ground');
  await expect(search(page)).toHaveValue('snow');
  await expect(shown(page)).toHaveCount(1);
  await search(page).fill('throne');
  await expect(page.locator('[data-search-other-tab]')).toHaveText('1 in Objects');
  await search(page).fill('zzzz');
  await expect(answer(page)).toHaveText('No matches');
});

test('things that are not pictures are pointed to, and the button goes there', async ({ page }) => {
  await openApp(page);
  const now = () => page.evaluate(() => { const { activeTool, tools } = (window as any).__app; return [activeTool.id, tools.wall.kind, tools.room.shape]; });
  await search(page).fill('window');
  await expect(answer(page)).toContainText('Doors, windows and openings are in the Walls tool.');
  await page.locator('[data-open-tool]').click();
  expect(await now()).toEqual(['wall', 'window', 'box']);
  await expect(page.locator('aside.properties [data-kind="window"]')).toHaveClass(/active/);
  // The tool is on already: its panel follows all the same.
  await search(page).fill('door');
  await expect(shown(page)).toHaveCount(2); // Door frame and Trapdoor stay in the results
  await page.locator('[data-open-tool]').click();
  expect(await now()).toEqual(['wall', 'door', 'box']);
  await expect(page.locator('aside.properties [data-kind="door"]')).toHaveClass(/active/);
  await search(page).fill('cave');
  await page.locator('[data-open-tool]').click();
  expect(await now()).toEqual(['room', 'door', 'cave']);
  await page.locator('[data-tab-button="ground"]').click();
  await search(page).fill('river');
  await expect(answer(page)).toContainText('Roads and rivers are in the Paths tool.');
  await expect(shown(page)).toHaveCount(1); // and Water below it
  await page.locator('[data-open-tool]').click();
  expect((await now())[0]).toBe('path');
});

test('the search and "Add art folder…" stay in sight while the pictures scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await openApp(page);
  await page.evaluate(() => (window as any).__settings.set({ textSize: 'large' }));
  const list = page.locator('aside.library .asset-list[data-tab="object"]');
  await list.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  expect(await list.evaluate((e) => [e.scrollTop > 200, e.clientHeight > 150])).toEqual([true, true]);
  for (const sel of ['[data-library-search]', 'button.add-folder', '.library-footer']) {
    expect(await page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), sel).toBe(true);
  }
  const last = page.locator('aside.library .asset-list[data-tab="object"] .asset-tile').last();
  await expect(last).toBeInViewport({ ratio: 1 });
  // Another search starts from the top.
  await search(page).fill('t');
  expect(await list.evaluate((e) => e.scrollTop)).toBe(0);
});

test('textures of one group show no group buttons; an added picture has no .png', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('aside.library .chips')).toBeVisible();
  await page.locator('[data-tab-button="ground"]').click();
  await expect(page.locator('aside.library .chips')).toBeHidden();
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.evaluate(() => { const { library } = (window as any).__app, m = library.get('user:red'); library.addEmbedded('user:red', { ...m, name: 'Red box.png' }, library.bytes('user:red')); });
  await page.locator('[data-tab-button="object"]').click();
  await expect(page.locator('aside.library [data-asset="user:red"] span').first()).toHaveText('Red box');
});

/** Adds a folder with one picture, half red and half blue, through the Library's button. */
async function addFolder(page: Page, name: string, kind: 'object' | 'ground', pxPerSquare: number, known = ['object', '256']): Promise<string> {
  await page.evaluate(async ([name, second]) => {
    const { platform } = (window as any).__app, c = document.createElement('canvas'), ctx = c.getContext('2d')!;
    c.width = c.height = 512;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = second;
    ctx.fillRect(256, 0, 256, 512);
    const bytes = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))).arrayBuffer());
    platform.pickFolder = async () => ({ id: `/${name}`, label: name });
    platform.listImages = async () => [{ path: `/${name}/a.png`, group: '', name: 'a.png' }];
    platform.readFile = async () => bytes;
  }, [name, kind === 'ground' ? '#0000ff' : '#ff0000']);
  await page.locator('aside.library button.add-folder').click();
  const dialog = page.locator('dialog[open]');
  // What was said about the folder last time is there to change.
  const offers = [await dialog.locator('[name=category]').inputValue(), await dialog.locator('[name=pxPerSquare]').inputValue()];
  await dialog.locator('[name=category]').selectOption(kind);
  await dialog.locator('[name=pxPerSquare]').fill(String(pxPerSquare));
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.locator('h2')).toHaveText(/^Art folder/);
  const said = await dialog.locator('h2').textContent() + ': ' + await dialog.locator('p').textContent();
  await dialog.getByRole('button', { name: 'OK' }).click();
  expect(offers).toEqual(known);
  return said;
}
const shows = async (page: Page, x: number, y: number) => { const { r, g, b } = await pixelAtGrid(page, x, y); return r > 150 && g < 90 && b < 90 ? 'red' : b > 150 && r < 90 ? 'blue' : 'other'; };

test('a corrected number of pixels per square shows on the map at once, for objects, textures and roads, and is no step to undo', async ({ page }) => {
  await openApp(page);
  expect(await addFolder(page, 'crates', 'object', 256)).toBe('Art folder added: Added 1 image.');
  expect(await addFolder(page, 'floors', 'ground', 256)).toBe('Art folder added: Added 1 image.');
  await page.evaluate(() => {
    const app = (window as any).__app, own = (kind: string) => app.library.list(kind).find((m: any) => m.id.startsWith('user:')).id;
    app.doc.layers[0].ground.slots[0] = own('ground');
    app.doc.objects.push({ id: 'big', asset: own('object'), pos: { x: 6, y: 6 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.doc.paths = [{ id: 'road', points: [{ x: 1, y: 9.5 }, { x: 9, y: 9.5 }], ...(window as any).__pathDefaults(), texture: own('ground'), style: 'custom', width: 1.5 }];
    app.refresh();
  });
  await resetView(page);
  // Two squares wide, so its edge is one square from the middle; the texture turns blue after one square.
  await expect.poll(async () => [await shows(page, 5.3, 6), await shows(page, 1.5, 3), await shows(page, 5.5, 9.5)]).toEqual(['red', 'blue', 'blue']);
  await page.keyboard.press('b');
  await page.keyboard.press('v');
  const steps = () => page.evaluate(() => (window as any).__app.history.canUndo());
  const before = await steps();
  expect(await addFolder(page, 'crates', 'object', 512, ['object', '256'])).toBe('Art folder changed: Changed 1 image to 512 pixels per square. Pieces on your maps change size too.');
  expect(await addFolder(page, 'floors', 'ground', 128, ['ground', '256'])).toBe('Art folder changed: Changed 1 image to 128 pixels per square. Pieces on your maps change size too.');
  await resetView(page);
  await expect.poll(async () => [await shows(page, 5.7, 6), await shows(page, 1.5, 3), await shows(page, 5.5, 9.5)]).toEqual(['red', 'red', 'red']);
  expect(await shows(page, 6.7, 6)).toBe('blue');
  expect(await steps()).toBe(before);
});
