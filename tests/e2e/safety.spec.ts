import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, menuAction, openApp, openMapSwitcher, pixelsAtGrid } from './helpers';

const app = (page: Page) => page.evaluate(() => {
  const a = (window as any).__app;
  return { walls: a.doc.walls.length, lights: a.doc.lights.map((l: any) => l.intensity), dirty: a.history.dirty };
});

async function clickGrid(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const a = (window as any).__app;
    const s = a.renderer.viewport.gridToScreen({ x, y });
    const r = a.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.click(p.x, p.y);
}

test('undo while drawing a wall takes back its points one by one, before the step before it', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="wall"]');
  await clickGrid(page, 2, 2);
  await clickGrid(page, 6, 2);
  await page.keyboard.press('Enter');
  await clickGrid(page, 2, 5);
  await clickGrid(page, 6, 5);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('ControlOrMeta+z');
    expect((await app(page)).walls).toBe(1);
  }
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).walls).toBe(0);
});

test('changing light intensity is undoable and marks the map unsaved', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.lights.push({ id: 'L', pos: { x: 3, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    a.setTool('light');
    a.select(['L']);
  });
  expect((await app(page)).dirty).toBe(false);
  const slider = page.locator('.properties input[type="range"]');
  await slider.fill('0.3');
  expect(await app(page)).toMatchObject({ lights: [0.3], dirty: true });
  await page.keyboard.press('ControlOrMeta+z');
  expect(await app(page)).toMatchObject({ lights: [0.8], dirty: false });
});

test('a restored autosave stays unsaved after undo', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const a = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ name: 'Recovered', width: 5, height: 5 });
    const { saveProjectArchive } = (window as any).__project;
    await a.platform.appDataWrite('autosave.mapproject', saveProjectArchive({ name: 'Recovered prep', maps: [{ id: 'abcd1234', name: 'Recovered', doc }] }, new Map()));
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell);
  await page.click('section.start-screen .restore [data-action="restore"]');
  await page.waitForFunction(() => (window as any).__app?.doc.name === 'Recovered');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await page.evaluate(() => (window as any).__shell.actions.session.dirty)).toBe(true);
});

test('opening a map with a missing and an unreadable image names both', async ({ page }) => {
  const { unzipSync, zipSync } = await import('fflate');
  await openApp(page);
  const zip = await page.evaluate(async () => {
    const doc = (window as any).__mapDoc.createMap({ name: 'Broken art', width: 4, height: 4 });
    doc.objects.push({ id: 'o1', asset: 'user:aaa', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    doc.objects.push({ id: 'o2', asset: 'user:bbb', pos: { x: 2, y: 2 }, rotation: 0, scale: 1, flipX: false, z: 1 });
    const meta = (id: string, name: string) => ({ id, name, category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 });
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]); // a PNG header followed by junk
    const assets = new Map([['user:aaa', { meta: meta('user:aaa', 'Goblin statue'), bytes: png }], ['user:bbb', { meta: meta('user:bbb', 'Broken barrel'), bytes: png }]]);
    return Array.from((window as any).__project.saveProject(doc, assets) as Uint8Array);
  });
  const files = unzipSync(Uint8Array.from(zip));
  delete files['assets/aaa.png'];
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'broken.battlemap', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  const dialog = page.locator('dialog');
  await expect(dialog).toContainText('Goblin statue');
  await expect(dialog).toContainText('Broken barrel');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(2);
});

test('a failed save says why and leaves the map unsaved', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.lights.push({ id: 'L', pos: { x: 3, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    a.history.markUnsaved();
    a.platform.saveFile = async () => { throw new Error('The disk is full.'); };
  });
  await menuAction(page, 'save');
  await expect(page.locator('dialog')).toContainText('The disk is full.');
  expect((await app(page)).dirty).toBe(true);
});

test('a failed art-folder import says why', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    (window as any).__app.platform.pickFolder = async () => { throw new Error('Permission denied.'); };
  });
  await page.click('button.add-folder');
  await expect(page.locator('dialog')).toContainText('Permission denied.');
});

test('clicking Save again while a save is running does not save twice', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = (window as any).__app;
    (window as any).__saves = 0;
    // The save stays open until the test lets it finish, so the second click always lands
    // while it is still running, however slow the machine is.
    a.platform.saveFile = () => {
      (window as any).__saves++;
      return new Promise((res) => { (window as any).__finishSave = () => res('x.battlemap'); });
    };
  });
  await menuAction(page, 'save');
  await page.waitForFunction(() => (window as any).__saves === 1);
  await menuAction(page, 'save');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__saves)).toBe(1);
  await page.evaluate(() => (window as any).__finishSave());
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__saves)).toBe(1);
});

/** Presses at the first of these grid points, goes to the others and lets go. */
async function dragGrid(page: Page, ...pts: [number, number][]) {
  const at = await page.evaluate((pts) => pts.map(([x, y]) => {
    const a = (window as any).__app, s = a.renderer.viewport.gridToScreen({ x, y }), r = a.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }), pts);
  await page.mouse.move(at[0].x, at[0].y);
  await page.mouse.down();
  for (const p of at.slice(1)) await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.up();
}
const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const walls = (page: Page) => page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => ({ points: w.points, kinds: w.kinds })));

test('Undo past a door on a reshaped wall keeps the map whole, saved and opened again', async ({ page }, info) => {
  const errors = errorsOf(page);
  await openApp(page);
  await page.click('[data-tool="room"]');
  await dragGrid(page, [4.5, 4.5], [9.5, 8.5]);
  const first = await walls(page);
  expect(first).toHaveLength(4);
  await page.click('[data-tool="select"]');
  await dragGrid(page, [4, 4], [3, 3], [2, 2]);
  expect(await walls(page)).not.toEqual(first);
  await page.click('[data-tool="wall"]');
  await page.getByRole('button', { name: 'Door', exact: true }).click();
  const mid = await page.evaluate(() => {
    const w = (window as any).__app.doc.walls.find((w: any) => w.points.some((p: any) => p.x === 2 && p.y === 2)), [a, b] = w.points;
    return [(a.x + b.x) / 2, (a.y + b.y) / 2] as [number, number];
  });
  await clickGrid(page, ...mid);
  expect((await walls(page)).some((w: any) => w.kinds.includes('door'))).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await walls(page)).toEqual(first);

  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  const file = info.outputPath('undone.mapproject');
  await download.saveAs(file);
  await actionsIdle(page);
  await page.evaluate(() => { (window as any).__app.before = (window as any).__app.doc; });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => (window as any).__app.doc !== (window as any).__app.before);
  await actionsIdle(page);
  await expect(page.locator('dialog')).toHaveCount(0);
  expect(await walls(page)).toEqual(first);
  expect(errors).toEqual([]);
});

