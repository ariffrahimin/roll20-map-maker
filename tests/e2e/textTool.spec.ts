import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { actionsIdle, menuAction, openApp, resetView } from './helpers';

const doc = (page: Page) => page.evaluate(() => { const { names, notes } = (window as any).__app.doc; return { names: names?.items ?? [], notes: notes?.items ?? [] } as { names: any[]; notes: any[] }; });
const names = async (page: Page) => (await doc(page)).names.map((n) => n.text);
const steps = (page: Page) => page.evaluate(() => (window as any).__app.history.done.map((c: any) => c.label));
const inField = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).dataset.writes !== undefined);
const panel = (page: Page) => page.locator('.props');
/** The point of the window over this place on the map. */
const spot = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [x, y]);
async function click(page: Page, x: number, y: number): Promise<void> {
  const at = await spot(page, x, y);
  await page.mouse.click(at.x, at.y);
}
async function text(page: Page, kind: 'name' | 'note' = 'name'): Promise<void> {
  await openApp(page);
  await resetView(page);
  await page.keyboard.press('n');
  await page.locator(`[data-text-kind="${kind}"]`).click();
}
const note = (number: number, x = 1, y = 1, title = '') => ({ id: `n${number}`, pos: { x, y }, number, title, text: '' });
const putNotes = (page: Page, items: object[]) => page.evaluate((items) => { const app = (window as any).__app; app.doc.notes = { items }; app.settingsChanged(); app.refresh(); }, items);

test('a click, the letters and Enter make a name, as one step', async ({ page }) => {
  await text(page);
  await click(page, 3.3, 2.7);
  expect(await inField(page)).toBe(true);
  await page.keyboard.type("The Miller's");
  expect(await names(page)).toEqual(["The Miller's"]);
  expect(await steps(page)).toEqual([]);
  await expect(page.locator('[data-save-status]')).toHaveText('Unsaved changes');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Rest');
  await page.keyboard.press('Enter');
  const [n] = (await doc(page)).names;
  expect(n).toMatchObject({ text: "The Miller's\nRest", letters: 'storybook', size: 1, color: '#f7ecd2', rotation: 0 });
  expect([n.pos.x, n.pos.y]).toEqual([expect.closeTo(3.3, 1), expect.closeTo(2.7, 1)]);
  expect(await steps(page)).toEqual(['Add name']);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await names(page)).toEqual([]);
  await page.keyboard.press('Control+Shift+z');
  expect(await names(page)).toEqual(["The Miller's\nRest"]);
});

test('the next name has what the last one had, and a click while typing begins it', async ({ page }) => {
  await text(page);
  await click(page, 3, 2);
  // Chosen before the first letter: the cursor is back in the field each time.
  await page.locator('[data-letters="carved"]').click();
  await page.locator('[data-name-color="#8d2b1f"]').click();
  await page.keyboard.type('Inn');
  await page.locator('[data-name-size]').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1.5');
  await page.locator('[data-name-angle]').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');
  expect(await steps(page)).toEqual([]);
  await panel(page).locator('[data-name-text]').click();
  await page.keyboard.press('Escape');
  expect([await names(page), await steps(page)]).toEqual([['Inn'], ['Add name']]);
  await click(page, 8, 2);
  await page.keyboard.type('Smithy');
  await click(page, 8, 6);
  expect(await inField(page)).toBe(true);
  await page.keyboard.type('Mill');
  await page.keyboard.press('Escape');
  const all = (await doc(page)).names;
  expect(all.map((n) => n.text)).toEqual(['Inn', 'Smithy', 'Mill']);
  for (const n of all) expect(n).toMatchObject({ letters: 'carved', size: 1.5, color: '#8d2b1f', rotation: 30 });
  expect(await steps(page)).toEqual(['Add name', 'Add name', 'Add name']);
});

