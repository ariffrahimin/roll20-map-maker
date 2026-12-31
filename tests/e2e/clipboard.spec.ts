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

/** The scatter areas, each with the box around it. */
const areas = (page: Page): Promise<{ id: string; x: number; y: number; w: number; h: number }[]> => page.evaluate(() => {
  const { width, scatter = [] } = (window as any).__app.doc, cols = width * 8;
  return scatter.map((a: { id: string; mask: Uint8Array }) => {
    const i = [...a.mask.keys()].filter((k) => a.mask[k]), xs = new Set(i.map((k) => k % cols)), ys = new Set(i.map((k) => Math.floor(k / cols)));
    return { id: a.id, x: Math.min(...xs) / 8, y: Math.min(...ys) / 8, w: xs.size / 8, h: ys.size / 8 };
  });
});
/** Its trees, seen from its upper left corner. */
const trees = async (page: Page, id: string) => {
  const { x, y } = (await areas(page)).find((a) => a.id === id)!;
  await page.evaluate(() => (window as any).__app.renderer.settled());
  return page.evaluate(([id, x, y]) => (window as any).__app.renderer.scatter.instancesOf(id).map((i: any) => `${i.asset} ${(i.pos.x - (x as number)).toFixed(4)} ${(i.pos.y - (y as number)).toFixed(4)} ${i.rotation.toFixed(2)}`).sort(), [id, x, y] as const);
};
/** Builds a hut with a roof at 1, 10 and returns the roof's id. */
const roofed = (page: Page): Promise<string> => page.evaluate(() => {
  const app = (window as any).__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
  t.roof = 'thatch';
  t.onPointerDown(e(1.5, 10.5)); t.onPointerMove(e(3.5, 12.5)); t.onPointerUp(e(3.5, 12.5));
  return (window as any).__roofs.roofGroups(app.doc)[0].id;
});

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
  // A number box of what is picked, then the map's name, which shows with nothing picked.
  const angle = page.locator('[data-object-angle]'), ids = await page.evaluate(() => (window as any).__app.selected());
  await angle.fill('45');
  await angle.press('Control+a');
  await angle.press('Control+x');
  await expect(angle).toHaveValue('');
  expect(await objects(page)).toHaveLength(3);
  await page.evaluate(() => (window as any).__app.select([]));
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
  await page.evaluate((ids) => (window as any).__app.select(ids), ids);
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
  const roof = await roofed(page);
  await select(page, ['table', 'woods', roof]);
  await page.keyboard.press('Control+x');
  expect(await objects(page)).toHaveLength(2);
  expect(await areas(page)).toEqual([]);
  expect(await notice(page)).toBe("Cut. Roofs without their house can't be copied, so they stay.");
  expect(await selected(page)).toEqual([roof]);
  await page.keyboard.press('Control+c');
  expect(await notice(page)).toBe("Roofs without their house can't be copied");
  await hover(page, 8, 12);
  await page.keyboard.press('Control+v');
  expect((await objects(page))[2].asset).toBe('starter:table');
  expect((await areas(page)).map((a) => [a.w, a.h])).toEqual([[4, 4]]);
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
  expect(await off()).toEqual(['cut', 'copy', 'duplicate', 'save-room']);
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  await actionsIdle(page);
  expect(await off()).toEqual(['cut', 'copy', 'paste', 'duplicate', 'save-room']);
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

/** What the map holds: its objects, the squares of row 14 that are cave, its rooms' squares, and whether there is a step to undo. */
const holds = (page: Page) => page.evaluate(() => {
  const { doc, history } = (window as any).__app, w = doc.width * 8;
  const cave = [4, 6, 8, 10, 12].filter((x) => doc.cave?.mask[14 * 8 * w + x * 8]);
  return { objects: doc.objects.length, cave, rooms: doc.rooms ? doc.rooms.ids.filter((v: number) => v).length : 0, undo: history.canUndo() };
});
/** A crate picked with something copied before, and the Rooms tool dragging from (4, 14) to (8, 14), or to (8, 17) for a box. */
async function dragging(page: Page, shape: 'cave' | 'box', copied: boolean) {
  await dining(page);
  await select(page, ['table']);
  if (copied) await page.evaluate(() => (window as any).__app.copySelection());
  await page.evaluate((shape) => { const a = (window as any).__app; a.setTool('room'); a.tools.room.shape = shape; }, shape);
  await hover(page, 4, 14);
  await page.mouse.down();
  await hover(page, 6, 14);
  await hover(page, 8, shape === 'box' ? 17 : 14);
}