test('Import map with a damaged file says so and leaves the maps as they were', async ({ page }) => {
  const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate');
  const errors = errorsOf(page);
  await openApp(page);
  const files = unzipSync(Uint8Array.from(await page.evaluate(() => Array.from((window as any).__project.saveProject((window as any).__mapDoc.createMap({ name: 'Bad', width: 4, height: 4 }), new Map()) as Uint8Array))));
  files['map.json'] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files['map.json'])), walls: [{ id: 'w', kinds: ['wall'] }] }));
  const state = () => page.evaluate(() => { const s = (window as any).__shell.actions.session; return { maps: s.maps, active: s.activeId, dirty: s.dirty, name: (window as any).__app.doc.name }; });
  const before = await state();
  await openMapSwitcher(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="import-map"]')]);
  await chooser.setFiles({ name: 'bad.battlemap', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  await expect(page.locator('dialog')).toContainText('Could not import map');
  await expect(page.locator('dialog')).toContainText('The map data in this file is damaged.');
  expect(await state()).toEqual(before);
  expect(errors).toEqual([]);
});

test('a map that can not be drawn leaves the open one as it was, ready to go on with', async ({ page }) => {
  const errors = errorsOf(page);
  await openApp(page);
  await page.click('[data-tool="wall"]');
  await clickGrid(page, 2, 2);
  await clickGrid(page, 6, 2);
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.select([a.doc.walls[0].id]);
    a.zoomBy(1.5);
  });
  // Grass inside a square, then beside the map: the second must not look like the first, or a blank picture would pass.
  const ground = await pixelsAtGrid(page, [[15.5, 10.5], [15.5, -0.5]]);
  expect(ground[0]).not.toEqual(ground[1]);
  const r = await page.evaluate(() => {
    const a = (window as any).__app, s = (window as any).__shell.actions.session;
    const look = () => ({ maps: s.maps, active: s.activeId, selected: a.selected(), layer: a.layerId, view: a.currentView(), undo: a.history.canUndo() });
    const { doc, history } = a, before = look(), after: unknown[] = [];
    // Past the file reader on purpose: a wall that can't be drawn.
    for (const add of [
      (bad: any) => s.addMap(bad),
      (bad: any) => s.constructor.fromArchive(a, { name: 'X', maps: [{ id: 'aaaaaaaa', name: 'Bad', doc: bad }], userAssets: new Map(), missing: [], names: new Map(), fileAssets: new Set() }, null),
    ]) {
      const bad = (window as any).__mapDoc.createMap({ name: 'Bad', width: 4, height: 4 });
      bad.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, null], kinds: ['wall'] });
      let threw = false;
      try { add(bad); } catch { threw = true; }
      after.push({ threw, same: a.doc === doc && a.history === history, ...look() });
    }
    return { before, after };
  });
  expect(r.after).toEqual([{ threw: true, same: true, ...r.before }, { threw: true, same: true, ...r.before }]);
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(await pixelsAtGrid(page, [[15.5, 10.5], [15.5, -0.5]])).toEqual(ground);
  // The Wall tool, still picked, draws on; Undo takes both walls away.
  await clickGrid(page, 10, 6);
  await clickGrid(page, 13, 6);
  await page.keyboard.press('Enter');
  expect(await walls(page)).toHaveLength(2);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await walls(page)).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('when the open map can not be drawn again either, the error says what was wrong with the new one', async ({ page }) => {
  await openApp(page);
  const why = await page.evaluate(() => {
    const a = (window as any).__app, bad = (window as any).__mapDoc.createMap({ name: 'Bad', width: 4, height: 4 });
    bad.lights.push({ id: 'l', pos: { x: 1, y: 1 }, radius: 4, color: 'zzz', intensity: 1 });
    a.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, null], kinds: ['wall'] });
    try { a.setDoc(bad); } catch (e) { return (e as Error).message; }
    return null;
  });
  expect(why).toBe('Unable to convert color zzz');
});

test('a map with looks, lights and sizes nobody knows opens all the same', async ({ page }) => {
  const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate');
  const errors = errorsOf(page);
  await openApp(page);
  const files = unzipSync(Uint8Array.from(await page.evaluate(() => {
    const doc = (window as any).__mapDoc.createMap({ name: 'Odd', width: 6, height: 5 });
    return Array.from((window as any).__project.saveProjectArchive({ name: 'P', maps: [{ id: 'odd00001', name: 'Odd', doc }] }, new Map()) as Uint8Array);
  })));
  const json = 'maps/odd00001/map.json', line = (y: number) => [{ x: 1, y }, { x: 4, y }];
  files[json] = strToU8(JSON.stringify({
    ...JSON.parse(strFromU8(files[json])),
    walls: [{ id: 'a', points: line(1), kinds: ['wall'], style: 'brick' }, { id: 'b', points: line(2), kinds: ['door'], style: 'wood', thickness: 'huge' }],
    lights: [{ id: 'l', pos: { x: 3, y: 3 }, color: 'zzz' }],
    objects: [{ id: 'o', asset: 'starter:crate', pos: { x: 2, y: 4 }, flipX: false }],
  }));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'odd.mapproject', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  await page.waitForFunction(() => (window as any).__app.doc.name === 'Odd' || !!document.querySelector('dialog'));
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.renderer.settled());
  expect(await page.evaluate(() => (window as any).__app.doc.lights[0])).toEqual({ id: 'l', pos: { x: 3, y: 3 }, radius: 6, color: '#ffd9a0', intensity: 0.8 });
  expect(errors).toEqual([]);
});