test('letters, size, colour and angle of a name are a step each', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  await page.keyboard.type('Keep');
  await page.keyboard.press('Enter');
  const look = async () => { const [{ letters, size, color, rotation }] = (await doc(page)).names; return [letters, size, color, rotation]; };
  for (const k of ['carved', 'old-script', 'by-hand', 'plain', 'storybook']) {
    await page.locator(`[data-letters="${k}"]`).click();
    expect((await look())[0]).toBe(k);
    await expect(page.locator(`[data-letters="${k}"]`)).toHaveAttribute('aria-pressed', 'true');
  }
  for (const c of ['#2a1c10', '#8d2b1f', '#123c55', '#2f5a2c', '#f7ecd2']) {
    await page.locator(`[data-name-color="${c}"]`).click();
    expect((await look())[2]).toBe(c);
  }
  await page.locator('[data-name-own-color]').fill('#ff00aa');
  await page.locator('[data-name-size]').fill('9');
  await page.locator('[data-name-size]').press('Enter');
  await page.locator('[data-name-angle]').fill('-30');
  await page.locator('[data-name-angle]').press('Enter');
  expect(await look()).toEqual(['storybook', 6, '#ff00aa', 330]);
  expect(await steps(page)).toHaveLength(1 + 5 + 5 + 3);
  for (let i = 0; i < 13; i++) await page.locator('[data-action="undo-button"]').click();
  expect(await look()).toEqual(['storybook', 1, '#f7ecd2', 0]);
});

test('a name is emptied and goes; one without a letter was never there', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  await page.keyboard.type('Keep');
  await page.keyboard.press('Enter');
  await click(page, 5, 4);
  await panel(page).locator('[data-name-text]').fill('');
  await page.keyboard.press('Enter');
  expect([await names(page), await steps(page)]).toEqual([[], ['Add name', 'Delete name']]);
  await page.locator('[data-action="undo-button"]').click();
  expect(await names(page)).toEqual(['Keep']);
  // Undo takes back the empty one only.
  await click(page, 5, 7);
  expect(await names(page)).toEqual(['Keep', '']);
  await menuAction(page, 'undo');
  expect(await names(page)).toEqual(['Keep']);
  await click(page, 5, 7);
  await page.keyboard.press('Escape');
  expect([await names(page), await steps(page)]).toEqual([['Keep'], ['Add name']]);
});

