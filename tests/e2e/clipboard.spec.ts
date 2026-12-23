import { expect, test, type Page } from '@playwright/test';
import { actionsIdle, menuAction, openApp, pushForest } from './helpers';

async function hover(page: Page, gx: number, gy: number) {
  const p = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x, y });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
  await page.mouse.move(p.x, p.y);
}
type Item = { id: string; asset: string; pos: { x: number; y: number }; layer?: string };
const objects = (page: Page): Promise<Item[]> => page.evaluate(() => (window as any).__app.doc.objects);
const places = async (page: Page) => (await objects(page)).map((o) => [o.pos.x, o.pos.y]);
const selected = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()]);
const select = (page: Page, ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);
const undo = (page: Page) => page.evaluate(() => (window as any).__app.undo());
const notice = (page: Page): Promise<string | null> => page.evaluate(() => (window as any).__app.notice);

/** A blank project with a table and two chairs on the map, all three selected. */
async function dining(page: Page) {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const put = (id: string, asset: string, x: number, y: number) => app.doc.objects.push({ id, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: app.doc.objects.length });
    put('table', 'table', 5, 4); put('chair-1', 'chair', 4.6, 5.1); put('chair-2', 'chair', 5.4, 5.1);
    app.refresh();
  });
  await select(page, ['table', 'chair-1', 'chair-2']);
}

test('copy and paste puts the group under the pointer, selected, from any tool, in one step', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('l');
  await hover(page, 15, 12);
  await page.keyboard.press('Control+v');
  expect(await places(page)).toEqual([[5, 4], [4.6, 5.1], [5.4, 5.1], [15, 11.5], [14.6, 12.6], [15.4, 12.6]]);
  expect(await selected(page)).toEqual((await objects(page)).slice(3).map((o) => o.id));
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('select');
  await undo(page);
  expect(await places(page)).toHaveLength(3);
});

test('Duplicate from the Edit menu steps one square each time and leaves the copy alone', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+c');
  await select(page, ['table']);
  await menuAction(page, 'duplicate');
  await menuAction(page, 'duplicate');
  expect((await places(page)).slice(3)).toEqual([[6, 5], [7, 6]]);
  // The three copied before are still what Paste adds, in the middle of the view: the pointer is on the menu.
  await menuAction(page, 'paste');
  expect(await objects(page)).toHaveLength(8);
  const mid = await page.evaluate(() => {
    const app = (window as any).__app, { width, height } = app.renderer.screenSize;
    return app.renderer.viewport.screenToGrid({ x: width / 2, y: height / 2 });
  });
  const table = (await objects(page))[5].pos;
  expect(Math.abs(table.x - mid.x)).toBeLessThan(1);
  expect(Math.abs(table.y - mid.y)).toBeLessThan(1);
});

test('cut on one map and paste on another; each map undoes its own part', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+x');
  expect(await objects(page)).toHaveLength(0);
  await page.evaluate(() => {
    const w = window as any;
    w.__first = w.__shell.actions.session.activeId;
    w.__shell.actions.session.addMap(w.__mapDoc.createMap({ name: 'Second', width: 20, height: 20 }));
  });
  await hover(page, 10, 10);
  await page.keyboard.press('Control+v');
  expect(await places(page)).toEqual([[10, 9.5], [9.6, 10.6], [10.4, 10.6]]);
  await undo(page);
  expect(await objects(page)).toHaveLength(0);
  await page.evaluate(() => (window as any).__shell.actions.switchMap((window as any).__first));
  await actionsIdle(page);
  expect(await objects(page)).toHaveLength(0);
  await undo(page);
  expect((await objects(page)).map((o) => o.id)).toEqual(['table', 'chair-1', 'chair-2']);
});

test('text boxes copy and paste text, and a dialog keeps the map out of it', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+c');
  const name = page.locator('aside.properties label.field', { hasText: 'Name' }).locator('input');
  await name.fill('Inn');
  await name.press('Control+a');
  await name.press('Control+c');
  await name.press('End');
  await name.press('Control+v');
  await expect(name).toHaveValue('InnInn');
  await name.press('Control+a');
  await name.press('Control+x');
  await expect(name).toHaveValue('');
  expect(await objects(page)).toHaveLength(3);
  await page.locator('header.top-bar [data-menu="file"]').focus();
  await page.evaluate(() => { const d = document.createElement('dialog'); d.innerHTML = '<button>OK</button>'; document.body.append(d); d.showModal(); });
  for (const k of ['Control+v', 'Control+x', 'Control+d']) await page.keyboard.press(k);
  await page.evaluate(() => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })));
  expect(await objects(page)).toHaveLength(3);
});