test('a project whose first map can not be shown opens on the next one, names the other and saves both', async ({ page }) => {
  await openApp(page);
  const zip = await page.evaluate(() => {
    const a = (window as any).__app, real = a.setDoc.bind(a), make = (name: string) => (window as any).__mapDoc.createMap({ name, width: 5, height: 5 });
    // The file reader puts right all that is known to stop the drawing, so the failure is made here.
    a.setDoc = (...args: any[]) => { if (args[0].name === 'Bad') throw new Error('no picture'); real(...args); };
    return Array.from((window as any).__project.saveProjectArchive({ name: 'P', maps: [{ id: 'bad00001', name: 'Bad', doc: make('Bad') }, { id: 'good0001', name: 'Good', doc: make('Good') }] }, new Map()) as Uint8Array);
  });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'p.mapproject', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(page.locator('dialog')).toContainText('These maps could not be read and are kept unchanged: Bad.');
  await page.click('dialog button[data-value="ok"]');
  await actionsIdle(page);
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Good');
  await openMapSwitcher(page);
  await expect(page.locator('li.map.broken')).toHaveText(/Bad \(can't be opened\)/);
  await page.keyboard.press('Escape');
  expect(Object.keys(await savedMaps(page, () => menuAction(page, 'save'))).sort()).toEqual(['Bad', 'Good']);
});

/** The maps in the project file that `save` writes, by name. */
async function savedMaps(page: Page, save: () => Promise<unknown>): Promise<Record<string, any>> {
  const { strFromU8, unzipSync } = await import('fflate'), { readFileSync } = await import('node:fs');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), save()]);
  await actionsIdle(page);
  const files = unzipSync(readFileSync(await download.path()));
  const maps = Object.entries(files).filter(([f]) => f.endsWith('map.json')).map(([, b]) => JSON.parse(strFromU8(b)));
  return Object.fromEntries(maps.map((m) => [m.name, m]));
}
const ctrlS = (page: Page) => () => page.keyboard.press('ControlOrMeta+s');
const toolNow = (page: Page) => page.evaluate(() => (window as any).__app.activeTool.id);
const nameField = (page: Page) => page.locator('aside.properties label.field', { hasText: 'Name' }).locator('input');
/** Clicks the points with the Walls tool, without finishing the wall. */
async function beginWall(page: Page, ...pts: [number, number][]) {
  await page.click('[data-tool="wall"]');
  for (const [x, y] of pts) await clickGrid(page, x, y);
}

test('Ctrl+S saves after a slider and after a list, and V picks Select from there', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="brush"]');
  await page.getByRole('button', { name: 'Soft brush' }).click();
  const size = page.locator('.properties label.field', { hasText: 'Size' }).locator('input');
  await size.focus();
  await page.keyboard.press('ArrowRight');
  await savedMaps(page, ctrlS(page));
  await size.focus();
  await page.keyboard.press('v');
  expect(await toolNow(page)).toBe('select');

  await page.click('[data-tool="room"]');
  await page.locator('[data-room-roof]').focus();
  await page.locator('[data-room-roof]').selectOption('thatch');
  // A letter belongs to the list.
  await page.keyboard.press('v');
  expect(await toolNow(page)).toBe('room');
  await savedMaps(page, ctrlS(page));
});

test('Ctrl+S in the Name field saves the name just typed; plain letters and Ctrl+Z are the field’s', async ({ page }) => {
  const errors = errorsOf(page);
  await openApp(page);
  await beginWall(page, [2, 2], [6, 2]);
  await page.keyboard.press('Enter');
  await page.click('[data-tool="select"]');
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('vivid b?');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await walls(page)).toHaveLength(1);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('vivid b?');
  expect(await toolNow(page)).toBe('select');
  expect(Object.keys(await savedMaps(page, ctrlS(page)))).toEqual(['vivid b?']);
  expect(await page.evaluate(() => ({ dirty: (window as any).__shell.actions.session.dirty, name: (window as any).__app.doc.name, scroll: [scrollX, scrollY] }))).toEqual({ dirty: false, name: 'vivid b?', scroll: [0, 0] });
  await expect(page.locator('dialog')).toHaveCount(0);
  // The new name is one step.
  await nameField(page).blur();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await page.evaluate(() => (window as any).__app.doc.name)).not.toBe('vivid b?');
  expect(await walls(page)).toHaveLength(1);
  // A number box too.
  await page.click('[data-tool="light"]');
  await clickGrid(page, 9, 6);
  await page.locator('aside.properties label.field', { hasText: 'Radius' }).locator('input').fill('9');
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.lights[0].radius).toBe(9);
  await box(page, 'Radius').blur();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => l.radius))).toEqual([4]);
  expect(errors).toEqual([]);
});

test('Ctrl+S while searching the library saves, and the typing goes on where it was', async ({ page }) => {
  await openApp(page);
  const search = page.locator('[data-library-search]');
  await search.click();
  await page.keyboard.type('bae');
  await page.keyboard.press('ArrowLeft');
  await savedMaps(page, ctrlS(page));
  await page.keyboard.type('rr');
  await expect(search).toHaveValue('barre');
  expect(await toolNow(page)).toBe('select');
});

test('a layer’s new name is taken before the save', async ({ page }) => {
  await openApp(page);
  await page.locator('span.layer-name', { hasText: 'Walls' }).dblclick();
  await expect(page.locator('input.layer-name-input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Stone');
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.layers.map((l: any) => l.name)).toContain('Stone');
});

test('a File action on a plain key still lets that key type, and an F key runs it', async ({ page }) => {
  await openApp(page);
  const saves = () => page.evaluate(() => (window as any).__saves);
  await page.evaluate(() => { (window as any).__saves = 0; (window as any).__app.actions.save = () => (window as any).__saves++; });
  const give = (k: string) => page.evaluate((k) => (window as any).__settings.set({ keys: { save: [k] } }), k);
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  for (const [k, combo] of [['k', 'k'], ['Shift+K', 'shift+k'], ['1', '1']]) {
    await give(combo);
    await nameField(page).focus();
    await page.keyboard.press('End');
    await page.keyboard.press(k);
  }
  expect(await saves()).toBe(0);
  expect((await nameField(page).inputValue()).endsWith('1')).toBe(true);
  // AltGr on Windows arrives as Ctrl+Alt.
  await give('@');
  const altGr = await nameField(page).evaluate((el) => {
    const e = new KeyboardEvent('keydown', { key: '@', ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect([altGr, await saves()]).toEqual([false, 0]);
  await give('f2');
  await nameField(page).focus();
  await page.keyboard.press('F2');
  expect(await saves()).toBe(1);
});

test('Ctrl+S while a slider is being dragged saves its value so far, as one step', async ({ page }) => {
  const errors = errorsOf(page);
  await openApp(page);
  await page.click('[data-tool="light"]');
  await clickGrid(page, 5, 5);
  const box = (await page.locator('.properties input[type="range"]').boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.75, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 4 });
  const now = (await app(page)).lights[0];
  expect(now).toBeLessThan(0.5);
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.lights[0].intensity).toBe(now);
  // What the hand still does belongs to the drag that has ended.
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 4 });
  await page.mouse.up();
  expect(await app(page)).toMatchObject({ lights: [now], dirty: false });
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).lights).toEqual([0.5]);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).lights).toEqual([]);
  expect(errors).toEqual([]);
});