test('notes: number, title and text, and the list of them', async ({ page }) => {
  await text(page, 'note');
  await expect(panel(page)).toContainText('None yet.');
  for (const [i, title] of ['Hall', '', 'Kitchen'].entries()) {
    await click(page, 2 + i * 2, 2);
    await page.keyboard.type(title);
  }
  await page.keyboard.press('Enter');
  await page.keyboard.type('Rats.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Four of them.');
  const rows = page.locator('.note-list button');
  await expect(rows).toHaveText(['1. Hall', '2.', '3. Kitchen']);
  await page.locator('[data-note-number]').fill('1');
  await page.locator('[data-note-number]').press('Enter');
  await expect(rows).toHaveText(['1. Kitchen', '2.', '3. Hall']);
  expect((await doc(page)).notes).toMatchObject([{ number: 3, title: 'Hall', text: '' }, { number: 2, title: '' }, { number: 1, title: 'Kitchen', text: 'Rats.\nFour of them.' }]);
  await page.locator('[data-note-number]').fill('1.4');
  await page.locator('[data-note-number]').press('Enter');
  await expect(page.locator('[data-note-number]')).toHaveValue('1');
  expect(await steps(page)).toEqual(['Add note', 'Add note', 'Add note', 'Change note']);
  // The one picked is marked, and its title follows in the list while it is typed.
  await rows.nth(1).click();
  await page.locator('[data-note-title]').fill("Robbers' niche");
  await expect(rows.nth(1)).toHaveText("2. Robbers' niche");
  await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('a click in the list brings a note into view; a long list scrolls by itself', async ({ page }) => {
  await text(page, 'note');
  await page.evaluate(() => { const w = window as any; w.__app.setDoc(w.__mapDoc.createMap({ width: 100, height: 100 })); w.__app.setTool('text'); w.__app.zoomTo(1); });
  await putNotes(page, Array.from({ length: 200 }, (_, i) => note(i + 1, (i % 20) * 5 + 2, Math.floor(i / 20) * 10 + 2, i === 11 ? "Robbers' niche" : '')));
  const rows = page.locator('.note-list button');
  await expect(rows.nth(11)).toHaveText("12. Robbers' niche");
  await expect(rows.nth(12)).toHaveText('13.');
  const seen = () => page.evaluate(() => {
    const app = (window as any).__app, n = app.doc.notes.items.find((x: any) => x.id === app.selected()[0]), s = app.renderer.viewport.gridToScreen(n.pos), { width, height } = app.renderer.screenSize;
    return [n.number, s.x > 0 && s.y > 0 && s.x < width && s.y < height];
  });
  await rows.nth(199).click();
  expect(await seen()).toEqual([200, true]);
  const top = await page.locator('.note-list').evaluate((el) => el.scrollTop);
  expect(top).toBeGreaterThan(500);
  const view = await page.evaluate(() => (window as any).__app.currentView());
  await rows.nth(198).click();
  expect(await seen()).toEqual([199, true]);
  // It was in view already: the map stays, and so does the list.
  expect(await page.evaluate(() => (window as any).__app.currentView())).toEqual(view);
  expect(Math.abs(await page.locator('.note-list').evaluate((el) => el.scrollTop) - top)).toBeLessThan(40);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
});

test('what the fields take, and what they keep for themselves', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  const field = page.locator('[data-name-text]');
  // The Enter that ends a letter put together from several keys.
  await field.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
  expect(await inField(page)).toBe(true);
  await page.keyboard.type('r[n');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  expect(await names(page)).toEqual(['r[']);
  await page.keyboard.press('Control+z');
  expect(await names(page)).toEqual(['r[n']);
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('text');
  await field.fill('x'.repeat(120));
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
  await page.keyboard.type('y');
  await expect(field).toHaveValue('x'.repeat(120));
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(3);
  expect(await names(page)).toEqual(['x'.repeat(120)]);
});

test('a letter put together from several keys is left alone until it is done', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  await cdp.send('Input.insertText', { text: '日本' });
  expect(await names(page)).toEqual(['日本']);
  await page.keyboard.press('Enter');
  expect(await steps(page)).toEqual(['Add name']);
});

test('saving, undo, another tool, map and project each take what is being typed first', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  await page.keyboard.type('Inn');
  await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  await actionsIdle(page);
  expect(await steps(page)).toEqual(['Add name']);
  await expect(page.locator('[data-save-status]')).toHaveText('All changes saved');
  // The cursor is still there.
  await page.keyboard.type('s');
  expect(await names(page)).toEqual(['Inns']);
  await menuAction(page, 'undo');
  expect(await names(page)).toEqual(['Inn']);
  await page.locator('[data-name-text]').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.locator('[data-tool="wall"]').click();
  expect([await names(page), await steps(page)]).toEqual([['Inn!'], ['Add name', 'Change name']]);
  await page.locator('[data-tool="text"]').click();
  await click(page, 9, 7);
  await page.keyboard.type('Mill');
  await page.evaluate(() => { const app = (window as any).__app; (window as any).__first = app.doc; (window as any).__shell.actions.newMap?.(); });
  await page.evaluate(() => (window as any).__app.finishPending());
  expect(await page.evaluate(() => (window as any).__first.names.items.map((n: any) => n.text))).toEqual(['Inn!', 'Mill']);
});

