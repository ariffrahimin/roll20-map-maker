import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, addSolidAsset, openApp, menuAction, openMapSwitcher } from './helpers';

const mapNames = (page: Page) => page.evaluate(() => (window as any).__shell.actions.session.maps.map((m: any) => m.name) as string[]);
const isDirty = (page: Page) => page.evaluate(() => (window as any).__shell.actions.session.dirty as boolean);
const row = (page: Page, name: string) => page.locator('section.map-switcher li.map').filter({ has: page.locator('.map-name', { hasText: new RegExp(`^${name}`) }) });
const menuItem = (page: Page, label: string) => page.locator(`div.menu button[data-item="${label}"]`);

async function choose(page: Page, name: string, item: string, how: 'button' | 'right-click' = 'button') {
  await openMapSwitcher(page);
  if (how === 'button') await row(page, name).locator('button.map-menu').click();
  else await row(page, name).click({ button: 'right' });
  await menuItem(page, item).click();
}

async function addMap(page: Page, name: string) {
  await page.evaluate((name) => (window as any).__shell.actions.session.addMap((window as any).__mapDoc.createMap({ name, width: 6, height: 5 })), name);
}

async function at(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}

const groundHash = (page: Page) => page.evaluate(() => {
  let h = 0;
  for (const arr of (window as any).__app.doc.layers[0].ground.weights) for (let i = 0; i < arr.length; i++) h = (h * 31 + arr[i]) | 0;
  return h;
});

test('New map adds a map and switches to it; clicking the first map switches back with its painting intact', async ({ page }) => {
  await openApp(page);
  const panel = page.locator('section.map-switcher');
  await openMapSwitcher(page);
  await expect(panel.locator('[data-action="rename-project"]')).toHaveText('Untitled project');
  await openMapSwitcher(page);
  await expect(page.locator('[data-action="new"]')).toHaveCount(1);

  // Paint a stripe of flagstone on the first map.
  await page.click('[data-tab-button="ground"]');
  await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:flagstone"]');
  const a = await at(page, 4, 4), b = await at(page, 10, 4);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
  const painted = await groundHash(page);

  await openMapSwitcher(page);
  await panel.locator('[data-action="new"]').click();
  await page.fill('dialog input[name="name"]', 'Second');
  await page.fill('dialog input[name="width"]', '8');
  await page.fill('dialog input[name="height"]', '6');
  await page.click('dialog button[data-value="ok"]');
  expect(await mapNames(page)).toEqual(['Untitled map', 'Second']);
  await openMapSwitcher(page);
  await expect(panel.locator('li.map.active')).toContainText('Second');
  await expect(page).toHaveTitle('Map Maker — Untitled project — Second •');
  expect(await page.evaluate(() => (window as any).__app.doc.width)).toBe(8);

  await openMapSwitcher(page);
  await row(page, 'Untitled map').click();
  await openMapSwitcher(page);
  await expect(panel.locator('li.map.active')).toContainText('Untitled map');
  await expect(page).toHaveTitle('Map Maker — Untitled project — Untitled map •');
  expect(await page.evaluate(() => (window as any).__app.doc.width)).toBe(30);
  expect(await groundHash(page)).toBe(painted);
});