test('the colour field: Ctrl+S saves the colour, Esc leaves the light picked, Delete removes it', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="light"]');
  await clickGrid(page, 5, 5);
  const colour = page.locator('.properties input[type="color"]'), picked = () => page.evaluate(() => (window as any).__app.selected().length);
  await colour.fill('#ff0000');
  await colour.focus();
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.lights[0].color).toBe('#ff0000');
  await colour.focus();
  await page.keyboard.press('Escape');
  expect(await picked()).toBe(1);
  await page.keyboard.press('Delete');
  expect((await app(page)).lights).toEqual([]);
});

test('Save finishes the wall being drawn, and the tool is ready for the next', async ({ page }) => {
  await openApp(page);
  await beginWall(page, [2, 2], [6, 2], [6, 5]);
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.walls.map((w: any) => w.points.length)).toEqual([3]);
  expect(await page.evaluate(() => (window as any).__shell.actions.session.dirty)).toBe(false);
  expect(await toolNow(page)).toBe('wall');
  await clickGrid(page, 9, 3);
  // One point is not a wall yet, and it waits.
  await savedMaps(page, ctrlS(page));
  await clickGrid(page, 9, 6);
  await page.keyboard.press('Enter');
  expect((await walls(page)).map((w: any) => w.points)).toEqual([[{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 5 }], [{ x: 9, y: 3 }, { x: 9, y: 6 }]]);
  // Esc still throws away.
  await clickGrid(page, 2, 8);
  await clickGrid(page, 6, 8);
  await page.keyboard.press('Escape');
  await savedMaps(page, ctrlS(page));
  expect(await walls(page)).toHaveLength(2);
});

test('both exports hold the wall being drawn', async ({ page }) => {
  const { readFileSync } = await import('node:fs'), { strFromU8, unzipSync } = await import('fflate');
  await openApp(page);
  await beginWall(page, [2, 2], [6, 2], [6, 5]);
  await page.keyboard.press('ControlOrMeta+e');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog button[data-value="ok"]')]);
  expect(JSON.parse(readFileSync(await file.path(), 'utf8')).line_of_sight).toEqual([[{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 5 }]]);
  await page.locator('dialog [data-value="ok"]').click();
  await actionsIdle(page);
  await clickGrid(page, 9, 3);
  await clickGrid(page, 9, 6);
  await openMapSwitcher(page);
  await page.locator('section.map-switcher button.map-menu').click();
  const [map] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export as .battlemap…' }).click()]);
  expect(JSON.parse(strFromU8(unzipSync(readFileSync(await map.path()))['map.json'])).walls).toHaveLength(2);
});

test('changing the tool, the map or its size, and pasting, keep the wall being drawn', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.lights.push({ id: 'L', pos: { x: 12, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    a.select(['L']);
    a.copySelection();
  });
  await beginWall(page, [2, 2], [6, 2]);
  await page.keyboard.press('v');
  expect(await walls(page)).toHaveLength(1);
  await beginWall(page, [2, 4], [6, 4]);
  await page.click('[data-tool="room"]');
  expect(await walls(page)).toHaveLength(2);
  await beginWall(page, [2, 6], [6, 6]);
  await page.keyboard.press('ControlOrMeta+v');
  expect(await walls(page)).toHaveLength(3);
  expect((await app(page)).lights).toHaveLength(2);
  await beginWall(page, [2, 8], [6, 8]);
  await page.locator('aside.properties [data-action="map-size"]').click();
  await page.locator('dialog input[name="width"]').fill('40');
  await page.locator('dialog [data-value="ok"]').click();
  expect(await walls(page)).toHaveLength(4);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await walls(page)).toHaveLength(4);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await walls(page)).toHaveLength(3);
  // Another map and back.
  await beginWall(page, [2, 8], [6, 8]);
  const first = await page.evaluate(() => {
    const s = (window as any).__shell.actions.session, first = s.activeId;
    s.addMap((window as any).__mapDoc.createMap({ name: 'Second', width: 20, height: 20 }));
    return first;
  });
  expect(await walls(page)).toHaveLength(0);
  await page.evaluate((id) => (window as any).__shell.actions.switchMap(id), first);
  expect(await walls(page)).toHaveLength(4);
});

test('Save and Export leave a room outline on the screen to go on with', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="room"]');
  await page.locator('[data-room-shape="shape"]').click();
  for (const [x, y] of [[2, 2], [6, 2], [6, 6]]) await clickGrid(page, x, y);
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.walls).toEqual([]);
  await page.keyboard.press('ControlOrMeta+e');
  await page.locator('dialog [data-value="cancel"]').click();
  await actionsIdle(page);
  await clickGrid(page, 2, 6);
  await clickGrid(page, 2, 2);
  expect(await walls(page)).toHaveLength(4);
});

/** Starts digging a cave from (6, 10) to (9, 10) and holds the button. */
async function startCave(page: Page) {
  await page.click('[data-tool="room"]');
  await page.locator('[data-room-shape="cave"]').click();
  await page.mouse.move(...(await gridAt(page, 6, 10)));
  await page.mouse.down();
  await page.mouse.move(...(await gridAt(page, 9, 10)), { steps: 5 });
}