test('text selected on the page is copied as text', async ({ page }) => {
  await dining(page);
  await page.evaluate(() => {
    const h2 = [...document.querySelectorAll('aside.properties h2')].find((x) => x.textContent === '3 objects')!;
    getSelection()!.selectAllChildren(h2);
  });
  await page.keyboard.press('Control+x');
  expect(await objects(page)).toHaveLength(3);
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => (window as any).__app.canPaste())).toBe(false);
  // Clicking the map lets go of the text, so the next copy is of the map.
  await hover(page, 5, 4); await page.mouse.down(); await page.mouse.up();
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => (window as any).__app.canPaste())).toBe(true);
});

test('holding the paste keys adds one copy', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+c');
  await hover(page, 15, 12);
  await page.keyboard.down('Control');
  for (let i = 0; i < 5; i++) await page.keyboard.down('v');
  await page.keyboard.up('v');
  await page.keyboard.up('Control');
  expect(await objects(page)).toHaveLength(6);
});

test("a Mac's own Edit menu arrives as clipboard events, and a press that comes both ways acts once", async ({ page }) => {
  await dining(page);
  const send = (type: string) => page.evaluate((type) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    document.body.dispatchEvent(e);
    return e.defaultPrevented;
  }, type);
  expect(await send('beforepaste')).toBe(false); // nothing to paste yet
  expect(await send('beforecopy')).toBe(true);
  expect(await send('copy')).toBe(true);
  expect(await send('beforepaste')).toBe(true);
  await hover(page, 15, 12);
  await page.waitForTimeout(150);
  await send('paste');
  expect(await objects(page)).toHaveLength(6);
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
  });
  expect(await objects(page)).toHaveLength(9);
  await page.waitForTimeout(150);
  await send('cut');
  expect(await objects(page)).toHaveLength(6);
});

test('a locked layer stops a paste and says why; what can\'t be copied is named and never cut', async ({ page }) => {
  await dining(page);
  await page.keyboard.press('Control+c');
  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers.find((l: any) => l.kind === 'objects').locked = true; });
  await hover(page, 15, 12);
  await page.keyboard.press('Control+v');
  expect(await objects(page)).toHaveLength(3);
  expect(await notice(page)).toBe('Objects is locked');
  await page.evaluate(() => { const app = (window as any).__app; app.doc.layers.find((l: any) => l.kind === 'objects').locked = false; });
  await pushForest(page, 'woods', 12, 2, 16, 6);
  await select(page, ['table', 'woods']);
  await page.keyboard.press('Control+x');
  expect(await objects(page)).toHaveLength(2);
  expect(await page.evaluate(() => (window as any).__app.doc.scatter.length)).toBe(1);
  expect(await notice(page)).toBe("Cut. Scatter areas and roofs can't be copied, so they stay.");
  expect(await selected(page)).toEqual(['woods']);
  await page.keyboard.press('Control+c');
  expect(await notice(page)).toBe("Scatter areas and roofs can't be copied");
  await hover(page, 8, 12);
  await page.keyboard.press('Control+v');
  expect((await objects(page))[2].asset).toBe('starter:table');
});

test('the Edit menu greys out what has nothing to act on; closing the project forgets the copy', async ({ page }) => {
  await dining(page);
  const off = async () => {
    await page.locator('header.top-bar [data-menu="edit"]').click();
    const ids = await page.locator('div.menu button:disabled').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.action));
    await page.keyboard.press('Escape');
    return ids;
  };
  expect(await off()).toEqual(['paste']);
  await menuAction(page, 'copy');
  await select(page, []);
  expect(await off()).toEqual(['cut', 'copy', 'duplicate']);
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  await actionsIdle(page);
  expect(await off()).toEqual(['cut', 'copy', 'paste', 'duplicate']);
  await page.keyboard.press('Control+v');
  expect(await objects(page)).toHaveLength(0);
});

test('Ctrl+C with nothing selected leaves a half-drawn wall alone', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await hover(page, 3, 3); await page.mouse.down(); await page.mouse.up();
  await hover(page, 7, 3); await page.mouse.down(); await page.mouse.up();
  for (const k of ['Control+c', 'Control+x', 'Control+d', 'Control+v']) await page.keyboard.press(k);
  await hover(page, 7, 6); await page.mouse.down(); await page.mouse.up();
  await page.keyboard.press('Enter');
  const walls = await page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => w.points.length));
  expect(walls).toEqual([3]);
});