test('Rename, Duplicate (Copy of …), Move up/down and Delete (with confirm) work from the menu and right-click', async ({ page }) => {
  await openApp(page);
  await choose(page, 'Untitled map', 'Rename');
  await expect(page.locator('dialog h2')).toHaveText('Rename map');
  await page.fill('dialog input[name="name"]', 'Tavern');
  await page.click('dialog button[data-value="ok"]');
  expect(await mapNames(page)).toEqual(['Tavern']);
  await expect(page).toHaveTitle('Map Maker — Untitled project — Tavern •');
  await expect(page.locator('aside.properties section', { has: page.locator('h2', { hasText: /^Map$/ }) }).locator('input[type="text"]')).toHaveValue('Tavern');

  await choose(page, 'Tavern', 'Duplicate', 'right-click');
  expect(await mapNames(page)).toEqual(['Tavern', 'Copy of Tavern']);
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).toContainText('Copy of Tavern');

  // Painting the copy leaves the original's ground as it was.
  const tavernGround = await groundHash(page);
  await page.click('[data-tab-button="ground"]');
  await page.click('[data-tab="ground"] .asset-tile[data-asset="starter:flagstone"]');
  const a = await at(page, 4, 4), b = await at(page, 10, 4);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
  const copyGround = await groundHash(page);
  expect(copyGround).not.toBe(tavernGround);
  await openMapSwitcher(page);
  await row(page, 'Tavern').click();
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).toContainText('Tavern');
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).not.toContainText('Copy of');
  expect(await groundHash(page)).toBe(tavernGround);
  await openMapSwitcher(page);
  await row(page, 'Copy of Tavern').click();
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).toContainText('Copy of Tavern');
  expect(await groundHash(page)).toBe(copyGround);

  await addMap(page, 'Cellar');
  await openMapSwitcher(page);
  await expect(page.locator('li.map')).toHaveCount(3);
  await choose(page, 'Cellar', 'Move up', 'right-click');
  expect(await mapNames(page)).toEqual(['Tavern', 'Cellar', 'Copy of Tavern']);

  // The first map can't move up; Esc closes the menu.
  await openMapSwitcher(page);
  await row(page, 'Tavern').locator('button.map-menu').click();
  await expect(menuItem(page, 'Move up')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('div.menu')).toHaveCount(0);
  // A click outside closes it too.
  await openMapSwitcher(page);
  await row(page, 'Tavern').click({ button: 'right' });
  await expect(page.locator('div.menu')).toHaveCount(1);
  await openMapSwitcher(page);
  await page.locator('section.map-switcher [data-action="rename-project"]').hover();
  await page.mouse.click(700, 450);
  await expect(page.locator('div.menu')).toHaveCount(0);

  await choose(page, 'Tavern', 'Move down');
  expect(await mapNames(page)).toEqual(['Cellar', 'Tavern', 'Copy of Tavern']);

  await choose(page, 'Copy of Tavern', 'Delete');
  await expect(page.locator('dialog')).toContainText('Delete map “Copy of Tavern”? This can\'t be undone.');
  await expect(page.locator('dialog button[data-value="ok"]')).toHaveText('Delete');
  await page.click('dialog button[data-value="cancel"]');
  expect(await mapNames(page)).toEqual(['Cellar', 'Tavern', 'Copy of Tavern']);
  await choose(page, 'Copy of Tavern', 'Delete', 'right-click');
  await page.click('dialog button[data-value="ok"]');
  expect(await mapNames(page)).toEqual(['Cellar', 'Tavern']);
  await openMapSwitcher(page);
  await expect(page.locator('li.map')).toHaveCount(2);

  // Rename project from its name above the list.
  await openMapSwitcher(page);
  await page.click('section.map-switcher [data-action="rename-project"]');
  await expect(page.locator('dialog h2')).toHaveText('Rename project');
  await page.fill('dialog input[name="name"]', 'Crossing');
  await page.click('dialog button[data-value="ok"]');
  await openMapSwitcher(page);
  await expect(page.locator('section.map-switcher [data-action="rename-project"]')).toHaveText('Crossing');
  await expect(page).toHaveTitle(/^Map Maker — Crossing — /);
});

test('the last map can\'t be deleted', async ({ page }) => {
  await openApp(page);
  await openMapSwitcher(page);
  await row(page, 'Untitled map').locator('button.map-menu').click();
  await expect(menuItem(page, 'Delete')).toBeDisabled();
  await expect(menuItem(page, 'Delete')).toHaveAttribute('title', 'A project needs at least one map');
  await page.keyboard.press('Escape');
  await addMap(page, 'Second');
  await openMapSwitcher(page);
  await row(page, 'Untitled map').locator('button.map-menu').click();
  await expect(menuItem(page, 'Delete')).toBeEnabled();
});