test('Save, Export and another tool in the middle of a cave stroke make the cave first, as its own step', async ({ page }) => {
  await openApp(page);
  const cave = () => page.evaluate(() => !!(window as any).__app.doc.cave);
  await startCave(page);
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect(map.cave ?? null).not.toBeNull();
  expect(await dirtyNow(page)).toBe(false);
  // Letting go adds nothing more.
  await page.mouse.up();
  expect([await cave(), await dirtyNow(page)]).toEqual([true, false]);
  await page.keyboard.press('ControlOrMeta+z');
  expect([await cave(), await page.evaluate(() => (window as any).__app.history.canUndo())]).toEqual([false, false]);
  await startCave(page);
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator('dialog [data-value="cancel"]')).toBeVisible();
  expect(await cave()).toBe(true);
  await page.mouse.up();
  await page.locator('dialog [data-value="cancel"]').click();
  await actionsIdle(page);
  await page.keyboard.press('ControlOrMeta+z');
  await startCave(page);
  await page.keyboard.press('v');
  expect(await cave()).toBe(true);
  await page.mouse.up();
  await page.keyboard.press('ControlOrMeta+z');
  // Undo, Redo and Esc drop what isn't finished.
  for (const k of ['ControlOrMeta+z', 'ControlOrMeta+y', 'Escape']) {
    await makeDirty(page);
    await startCave(page);
    await page.keyboard.press(k);
    await page.mouse.up();
    expect(await cave(), k).toBe(false);
  }
});

test('Delete and Ctrl+X during a drag end the drag first: Undo brings the light back, one more takes it home', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="light"]');
  await clickGrid(page, 3, 3);
  const at = () => page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => [Math.round(l.pos.x), Math.round(l.pos.y)]));
  for (const k of ['Delete', 'ControlOrMeta+x']) {
    const [from, to] = await page.evaluate(() => [[3, 3], [7, 5]].map(([x, y]) => {
      const a = (window as any).__app, s = a.renderer.viewport.gridToScreen({ x, y }), r = a.renderer.canvas.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.keyboard.press(k);
    await page.mouse.up();
    expect(await at(), k).toEqual([]);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await at(), k).toEqual([[7, 5]]);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await at(), k).toEqual([[3, 3]]);
  }
});

