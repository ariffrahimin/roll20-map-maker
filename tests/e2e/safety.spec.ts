import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, menuAction, openApp, openMapSwitcher } from './helpers';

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

test('undo while drawing a wall only cancels that wall', async ({ page }) => {
  await openApp(page);
  await page.click('[data-tool="wall"]');
  await clickGrid(page, 2, 2);
  await clickGrid(page, 6, 2);
  await page.keyboard.press('Enter');
  await clickGrid(page, 2, 5);
  await clickGrid(page, 6, 5);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await app(page)).walls).toBe(1);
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
  const r = await page.evaluate(() => {
    const a = (window as any).__app, s = (window as any).__shell.actions.session;
    a.select([a.doc.walls[0].id]);
    a.zoomBy(1.5);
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