test('another map leaves the text on its own; New project asks about it', async ({ page }) => {
  await text(page);
  await click(page, 5, 4);
  await page.keyboard.type('Inn');
  await page.evaluate(() => { const w = window as any; w.__first = w.__app.doc; w.__app.setDoc(w.__mapDoc.createMap({ width: 10, height: 10 })); });
  expect(await names(page)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__first.names.items.map((n: any) => n.text))).toEqual(['Inn']);
  await page.keyboard.press('n');
  await click(page, 5, 4);
  await page.keyboard.type('Mill');
  await page.evaluate(() => void (window as any).__shell.actions.newProject());
  await expect(page.locator('dialog h2')).toHaveText('Unsaved changes');
  expect(await steps(page)).toEqual(['Add name']);
});

test('the recovery copy has what is still being typed, and closing asks', async ({ page }) => {
  await text(page, 'note');
  await click(page, 5, 4);
  await page.keyboard.press('Enter');
  const long = 'All of this is only being typed. '.repeat(7);
  const kept = () => page.evaluate(async () => {
    const w = window as any;
    await w.__shell.actions.autosaver.tick();
    return [...await w.__app.platform.appDataRead('autosave.mapproject')] as number[];
  }).then((bytes) => Object.values(unzipSync(new Uint8Array(bytes), { filter: (f) => f.name.endsWith('.json') })).map((b) => strFromU8(b)).join());
  await page.keyboard.insertText(long.slice(0, 100));
  expect(await kept()).toContain(long.slice(0, 100));
  await page.keyboard.insertText(long.slice(100));
  expect(await kept()).toContain(long.trim());
  expect(await steps(page)).toEqual([]);
  await page.evaluate(() => void (window as any).__shell.actions.readyToClose());
  await expect(page.locator('dialog h2')).toHaveText('Unsaved changes');
  expect((await doc(page)).notes[0].text).toBe(long.trimEnd());
});

test('a tap sets a name down and leaves the cursor in its field', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true }), page = await context.newPage();
  await text(page);
  const at = await spot(page, 5, 4);
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(100);
  expect(await inField(page)).toBe(true);
  await page.keyboard.type('Inn');
  expect(await names(page)).toEqual(['Inn']);
  await context.close();
});

test('locked notes: a message with Unlock', async ({ page }) => {
  await text(page, 'note');
  await page.evaluate(() => { (window as any).__app.doc.notes = { locked: true, items: [] }; });
  await click(page, 5, 4);
  await expect(page.locator('.map-notice')).toContainText('Notes is locked');
  await page.locator('[data-open-layer]').click();
  await click(page, 5, 4);
  expect((await doc(page)).notes).toHaveLength(1);
});

test('the Library sends a search for names to the Text tool, with the right choice', async ({ page }) => {
  await openApp(page);
  await page.locator('aside input[type="search"]').first().fill('note');
  await page.locator('[data-open-tool]').click();
  await expect(page.locator('[data-text-kind="note"]')).toHaveClass(/active/);
  await page.locator('aside input[type="search"]').first().fill('label');
  await page.locator('[data-open-tool]').click();
  await expect(page.locator('[data-text-kind="name"]')).toHaveClass(/active/);
});

const seed = (page: Page, texts: { names?: object[]; notes?: object[] }, base = '') => page.evaluate(([texts, base]) => {
  const app = (window as any).__app, b = new (window as any).__templates.MapBuilder('Test', 30, 20, 'grass');
  if (base) new Function('b', base)(b);
  if (texts.names) b.doc.names = { items: texts.names };
  if (texts.notes) b.doc.notes = { items: texts.notes };
  app.setDoc(b.doc);
}, [texts, base] as const);
const name = (id: string, x: number, y: number, more: object = {}) => ({ id, pos: { x, y }, text: 'Old mill', letters: 'storybook', size: 1, color: '#f7ecd2', rotation: 0, ...more });