for (const [k, objects] of [['c', 3], ['x', 2], ['v', 4], ['d', 4]] as const) {
  test(`Ctrl+${k.toUpperCase()} in the middle of a cave stroke makes the cave first, as its own step`, async ({ page }) => {
    await dragging(page, 'cave', true);
    await page.keyboard.press(`Control+${k}`);
    expect(await holds(page)).toEqual({ objects, cave: [4, 6, 8], rooms: 0, undo: true });
    await hover(page, 12, 14);
    await page.mouse.up();
    expect((await holds(page)).cave).toEqual([4, 6, 8]);
    if (k !== 'c') {
      await undo(page);
      expect(await holds(page)).toEqual({ objects: 3, cave: [4, 6, 8], rooms: 0, undo: true });
    }
    await undo(page);
    expect(await holds(page)).toEqual({ objects: 3, cave: [], rooms: 0, undo: false });
  });
}

test('a copy key with nothing to do, or only a notice to give, leaves a cave stroke going on', async ({ page }) => {
  const goesOn = async (keys: string[], set: () => Promise<unknown>, copied: boolean) => {
    await dragging(page, 'cave', copied);
    await set();
    for (const k of keys) {
      await page.keyboard.press(k);
      expect(await holds(page), k).toEqual({ objects: 3, cave: [], rooms: 0, undo: false });
    }
    await hover(page, 12, 14);
    await page.mouse.up();
    expect((await holds(page)).cave, keys.join()).toEqual([4, 6, 8, 10, 12]);
  };
  // Nothing picked and nothing copied.
  await goesOn(['Control+c', 'Control+x', 'Control+v', 'Control+d'], () => select(page, []), false);
  // A door alone can't be copied.
  await goesOn(['Control+c', 'Control+x', 'Control+d'], () => page.evaluate(() => {
    const a = (window as any).__app;
    a.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }], kinds: ['door', 'wall'] });
    a.select(['opening:w@1.5,1']);
    if (!a.selected().length) throw new Error('no door picked');
  }), false);
  // The layer it would go on is locked.
  await goesOn(['Control+v'], () => page.evaluate(() => { const a = (window as any).__app; a.doc.layers.filter((l: any) => l.kind === 'objects').forEach((l: any) => (l.locked = true)); }), true);
  expect(await notice(page)).toBe('Objects is locked');
});

test('Ctrl+C and Ctrl+X leave a room box being dragged going on, and Ctrl+X takes nothing meanwhile', async ({ page }) => {
  const objects = 3;
  for (const k of ['c', 'x']) {
    await dragging(page, 'box', false);
    await page.keyboard.press(`Control+${k}`);
    expect(await holds(page), k).toEqual({ objects, cave: [], rooms: 0, undo: false });
    await hover(page, 10, 17);
    await page.mouse.up();
    expect(await holds(page), k).toMatchObject({ objects, cave: [], undo: true });
    expect((await holds(page)).rooms, k).toBeGreaterThan(0);
    await undo(page);
    expect(await holds(page), k).toEqual({ objects, cave: [], rooms: 0, undo: false });
  }
});