test('Ctrl+X while a wall or a road is being drawn cuts what is selected and keeps the drawing', async ({ page }) => {
  await openApp(page);
  const cut = async (tool: string) => {
    await page.click(`[data-tool="${tool}"]`);
    await clickGrid(page, 2, 4);
    await clickGrid(page, 6, 4);
    await page.evaluate(() => {
      const a = (window as any).__app;
      a.doc.lights = [{ id: 'L', pos: { x: 12, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 }];
      a.select(['L']);
    });
    await page.keyboard.press('ControlOrMeta+x');
    expect((await app(page)).lights, tool).toEqual([]);
    await page.keyboard.press('Enter');
  };
  await cut('wall');
  expect(await walls(page)).toHaveLength(1);
  await cut('path');
  expect(await page.evaluate(() => (window as any).__app.doc.paths.length)).toBe(1);
});

test('a wall being drawn is asked about by Close project, and kept by Save', async ({ page }) => {
  await openApp(page);
  await beginWall(page, [2, 2], [6, 2], [6, 5]);
  await menuAction(page, 'projects');
  await expect(page.locator('dialog h2')).toHaveText('Unsaved changes');
  const [map] = Object.values(await savedMaps(page, () => page.click('dialog button[data-value="save"]')));
  expect(map.walls.map((w: any) => w.points.length)).toEqual([3]);
  await expect(page.locator('section.start-screen')).toBeVisible();
});

test('leaving the page asks about a wall being drawn, and about a name still being typed', async ({ page }) => {
  await openApp(page);
  const asked: string[] = [];
  page.on('dialog', (d) => { asked.push(d.type()); void d.dismiss(); });
  const leave = async () => {
    const before = asked.length;
    await page.close({ runBeforeUnload: true });
    // However long a slow machine takes to ask.
    await expect.poll(() => asked.length).toBeGreaterThan(before);
  };
  await beginWall(page, [2, 2], [6, 2]);
  await leave();
  expect(asked).toEqual(['beforeunload']);
  expect(await walls(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await savedMaps(page, ctrlS(page));
  await page.click('[data-tool="select"]');
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Old mill');
  await leave();
  expect(asked).toEqual(['beforeunload', 'beforeunload']);
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Old mill');
});

/** Asks to close the window, as the desktop app does; `closed` tells what came of it. */
const askToClose = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.__closed = 'asking';
  void w.__shell.actions.readyToClose().then((yes: boolean) => (w.__closed = yes));
});
const closed = (page: Page) => page.evaluate(() => (window as any).__closed);
const makeDirty = (page: Page) => page.evaluate(() => (window as any).__app.history.apply({ label: 'x', do: () => {}, undo: () => {} }));

test('closing with the export window open asks over it; Esc closes only the question, and Export still works', async ({ page }) => {
  await openApp(page);
  await makeDirty(page);
  await page.keyboard.press('ControlOrMeta+e');
  const question = page.locator('dialog', { hasText: 'Unsaved changes' }), exporting = page.locator('dialog', { hasText: 'Export for Roll20' });
  await expect(exporting).toBeVisible();
  await askToClose(page);
  await expect(question.locator('button.primary')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  expect(await closed(page)).toBe(false);
  await expect(exporting).toBeVisible();

  // The other way round: the export ends under the question, and its message comes on top.
  await page.evaluate(() => {
    const p = (window as any).__app.platform;
    p.saveFile = () => new Promise((r) => { (window as any).__exported = () => r('x.uvtt'); });
  });
  await exporting.locator('[data-value="ok"]').click();
  await page.waitForFunction(() => !!(window as any).__exported);
  await askToClose(page);
  await expect(question).toContainText('still busy');
  await page.evaluate(() => { (window as any).__exported(); delete (window as any).__app.platform.saveFile; });
  await expect(page.locator('dialog', { hasText: 'Export complete' })).toBeVisible();
  await page.locator('dialog', { hasText: 'Export complete' }).locator('[data-value="ok"]').click();
  await savedMaps(page, () => question.locator('[data-value="save"]').click());
  expect(await closed(page)).toBe(true);
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('closing while a save hangs asks what to do; the question goes when the save ends', async ({ page }) => {
  await openApp(page);
  await makeDirty(page);
  await page.evaluate(() => {
    (window as any).__app.platform.saveFile = (_n: string, _d: unknown, _f: unknown, chosen: () => void) => {
      chosen();
      return new Promise((ok, no) => Object.assign(window, { __ok: () => ok('x.mapproject'), __no: () => no(new Error('The drive is gone.')) }));
    };
  });
  const dialog = page.locator('dialog');
  await askToClose(page);
  await dialog.locator('[data-value="save"]').click();
  await expect(dialog.locator('h2')).toHaveText('Still saving');
  await expect(dialog).toContainText('If you close now, the changes since your last save may be lost.');
  await expect(dialog.locator('button.primary')).toHaveText('Stay open');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(await closed(page)).toBe(false);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Still saving…')).toBeVisible();

  await askToClose(page);
  await expect(dialog.locator('h2')).toHaveText('Still saving');
  await page.evaluate(() => (window as any).__no());
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toContainText('The drive is gone.');
  expect(await closed(page)).toBe(false);

  // With "Couldn't save" still on the screen, closing asks over it.
  await askToClose(page);
  await dialog.locator('[data-value="save"]').click();
  await expect(dialog.locator('h2', { hasText: 'Still saving' })).toBeVisible();
  await page.evaluate(() => (window as any).__ok());
  await expect.poll(() => closed(page)).toBe(true);
  expect(await page.evaluate(() => (window as any).__shell.actions.session.dirty)).toBe(false);
});

test('the browser’s own menu opens only in text boxes', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.addEventListener('contextmenu', (e) => { (window as any).__menu = !e.defaultPrevented; }));
  const offers = async (at: ReturnType<Page['locator']>) => {
    await page.evaluate(() => { (window as any).__menu = 'none'; });
    await at.click({ button: 'right' });
    return page.evaluate(() => (window as any).__menu);
  };
  await page.click('[data-tool="light"]');
  await clickGrid(page, 5, 5);
  for (const at of ['li.layer-row', 'header.top-bar', '.library', '.properties input[type="range"]', 'main.stage canvas']) expect(await offers(page.locator(at).first()), at).toBe(false);
  await expect(page.locator('div.menu')).toHaveCount(0);
  await unpick(page);
  expect(await offers(nameField(page))).toBe(true);
  expect(await offers(page.locator('[data-library-search]'))).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+n');
  expect(await offers(page.locator('dialog h2'))).toBe(false);
  expect(await offers(page.locator('dialog input[name="name"]'))).toBe(true);
  await page.locator('dialog [data-value="cancel"]').click();
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__shell);
  await page.evaluate(() => window.addEventListener('contextmenu', (e) => { (window as any).__menu = !e.defaultPrevented; }));
  expect(await offers(page.locator('section.start-screen h1'))).toBe(false);
});

test('a file dropped on the window does nothing: on the map, a panel, a text box, a dialog and the start screen', async ({ page, context }, info) => {
  const { writeFileSync } = await import('node:fs'), file = info.outputPath('note.html');
  writeFileSync(file, '<title>dropped</title>');
  await openApp(page);
  const cdp = await context.newCDPSession(page), pages = () => context.pages().length;
  const drop = async (at: ReturnType<Page['locator']>) => {
    // The start screen comes a moment after the project closes.
    await at.waitFor();
    const box = (await at.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x, y, data });
    await page.waitForTimeout(300);
  };
  const same = async (where: string) => {
    expect(pages(), where).toBe(1);
    expect(await page.evaluate(() => (window as any).__here), where).toBe(true);
  };
  await page.evaluate(() => { (window as any).__here = true; });
  for (const at of ['main.stage canvas', 'li.layer-row', 'header.top-bar']) {
    await drop(page.locator(at).first());
    await same(at);
  }
  await drop(nameField(page));
  await same('Name');
  await expect(nameField(page)).toHaveValue('Untitled map');
  await page.keyboard.press('ControlOrMeta+n');
  await drop(page.locator('dialog h2'));
  await same('dialog');
  await page.locator('dialog [data-value="cancel"]').click();
  await menuAction(page, 'projects');
  await drop(page.locator('section.start-screen h1'));
  await same('start screen');
});

/** A light, selected, and the tool Lights: what a stray key would change. */
async function withLight(page: Page) {
  await page.click('[data-tool="light"]');
  await clickGrid(page, 9, 6);
  expect(await safe(page)).toEqual({ tool: 'light', lights: 1 });
}
const safe = (page: Page) => page.evaluate(() => { const a = (window as any).__app; return { tool: a.activeTool.id, lights: a.doc.lights.length }; });
const box = (page: Page, label: string) => page.locator('aside.properties label.field', { hasText: label }).locator('input, select');
/** Makes a save wait until `finish`; counts the saves. */
const slowSaves = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.__saves = 0;
  w.__app.platform.saveFile = () => { w.__saves++; return new Promise((res) => { w.__finishSave = () => res('x.mapproject'); }); };
});
const finishSave = async (page: Page) => { await page.evaluate(() => (window as any).__finishSave()); await actionsIdle(page); };

test('typing on after Ctrl+S in the Name field stays in the box', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await unpick(page);
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Keep');
  await page.keyboard.press('ArrowLeft');
  await savedMaps(page, ctrlS(page));
  await page.keyboard.type(' vx');
  await page.keyboard.press('Backspace');
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue('Kee vp');
  expect(await safe(page)).toEqual({ tool: 'light', lights: 1 });
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Keep');
});

test('typing during a slow save stays in the box, changed name or not', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await unpick(page);
  await slowSaves(page);
  await nameField(page).fill('Hall');
  await savedNow(page);
  await page.keyboard.type('zz');
  await finishSave(page);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('b');
  await expect(nameField(page)).toHaveValue('Hallzb');
  // Nothing typed since the box was last left, and something to save.
  await nameField(page).press('Enter');
  await nameField(page).focus();
  await page.keyboard.press('End');
  await savedNow(page);
  await page.keyboard.type('zz');
  await finishSave(page);
  await page.keyboard.press('Backspace');
  await expect(nameField(page)).toHaveValue('Hallzbz');
  expect(await safe(page)).toEqual({ tool: 'light', lights: 1 });
});
/** The map's name shows with nothing picked. */
const unpick = (page: Page) => page.evaluate(() => (window as any).__app.select([]));
async function savedNow(page: Page) {
  const n = await page.evaluate(() => (window as any).__saves);
  await page.keyboard.press('ControlOrMeta+s');
  await page.waitForFunction((n) => (window as any).__saves === n + 1, n);
}