test('Select picks, drags and turns a name, and a double click goes to its text', async ({ page }) => {
  await openApp(page);
  await seed(page, { names: [name('mill', 5, 6)], notes: [note(1, 5, 2)] });
  await resetView(page);
  await page.keyboard.press('v');
  const from = await spot(page, 5, 6), to = await spot(page, 6.33, 7.21);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  const at = (await doc(page)).names[0].pos;
  expect([at.x, at.y]).toEqual([expect.closeTo(6.33, 1), expect.closeTo(7.21, 1)]);
  await expect(panel(page).locator('h2').first()).toHaveText('Name');
  await expect(panel(page).locator('[data-turn]')).toHaveText(['Turn left', 'Turn right']);
  await page.keyboard.press('r');
  await panel(page).locator('[data-turn="right"]').click();
  await expect(panel(page).locator('[data-name-angle]')).toHaveValue('30');
  await page.keyboard.press('Escape');
  expect(await steps(page)).toEqual(['Move', 'Turn', 'Turn']);
  await page.mouse.dblclick(to.x, to.y);
  expect(await inField(page)).toBe(true);
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  const hall = await spot(page, 5, 2);
  await page.mouse.dblclick(hall.x, hall.y);
  await expect(panel(page).locator('[data-note-title]')).toBeFocused();
  expect(await names(page)).toEqual(['Old mill!']);
  await expect(panel(page).locator('[data-turn]')).toHaveCount(0);
});

test('a name being typed can be turned with the buttons before its first letter', async ({ page }) => {
  await text(page);
  await click(page, 5, 5);
  await panel(page).locator('[data-turn="left"]').click();
  expect(await inField(page)).toBe(true);
  await page.keyboard.type('Inn');
  await page.keyboard.press('Enter');
  expect((await doc(page)).names).toMatchObject([{ text: 'Inn', rotation: 345 }]);
  expect(await steps(page)).toEqual(['Add name']);
});