test('Import map… adds a .battlemap as a new map and an image both maps use is saved once', async ({ page }, info) => {
  await openApp(page);
  await addSolidAsset(page, 'user:shared', '#ff0000');
  const bytes = await page.evaluate(() => {
    const app = (window as any).__app;
    const obj = (id: string) => ({ id, asset: 'user:shared', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.doc.objects.push(obj('a'));
    app.refresh();
    const crypt = (window as any).__mapDoc.createMap({ name: 'Crypt', width: 6, height: 5 });
    crypt.objects.push(obj('b'));
    return Array.from((window as any).__project.saveProject(crypt, app.library.userAssets()) as Uint8Array);
  });

  // A file that isn't a map changes nothing.
  await openMapSwitcher(page);
  let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="import-map"]')]);
  await chooser.setFiles({ name: 'junk.battlemap', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(page.locator('dialog')).toContainText('This file is not a map project.');
  await page.click('dialog button[data-value="ok"]');
  expect(await mapNames(page)).toEqual(['Untitled map']);
  expect(await isDirty(page)).toBe(false);

  await openMapSwitcher(page);
  [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="import-map"]')]);
  await chooser.setFiles({ name: 'crypt.battlemap', mimeType: 'application/zip', buffer: Buffer.from(bytes) });
  await openMapSwitcher(page);
  await expect(page.locator('li.map')).toHaveCount(2);
  expect(await mapNames(page)).toEqual(['Untitled map', 'Crypt']);
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).toContainText('Crypt');
  await expect(page).toHaveTitle('Map Maker — Untitled project — Crypt •');

  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  const path = info.outputPath('imported.mapproject');
  await download.saveAs(path);
  await actionsIdle(page);
  const files = unzipSync(readFileSync(path));
  expect(JSON.parse(strFromU8(files['project.json'])).maps.map((m: any) => m.name)).toEqual(['Untitled map', 'Crypt']);
  expect(Object.keys(files).filter((n) => n.startsWith('assets/') && n !== 'assets/index.json')).toEqual(['assets/shared.png']);
  expect(JSON.parse(strFromU8(files['assets/index.json'])).map((m: any) => m.id)).toEqual(['user:shared']);
});

test('Export as .battlemap… downloads <map>.battlemap that the old Open accepts', async ({ page }, info) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__app.doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 5, color: '#ff8800', intensity: 0.7 }));
  await addMap(page, 'Crypt');
  const [download] = await Promise.all([page.waitForEvent('download'), choose(page, 'Untitled map', 'Export as .battlemap…')]);
  expect(download.suggestedFilename()).toBe('Untitled map.battlemap');
  const path = info.outputPath('exported.battlemap');
  await download.saveAs(path);
  await actionsIdle(page);
  const bytes = Array.from(readFileSync(path));
  expect('project.json' in unzipSync(readFileSync(path))).toBe(false);
  const doc = await page.evaluate((b) => {
    const { doc } = (window as any).__project.loadProject(Uint8Array.from(b));
    return { name: doc.name, width: doc.width, lights: doc.lights.length };
  }, bytes);
  expect(doc).toEqual({ name: 'Untitled map', width: 30, lights: 1 });
  // Exporting is not a save: the project still shows Crypt and is still unsaved.
  await expect(page).toHaveTitle('Map Maker — Untitled project — Crypt •');
});

test('a renamed map alone counts as unsaved', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle('Map Maker — Untitled project — Untitled map');
  await choose(page, 'Untitled map', 'Rename');
  await page.fill('dialog input[name="name"]', 'Tavern');
  await page.click('dialog button[data-value="ok"]');
  await expect(page).toHaveTitle('Map Maker — Untitled project — Tavern •');
  expect(await page.evaluate(() => (window as any).__app.history.dirty)).toBe(false);
  await menuAction(page, 'projects');
  await expect(page.locator('dialog')).toContainText('Save the changes to “Untitled project” first?');
  await page.click('dialog button[data-value="cancel"]');
  await expect(page.locator('section.start-screen')).toBeHidden();
  expect(await mapNames(page)).toEqual(['Tavern']);
});