test('typing on after a File key in a number box stays in the box, also after Settings and Esc', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await box(page, 'Radius').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await savedMaps(page, ctrlS(page));
  await page.keyboard.press('Backspace');
  await page.keyboard.type('5');
  await expect(box(page, 'Radius')).toHaveValue('15');
  await page.keyboard.press('ControlOrMeta+,');
  await expect(page.locator('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('4');
  await expect(box(page, 'Radius')).toHaveValue('14');
  expect(await page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => l.radius))).toEqual([15]);
  expect(await safe(page)).toEqual({ tool: 'light', lights: 1 });
});

test('a list keeps the keys after Ctrl+S', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await page.click('[data-tool="room"]');
  await page.locator('[data-room-roof]').focus();
  await savedMaps(page, ctrlS(page));
  await page.keyboard.press('t');
  await page.keyboard.press('Backspace');
  await expect(page.locator('[data-room-roof]')).toHaveValue('thatch');
  expect(await safe(page)).toEqual({ tool: 'room', lights: 1 });
});

test('Ctrl+S in the Name field also keeps the keys when it finishes a road or a wall', async ({ page }) => {
  await openApp(page);
  for (const tool of ['path', 'wall']) {
    await page.click(`[data-tool="${tool}"]`);
    await clickGrid(page, 2, 4);
    await clickGrid(page, 6, 4);
    await nameField(page).fill(tool);
    await savedMaps(page, ctrlS(page));
    await page.keyboard.type('zv');
    await page.keyboard.press('Backspace');
    await expect(nameField(page)).toHaveValue(`${tool}z`);
    expect(await toolNow(page)).toBe(tool);
    await nameField(page).press('Enter');
  }
  expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [doc.paths.length, doc.walls.length]; })).toEqual([1, 1]);
});

test('a File key never leads into a like-named box of something else', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await box(page, 'Radius').fill('9');
  await page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.lights.push({ id: 'other', pos: { x: 3, y: 3 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    // Leaving the box picks another light, as a map that changes meanwhile might.
    document.querySelector('aside.properties')!.addEventListener('change', () => a.select(['other']), { once: true });
  });
  await savedMaps(page, ctrlS(page));
  await expect(box(page, 'Radius')).toHaveValue('4');
  await expect(box(page, 'Radius')).not.toBeFocused();
});

test('Enter in a box takes the value and keeps the cursor; Esc gives the keys back to the map', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  await unpick(page);
  await nameField(page).fill('Done');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Done');
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  expect(await safe(page)).toEqual({ tool: 'select', lights: 1 });
  await expect(nameField(page)).toHaveValue('Done');
});

test('holding a File key acts once, in a box and outside', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { const w = window as any; w.__saves = 0; w.__app.actions.save = () => w.__saves++; });
  const hold = async () => {
    // A key pressed again while down is a repeat.
    for (let i = 0; i < 4; i++) await page.keyboard.down('s');
    await page.keyboard.up('s');
  };
  await page.keyboard.down('ControlOrMeta');
  await hold();
  await page.keyboard.up('ControlOrMeta');
  expect(await page.evaluate(() => (window as any).__saves)).toBe(1);
  await nameField(page).focus();
  await page.keyboard.down('ControlOrMeta');
  await hold();
  await page.keyboard.up('ControlOrMeta');
  expect(await page.evaluate(() => (window as any).__saves)).toBe(2);
});

const roads = (page: Page) => page.evaluate(() => (window as any).__app.doc.paths?.length ?? 0);

test('a road that Ctrl+S finishes from a layer’s name is safe from the next Backspace', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="path"]');
  await clickGrid(page, 2, 4);
  await clickGrid(page, 6, 4);
  await page.locator('span.layer-name', { hasText: 'Walls' }).dblclick();
  await expect(page.locator('input.layer-name-input')).toBeFocused();
  await page.keyboard.type('Stone');
  await savedMaps(page, ctrlS(page));
  // The name's box closes, so the key reaches the map.
  await page.keyboard.press('Backspace');
  expect(await roads(page)).toBe(1);
});

test('a road that Ctrl+S finishes from a light’s box is safe from the next Backspace', async ({ page }) => {
  await openApp(page);
  await withLight(page);
  const id = await page.evaluate(() => (window as any).__app.selected()[0]);
  await page.click('[data-tool="path"]');
  await clickGrid(page, 2, 8);
  await clickGrid(page, 6, 8);
  // This guards an inner rule: the road's first point let go of the light, and no GM can pick it in the middle of a road.
  await page.evaluate((id) => (window as any).__app.select([id]), id);
  await box(page, 'Radius').fill('12');
  const [map] = Object.values(await savedMaps(page, ctrlS(page)));
  expect([map.paths.length, map.lights[0].radius]).toEqual([1, 12]);
  await page.keyboard.press('Backspace');
  await expect(box(page, 'Radius')).toHaveValue('1');
  expect(await roads(page)).toBe(1);
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual([id]);
});

test('a panel drawn anew while a name is half typed takes the name and shows it', async ({ page }) => {
  const errors = errorsOf(page);
  await openApp(page);
  const redraw = () => page.evaluate(() => (window as any).__app.settingsChanged());
  const name = () => page.evaluate(() => (window as any).__app.doc.name);
  const first = await name();
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Half');
  await redraw();
  expect(await name()).toBe('Half');
  await expect(nameField(page)).toHaveValue('Half');
  await expect(nameField(page)).toHaveCount(1);
  // One step, and the panel follows it back.
  await page.evaluate(() => (window as any).__app.undo());
  expect([await name(), await page.evaluate(() => (window as any).__app.history.canUndo())]).toEqual([first, false]);
  await expect(nameField(page)).toHaveValue(first);
  expect(errors).toEqual([]);
});