test('several names say what they share, and several things are counted', async ({ page }) => {
  await openApp(page);
  await seed(page, { names: [name('a', 5, 5), name('b', 9, 9, { size: 2 })], notes: [note(1, 3, 3), note(2, 4, 4)] }, "b.obj('chest', 12, 12)");
  const pick = (ids: string[]) => page.evaluate((ids) => { const app = (window as any).__app; app.select(ids.map((id: string) => (id === 'chest' ? app.doc.objects[0].id : id))); }, ids);
  await pick(['a', 'b']);
  await expect(panel(page).locator('h2').first()).toHaveText('2 names');
  await expect(panel(page).locator('[data-name-size]')).toHaveAttribute('placeholder', 'Mixed');
  await expect(panel(page).locator('[data-letters="storybook"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page).locator('[data-name-text]')).toHaveCount(0);
  await panel(page).locator('[data-letters="carved"]').click();
  expect([(await doc(page)).names.map((n) => n.letters), await steps(page)]).toEqual([['carved', 'carved'], ['Change name']]);
  await pick(['n1', 'n2']);
  await expect(panel(page).locator('[data-selection-summary]')).toHaveText('2 notes');
  await pick(['chest', 'a', 'b', 'n1']);
  await expect(panel(page).locator('[data-selection-summary]')).toHaveText('1 object, 2 names, 1 note');
  await panel(page).locator('[data-action="delete-selection"]').click();
  expect(await doc(page)).toMatchObject({ names: [], notes: [{ number: 2 }] });
  await page.keyboard.press('Control+z');
  expect((await doc(page)).names.length + (await doc(page)).notes.length).toBe(4);
});

test('the marks of a name and a note stay round them in a house that is dragged and turned', async ({ page }) => {
  await openApp(page);
  await seed(page, { names: [name('mill', 5.5, 5.5)], notes: [note(100, 7, 5)] }, 'b.room(4, 4, 8, 6)');
  await resetView(page);
  const shown = async (dragged: boolean) => page.evaluate((dragged) => {
    const { renderer: r } = (window as any).__app, b = r.selection;
    // Each mark's corners on the map, from the draw calls of the outline.
    const out: number[][] = [];
    for (const { data } of b.context.instructions.filter((i: any) => i.action === 'stroke').slice(0, 1)) for (const { shape } of data.path.shapePath.shapePrimitives) {
      const pts = shape.points as number[], xs: number[] = [], ys: number[] = [];
      for (let i = 0; i < pts.length; i += 2) { const p = r.world.toLocal(b.toGlobal({ x: pts[i], y: pts[i + 1] })); xs.push(p.x); ys.push(p.y); }
      out.push([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), (Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2].map((v) => Math.round(v * 100) / 100));
    }
    return { boxes: out.slice(-2), dragged };
  }, dragged);
  await page.evaluate(() => (window as any).__app.selectAll());
  const still = (await shown(false)).boxes;
  expect(still[0][0]).toBeGreaterThan(still[0][1] * 2);
  const from = await spot(page, 8.5, 6.5), to = await spot(page, 12.5, 8.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.keyboard.press('r');
  const turned = (await shown(true)).boxes;
  await page.mouse.up();
  const { names: [n], notes: [m] } = await doc(page);
  expect(turned.map((b) => b.slice(0, 2))).toEqual(still.map((b) => b.slice(0, 2)));
  expect(turned.map((b) => b.slice(2))).toEqual([n, m].map(({ pos }) => [expect.closeTo(pos.x, 1), expect.closeTo(pos.y, 1)]));
  expect(n.pos.x).not.toBe(5.5);
});

test('the first click in the Layers panel counts while a name is being typed', async ({ page }) => {
  await text(page);
  await click(page, 3, 2);
  await page.keyboard.type('Inn');
  const row = page.locator('[data-layer="text:names"]');
  await row.locator('[data-action="toggle-locked"]').click();
  await expect(row.locator('[data-action="toggle-locked"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await names(page)).toEqual(['Inn']);
  expect(await steps(page)).toContain('Add name');
  await click(page, 6, 2);
  await expect(page.locator('.map-notice')).toContainText('Names is locked');
});

test('saving in the middle of a sentence keeps the blank and the new line under the cursor', async ({ page }) => {
  await text(page, 'note');
  await click(page, 3, 2);
  await page.locator('[data-note-text]').click();
  await page.keyboard.type('In the chest:');
  await page.keyboard.press('Enter');
  await page.evaluate(() => (window as any).__app.writing.land());
  expect((await doc(page)).notes[0].text).toBe('In the chest:');
  await page.keyboard.type('10 gp ');
  await page.evaluate(() => (window as any).__app.writing.land());
  await page.keyboard.type('and a key');
  expect((await doc(page)).notes[0].text).toBe('In the chest:\n10 gp and a key');
});

test('Esc that ends a letter put together from several keys stays in the field', async ({ page }) => {
  await text(page);
  await click(page, 3, 2);
  await page.keyboard.type('Inn');
  await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true })));
  expect(await inField(page)).toBe(true);
  await page.keyboard.press('Escape');
  expect(await inField(page)).toBe(false);
});

test('a click in the list says so when the notes are locked', async ({ page }) => {
  await text(page, 'note');
  await page.evaluate(() => { const app = (window as any).__app; app.doc.notes = { locked: true, items: [{ id: 'n1', pos: { x: 1, y: 1 }, number: 1, title: 'Hall', text: '' }] }; app.settingsChanged(); app.refresh(); });
  await panel(page).locator('[data-note="n1"]').click();
  await expect(page.locator('.map-notice')).toContainText('Notes is locked');
  await page.locator('[data-open-layer]').click();
  await panel(page).locator('[data-note="n1"]').click();
  await expect(panel(page).locator('[data-note-title]')).toHaveValue('Hall');
});

test('Delete on a name without a letter is no step', async ({ page }) => {
  await text(page);
  await click(page, 3, 2);
  await panel(page).locator('[data-action="delete-selection"]').click();
  expect(await names(page)).toEqual([]);
  expect(await steps(page)).toEqual([]);
});