test('a note that is cut keeps its number, a copied one gets the next, also on another map of the project', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const { doc } = (window as any).__app;
    doc.names = { items: [{ id: 'inn', pos: { x: 8, y: 4 }, text: 'Inn', letters: 'plain', size: 1, color: '#f7ecd2', rotation: 0 }] };
    doc.notes = { items: [1, 2, 3].map((number) => ({ id: `n${number}`, pos: { x: 2 + number, y: 4 }, number, title: `Room ${number}`, text: '' })) };
  });
  const texts = () => page.evaluate(() => { const { names, notes } = (window as any).__app.doc; return [...(names?.items ?? []).map((n: any) => n.text), ...(notes?.items ?? []).map((n: any) => `${n.number} ${n.title}`)]; });
  await page.keyboard.press('v');
  await select(page, ['n2']);
  await page.keyboard.press('Control+x');
  expect(await texts()).toEqual(['Inn', '1 Room 1', '3 Room 3']);
  await hover(page, 6, 7);
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+v');
  expect(await texts()).toEqual(['Inn', '1 Room 1', '3 Room 3', '2 Room 2', '4 Room 2']);
  await undo(page);
  await undo(page);
  await undo(page);
  expect(await texts()).toEqual(['Inn', '1 Room 1', '2 Room 2', '3 Room 3']);
  await select(page, ['inn', 'n2', 'n3']);
  await page.keyboard.press('Control+c');
  await page.evaluate(() => { const w = window as any; w.__shell.actions.session.addMap(w.__mapDoc.createMap({ name: 'Second' })); });
  await hover(page, 6, 7);
  await page.keyboard.press('Control+v');
  expect(await texts()).toEqual(['Inn', '1 Room 2', '2 Room 3']);
  expect(await selected(page)).toHaveLength(3);
  await menuAction(page, 'duplicate');
  expect(await texts()).toEqual(['Inn', 'Inn', '1 Room 2', '2 Room 3', '3 Room 2', '4 Room 3']);
});

test('a name without a letter yet is not copied; one that is being typed is, as it will be', async ({ page }) => {
  await openApp(page);
  const texts = () => page.evaluate(() => ((window as any).__app.doc.names?.items ?? []).map((n: any) => n.text));
  await page.keyboard.press('n');
  for (const action of ['duplicate', 'copy', 'cut']) {
    await hover(page, 6, 5);
    await page.mouse.down();
    await page.mouse.up();
    expect(await texts()).toEqual(['']);
    // As the Edit menu does, which leaves the field as it is.
    await page.evaluate((a) => { const app = (window as any).__app; if (a === 'duplicate') app.duplicateSelection(); else if (a === 'copy') app.copySelection(); else app.cutSelection(); }, action);
    expect(await texts(), action).toEqual([]);
    expect(await page.evaluate(() => (window as any).__app.canPaste()), action).toBe(false);
  }
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.type(' Inn ');
  await page.evaluate(() => (window as any).__app.duplicateSelection());
  expect(await texts()).toEqual(['Inn', 'Inn']);
  expect(await page.evaluate(() => (window as any).__app.history.done.map((c: any) => c.label))).toEqual(['Add name', 'Duplicate']);
});

test('a scatter area alone is copied, duplicated and cut, with the same trees, each in one step', async ({ page }) => {
  await openApp(page);
  await pushForest(page, 'woods', 3, 3, 7, 6);
  await select(page, ['woods']);
  const own = await trees(page, 'woods');
  expect(own.length).toBeGreaterThan(5);
  await page.keyboard.press('Control+c');
  expect(await notice(page)).toBeNull();
  await hover(page, 14, 9);
  await page.keyboard.press('Control+v');
  let all = await areas(page);
  expect(all.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([[3, 3, 4, 3], [12, 7.5, 4, 3]]);
  expect(await selected(page)).toEqual([all[1].id]);
  expect(await trees(page, all[1].id)).toEqual(own);
  await undo(page);
  expect(await areas(page)).toHaveLength(1);

  await select(page, ['woods']);
  await menuAction(page, 'duplicate');
  all = await areas(page);
  expect(all.map(({ x, y }) => [x, y])).toEqual([[3, 3], [4, 4]]);
  expect(await trees(page, all[1].id)).toEqual(own);
  await page.keyboard.press('Control+x');
  expect((await areas(page)).map((a) => a.id)).toEqual(['woods']);
  await undo(page);
  expect((await areas(page)).map((a) => a.id)).toEqual(all.map((a) => a.id));
});

test('Select all picks scatter areas too, and Delete after it clears them', async ({ page }) => {
  await dining(page);
  await pushForest(page, 'woods', 12, 2, 16, 6);
  await menuAction(page, 'select-all');
  expect((await selected(page)).sort()).toEqual(['chair-1', 'chair-2', 'table', 'woods']);
  await page.keyboard.press('Delete');
  expect([await objects(page), await areas(page)]).toEqual([[], []]);
  await undo(page);
  expect([(await objects(page)).length, (await areas(page)).length]).toEqual([3, 1]);
});