test('undo after switching back undoes that map\'s own last step', async ({ page }) => {
  await openApp(page);
  const lights = () => page.evaluate(() => (window as any).__app.doc.lights.length as number);
  await page.keyboard.press('l');
  let p = await at(page, 5, 5);
  await page.mouse.click(p.x, p.y);
  expect(await lights()).toBe(1);

  await addMap(page, 'Second');
  p = await at(page, 2, 2);
  await page.mouse.click(p.x, p.y);
  p = await at(page, 4, 3);
  await page.mouse.click(p.x, p.y);
  expect(await lights()).toBe(2);

  await openMapSwitcher(page);
  await row(page, 'Untitled map').click();
  await menuAction(page, 'undo');
  expect(await lights()).toBe(0);
  await openMapSwitcher(page);
  await row(page, 'Second').click();
  expect(await lights()).toBe(2);
  await menuAction(page, 'undo');
  expect(await lights()).toBe(1);
});

test('an unreadable map shows (can\'t be opened), can\'t be opened and only offers Delete', async ({ page }) => {
  const { zipSync } = await import('fflate');
  await openApp(page);
  const zip = await page.evaluate(() => {
    const make = (name: string) => (window as any).__mapDoc.createMap({ name, width: 5, height: 5 });
    const maps = [{ id: 'good0001', name: 'Good', doc: make('Good') }, { id: 'bad00001', name: 'Broken', doc: make('Broken') }];
    return Array.from((window as any).__project.saveProjectArchive({ name: 'Damaged', maps }, new Map()) as Uint8Array);
  });
  const files = unzipSync(Uint8Array.from(zip));
  files['maps/bad00001/map.json'] = new TextEncoder().encode('{ not json');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'damaged.mapproject', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  await expect(page.locator('dialog')).toContainText('These maps could not be read and are kept unchanged: Broken.');
  await page.click('dialog button[data-value="ok"]');

  const broken = page.locator('li.map.broken');
  await openMapSwitcher(page);
  await expect(broken).toHaveText(/Broken \(can't be opened\)/);
  await broken.locator('.map-name').click();
  await openMapSwitcher(page);
  await expect(page.locator('li.map.active')).toContainText('Good');
  await broken.locator('button.map-menu').click();
  await expect(page.locator('div.menu button')).toHaveText(['Delete']);
  await menuItem(page, 'Delete').click();
  await page.click('dialog button[data-value="ok"]');
  expect(await mapNames(page)).toEqual(['Good']);
});

test('with the list of maps open, Delete and the other keys of the map leave it alone', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.setTool('select');
    app.select(['crate']);
  });
  const crate = () => page.evaluate(() => { const app = (window as any).__app; return [app.doc.objects.map((o: any) => [o.id, o.rotation, o.scale]), app.selected()]; });
  await openMapSwitcher(page);
  for (const key of ['Delete', 'Backspace', 'r', ']', 'Control+d', 'Control+x']) await page.keyboard.press(key);
  // The Edit menu of a Mac sends these without a key.
  await page.evaluate(() => { for (const type of ['cut', 'paste']) document.activeElement!.dispatchEvent(new ClipboardEvent(type, { bubbles: true, cancelable: true })); });
  await expect(page.locator('section.map-switcher')).toBeVisible();
  expect(await crate()).toEqual([[['crate', 0, 1]], ['crate']]);
  await page.evaluate(() => (window as any).__app.select([]));
  await page.keyboard.press('Control+a');
  expect((await crate())[1]).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect(await crate()).toEqual([[], []]);
});