/** Saves that wait for `end`, which returns the maps the ended one wrote, by name. */
async function heldSaves(page: Page) {
  const { strFromU8, unzipSync } = await import('fflate');
  await page.evaluate(() => {
    const w = window as any, saves: { bytes: Uint8Array; ok: () => void }[] = (w.__slow = []);
    w.__app.platform.saveFile = (_n: string, bytes: Uint8Array) => new Promise((r) => saves.push({ bytes, ok: () => r('x.mapproject') }));
  });
  const count = () => page.evaluate(() => (window as any).__slow.length as number);
  return {
    count,
    end: async (i: number) => {
      await expect.poll(count).toBe(i + 1);
      const files = unzipSync(Uint8Array.from(await page.evaluate((i) => { const s = (window as any).__slow[i]; s.ok(); return Array.from(s.bytes as Uint8Array); }, i)));
      const maps = Object.entries(files).filter(([f]) => f.endsWith('map.json')).map(([, b]) => JSON.parse(strFromU8(b)));
      return Object.fromEntries(maps.map((m) => [m.name, m])) as Record<string, any>;
    },
  };
}
const dirtyNow = (page: Page) => page.evaluate(() => (window as any).__shell.actions.session.dirty as boolean);

for (const how of ['Ctrl+S', 'the menu'] as const) {
  test(`${how} during a save leaves a wall begun after it alone when the second save starts`, async ({ page }) => {
    const errors = errorsOf(page), press = how === 'Ctrl+S' ? ctrlS(page) : () => menuAction(page, 'save');
    await openApp(page);
    const saves = await heldSaves(page);
    await beginWall(page, [2, 2], [6, 2]);
    await press();
    await beginWall(page, [2, 5], [6, 5]);
    await press();
    await clickGrid(page, 2, 8);
    // Save as… in between starts nothing, and leaves the wall alone.
    if (how === 'the menu') await menuAction(page, 'save-as');
    else await page.keyboard.press('ControlOrMeta+Shift+s');
    await expect(page.getByText('Still saving…')).toBeVisible();
    await clickGrid(page, 6, 8);
    expect(Object.values(await saves.end(0))[0].walls).toHaveLength(1);
    expect(Object.values(await saves.end(1))[0].walls).toHaveLength(2);
    await actionsIdle(page);
    expect(await saves.count()).toBe(2);
    expect(await dirtyNow(page)).toBe(false);
    await expect(page.locator('.notice-text')).toHaveText('Saved');
    await clickGrid(page, 6, 11);
    await page.keyboard.press('Enter');
    expect((await walls(page)).map((w: any) => w.points)[2]).toEqual([{ x: 2, y: 8 }, { x: 6, y: 8 }, { x: 6, y: 11 }]);
    expect(await dirtyNow(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

const gridAt = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
    const a = (window as any).__app, s = a.renderer.viewport.gridToScreen({ x, y }), r = a.renderer.canvas.getBoundingClientRect();
    return [r.left + s.x, r.top + s.y] as [number, number];
  }, [x, y]);

test('a light being dragged when the second save starts goes on, and is in the file where it was at the press', async ({ page }) => {
  await openApp(page);
  const saves = await heldSaves(page), at = (x: number, y: number) => gridAt(page, x, y);
  const lights = () => page.evaluate(() => (window as any).__app.doc.lights.map((l: any) => [Math.round(l.pos.x), Math.round(l.pos.y)]));
  await page.click('[data-tool="light"]');
  await clickGrid(page, 3, 3);
  await page.keyboard.press('ControlOrMeta+s');
  await clickGrid(page, 9, 3);
  await page.keyboard.press('ControlOrMeta+s');
  await page.mouse.move(...(await at(9, 3)));
  await page.mouse.down();
  await page.mouse.move(...(await at(12, 6)), { steps: 4 });
  await saves.end(0);
  expect(Object.values(await saves.end(1))[0].lights.map((l: any) => [Math.round(l.pos.x), Math.round(l.pos.y)])).toEqual([[3, 3], [9, 3]]);
  await actionsIdle(page);
  expect(await dirtyNow(page)).toBe(false);
  await page.mouse.move(...(await at(13, 7)), { steps: 2 });
  await page.mouse.up();
  expect(await lights()).toEqual([[3, 3], [13, 7]]);
  expect(await dirtyNow(page)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await dirtyNow(page)).toBe(false);
});

test('a cave stroke being drawn when the second save starts goes on, and ends up whole', async ({ page }) => {
  await openApp(page);
  const saves = await heldSaves(page), at = (x: number, y: number) => gridAt(page, x, y);
  await page.click('[data-tool="room"]');
  await page.locator('[data-room-shape="cave"]').click();
  await makeDirty(page);
  await page.keyboard.press('ControlOrMeta+s');
  await makeDirty(page);
  await page.keyboard.press('ControlOrMeta+s');
  await page.mouse.move(...(await at(6, 10)));
  await page.mouse.down();
  await page.mouse.move(...(await at(9, 10)), { steps: 5 });
  await saves.end(0);
  expect(Object.values(await saves.end(1))[0].cave ?? null).toBeNull();
  await actionsIdle(page);
  await page.mouse.move(...(await at(13, 10)), { steps: 5 });
  await page.mouse.up();
  const dug = await page.evaluate(() => { const w = window as any, s = w.__caves.caveShape(w.__app.doc); return [6, 8, 9, 10, 13].map((x) => w.__caves.distanceAt(s, { x, y: 10 }) > 0); });
  expect(dug).toEqual([true, true, true, true, true]);
  expect(await dirtyNow(page)).toBe(true);
});

test('a map name being typed when the second save starts keeps its cursor and all its letters', async ({ page }) => {
  await openApp(page);
  const saves = await heldSaves(page);
  await nameField(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Old');
  await page.keyboard.press('ControlOrMeta+s');
  await page.keyboard.type(' mill');
  await page.keyboard.press('ControlOrMeta+s');
  await page.keyboard.type(' by');
  expect(Object.keys(await saves.end(0))).toEqual(['Old']);
  await page.keyboard.type(' the ');
  expect(Object.keys(await saves.end(1))).toEqual(['Old mill']);
  await actionsIdle(page);
  await page.keyboard.type('weir');
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue('Old mill by the weir');
  expect(await toolNow(page)).toBe('select');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.doc.name)).toBe('Old mill by the weir');
  expect(await dirtyNow(page)).toBe(true);
});
