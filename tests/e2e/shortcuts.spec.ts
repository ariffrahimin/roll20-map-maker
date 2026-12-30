import { expect, test, type Page } from '@playwright/test';
import { menuAction, openApp, settingsSaved } from './helpers';

const win = (page: Page) => page.locator('dialog.settings');
const row = (page: Page, id: string) => win(page).locator(`[data-key-row="${id}"]`);
const keys = (page: Page, id: string) => row(page, id).locator('kbd').allTextContents();
const change = (page: Page, id: string) => row(page, id).getByRole('button', { name: 'Change' }).click();
const done = (page: Page) => win(page).getByRole('button', { name: 'Done' }).click();
const tool = (page: Page): Promise<string> => page.evaluate(() => (window as any).__app.activeTool.id);
const overrides = (page: Page) => page.evaluate(() => (window as any).__settings.get().keys);

async function openTab(page: Page) {
  await page.keyboard.press('?');
  await expect(win(page).locator('[data-tab="shortcuts"]')).toHaveAttribute('aria-selected', 'true');
}
/** Gives an action new keys in the open tab. */
async function rebind(page: Page, id: string, press: string) {
  await change(page, id);
  await page.keyboard.press(press);
}

test('every action has a row with its keys; the fixed ones cannot be changed', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  await expect(win(page).locator('[data-key-row]')).toHaveCount(await page.evaluate(() => Object.keys((window as any).__app.keys.table).length));
  expect(await keys(page, 'tool:brush')).toEqual(['B']);
  expect(await keys(page, 'delete')).toEqual(['Delete', 'Backspace']);
  expect(await keys(page, 'redo')).toEqual(['Ctrl+Shift+Z', 'Ctrl+Y']);
  for (const id of ['copy', 'cut', 'paste', 'select-all']) await expect(row(page, id).locator('kbd')).toHaveCount(1);
  for (const id of ['copy', 'cut', 'paste', 'select-all']) await expect(row(page, id).getByRole('button')).toHaveCount(0);
  await expect(win(page)).toContainText('Middle button');
  await win(page).locator('input[type=search]').fill('ctrl+d');
  await expect(win(page).locator('[data-key-row]:visible')).toHaveCount(1);
  await expect(row(page, 'duplicate')).toBeVisible();
  await win(page).locator('input[type=search]').fill('teleport');
  await expect(win(page)).toContainText('Nothing is called that, and no shortcut has those keys.');
});

test('a new key shows everywhere at once, works after Done, and is remembered', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  await change(page, 'tool:brush');
  await expect(row(page, 'tool:brush')).toContainText('Press the new keys');
  await page.keyboard.press('k');
  expect(await keys(page, 'tool:brush')).toEqual(['K']);
  await expect(page.locator('[data-tool="brush"]')).toHaveAttribute('title', 'Paint (K)');
  await done(page);
  await page.keyboard.press('b');
  expect(await tool(page)).toBe('select');
  await page.keyboard.press('k');
  expect(await tool(page)).toBe('brush');
  await settingsSaved(page);
  await openApp(page);
  await page.keyboard.press('k');
  expect(await tool(page)).toBe('brush');
  await expect(page.locator('[data-tool="brush"]')).toHaveAttribute('title', 'Paint (K)');
});

test('a key in use is swapped only when asked', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  await rebind(page, 'tool:brush', 'v');
  await expect(row(page, 'tool:brush')).toContainText('V is Select. Swap them?');
  await row(page, 'tool:brush').getByRole('button', { name: 'Cancel' }).click();
  expect(await overrides(page)).toEqual({});
  await rebind(page, 'tool:brush', 'v');
  // Esc answers the question; it doesn't close the window.
  await page.keyboard.press('Escape');
  await expect(row(page, 'tool:brush')).not.toContainText('Swap them?');
  await expect(win(page)).toHaveCount(1);
  expect(await overrides(page)).toEqual({});
  await rebind(page, 'tool:brush', 'v');
  await row(page, 'tool:brush').getByRole('button', { name: 'Swap' }).click();
  expect([await keys(page, 'tool:brush'), await keys(page, 'tool:select')]).toEqual([['V'], ['B']]);
  await done(page);
  await page.keyboard.press('v');
  expect(await tool(page)).toBe('brush');
  await page.keyboard.press('b');
  expect(await tool(page)).toBe('select');
});

test('keys that cannot be used say why, and the row waits on', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  await change(page, 'rotate');
  await page.keyboard.press('Shift');
  await expect(row(page, 'rotate').locator('.key-note')).toHaveCount(0);
  for (const [press, why] of [
    ['Control+c', "Ctrl+C is Copy and can't be changed."],
    ['Alt+k', "That can't be a shortcut. Use a key, with Ctrl or Shift if you like."],
    ['Control+a', "Ctrl+A is Select all and can't be changed."],
    ['Enter', 'Enter is used to cancel and finish.'],
    ['Tab', 'Your computer needs Tab itself.'],
  ]) {
    await page.keyboard.press(press);
    await expect(row(page, 'rotate')).toContainText(why);
    await expect(row(page, 'rotate')).toContainText('Press the new keys');
  }
  await page.keyboard.press('Escape');
  await expect(row(page, 'rotate')).not.toContainText('Press the new keys');
  await expect(win(page)).toHaveCount(1);
  expect(await overrides(page)).toEqual({});
  await change(page, 'rotate');
  await change(page, 'flip');
  await expect(row(page, 'rotate')).not.toContainText('Press the new keys');
  await page.keyboard.press('k');
  expect([await keys(page, 'rotate'), await keys(page, 'flip')]).toEqual([['R'], ['K']]);
  // Going to another tab stops the waiting too.
  await change(page, 'flip');
  await win(page).locator('[data-tab="general"]').click();
  await page.keyboard.press('q');
  expect(await overrides(page)).toEqual({ flip: ['k'] });
});

test('reset one, and reset all', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  const reset = (id: string) => row(page, id).getByRole('button', { name: 'Reset' });
  await expect(reset('delete')).toHaveCount(0);
  await expect(win(page).getByRole('button', { name: 'Reset all shortcuts' })).toBeDisabled();
  await rebind(page, 'delete', 'x');
  await reset('delete').click();
  expect(await keys(page, 'delete')).toEqual(['Delete', 'Backspace']);
  // Its first key went to another action: the same question.
  await rebind(page, 'tool:brush', 'k');
  await rebind(page, 'grid', 'b');
  await reset('tool:brush').click();
  await expect(row(page, 'tool:brush')).toContainText('B is Show or hide the grid. Swap them?');
  await row(page, 'tool:brush').getByRole('button', { name: 'Swap' }).click();
  expect([await keys(page, 'tool:brush'), await keys(page, 'grid')]).toEqual([['B'], ['K']]);
  await rebind(page, 'save', 'F2');
  const ask = async (answer: string) => {
    await win(page).getByRole('button', { name: 'Reset all shortcuts' }).click();
    await page.locator('dialog.modal:not(.settings)').getByRole('button', { name: answer }).click();
  };
  await ask('Cancel');
  expect(await overrides(page)).toEqual({ grid: ['k'], save: ['f2'] });
  await ask('Reset all');
  expect(await overrides(page)).toEqual({});
  expect(await keys(page, 'save')).toEqual(['Ctrl+S']);
});

test('the panel texts name the keys as they are, and the new key does the work', async ({ page }) => {
  await openApp(page);
  const panel = page.locator('aside.properties');
  await furnish(page);
  await pick(page, ['c']);
  await expect(panel).toContainText('R and Shift+R turn it, [ and ] change its size, F mirrors it, Delete removes it.');
  await openTab(page);
  await rebind(page, 'rotate', 'q');
  await expect(panel).toContainText('Q and Shift+R turn it, [ and ] change its size');
  await done(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    app.select(['c']);
  });
  await page.keyboard.press('q');
  await page.keyboard.press('r');
  expect(await page.evaluate(() => (window as any).__app.doc.objects[0].rotation)).toBe(15);
});

const at = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [x, y]);
const offset = (page: Page) => page.evaluate(() => ({ ...(window as any).__app.renderer.viewport.offset }));

test('Move the map on another key, changed while the old one is held', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await page.keyboard.down('Space');
  await openTab(page);
  await rebind(page, 'pan', 'm');
  expect(await keys(page, 'pan')).toEqual(['M']);
  await page.keyboard.up('Space');
  await done(page);
  for (const [x, y] of [[3, 3], [8, 3]]) { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); }
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.doc.walls.length)).toBe(1);

  const drag = async () => {
    const before = await offset(page);
    await page.mouse.move(700, 450); await page.mouse.down();
    await page.mouse.move(740, 480); await page.mouse.up();
    const after = await offset(page);
    return [after.x - before.x, after.y - before.y];
  };
  await page.keyboard.press('v');
  await page.keyboard.down('m');
  expect(await drag()).toEqual([40, 30]);
  await page.keyboard.up('m');
  expect(await drag()).toEqual([0, 0]);
});

test('the key that opens Settings can be changed too', async ({ page }) => {
  await openApp(page);
  await openTab(page);
  await rebind(page, 'settings', 'F2');
  await settingsSaved(page);
  await openApp(page);
  await page.keyboard.press('Control+,');
  await expect(win(page)).toHaveCount(0);
  await page.keyboard.press('F2');
  await expect(win(page)).toHaveCount(1);
});

test('an action without keys says so, and shows none elsewhere', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__settings.set({ keys: { flip: ['k'], 'tool:brush': [], undo: [], new: [], rotate: [], 'rotate-back': [], bigger: [], smaller: [], delete: [] } }));
  await openTab(page);
  await expect(row(page, 'tool:brush')).toContainText('No key');
  await done(page);
  await expect(page.locator('[data-tool="brush"]')).toHaveAttribute('title', 'Paint');
  await expect(page.locator('[data-action="undo-button"]')).toHaveAttribute('title', 'Undo');
  await expect(page.locator('.maps-buttons [data-action="new"]')).toHaveAttribute('title', 'New map');
  await furnish(page);
  await pick(page, ['c']);
  await expect(page.locator('[data-pick-keys]')).toHaveText('K mirrors it.');
  await pick(page, []);
  // The hints about the brush leave them out as well.
  for (const id of ['brush', 'scatter']) {
    await page.locator(`[data-tool="${id}"]`).click();
    await expect(page.locator('aside.properties')).not.toContainText('the brush.');
  }
  await page.locator('[data-menu="edit"]').click();
  await expect(page.locator('div.menu [data-action="undo"] .hint')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await menuAction(page, 'settings');
  await expect(win(page)).toHaveCount(1);
});

/** A crate, a light and a road; nothing is picked. */
const furnish = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app;
  app.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  app.doc.lights.push({ id: 'l', pos: { x: 8, y: 5 }, radius: 4, color: '#ffcc88', intensity: 0.5 });
  app.doc.paths = [{ ...(window as any).__pathDefaults(), id: 'p', points: [{ x: 3, y: 9 }, { x: 9, y: 9 }] }];
  app.refresh();
});
const picked = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__app.selected()].sort());
const pick = (page: Page, ids: string[]) => page.evaluate((ids) => (window as any).__app.select(ids), ids);
const chosenText = (page: Page) => page.evaluate(() => getSelection()!.toString());

test('Ctrl+A picks everything and goes to Select, in the middle of a drawing too; Edit > Select all does the same', async ({ page }) => {
  await openApp(page);
  await furnish(page);
  await page.keyboard.press('w');
  for (const [x, y] of [[12, 3], [15, 3]]) { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); }
  await page.keyboard.press('Control+a');
  expect(await tool(page)).toBe('select');
  // The wall is finished, as when another tool is picked.
  const all = await page.evaluate(() => [...(window as any).__app.doc.walls.map((w: any) => w.id), 'c', 'l', 'p'].sort());
  expect(all).toHaveLength(4);
  expect(await picked(page)).toEqual(all);
  await page.keyboard.press('Escape');
  expect(await picked(page)).toEqual([]);
  // An object in the hand is put away.
  await page.locator('aside.library [data-asset="starter:chest"]').click();
  await page.keyboard.press('Control+a');
  expect(await page.evaluate(() => (window as any).__app.tools.select.placeAsset)).toBe(null);
  expect(await picked(page)).toEqual(all);
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await menuAction(page, 'select-all');
  expect([await tool(page), await picked(page)]).toEqual(['select', all]);
  await page.locator('[data-menu="edit"]').click();
  await expect(page.locator('div.menu [data-action="select-all"] .hint')).toHaveText('Ctrl+A');
});

test('Ctrl+A in the Name box picks its text, in a list, a window and on the start screen nothing, and on a slider the map\'s things', async ({ page }) => {
  await openApp(page);
  await furnish(page);
  const name = page.locator('aside.properties label.field', { hasText: 'Name' }).locator('input');
  await name.fill('Mill');
  await name.press('Control+a');
  expect(await name.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 4]);
  expect(await picked(page)).toEqual([]);
  await name.blur();

  await page.keyboard.press('o');
  await page.locator('[data-room-floor]').focus();
  await page.keyboard.press('Control+a');
  expect([await picked(page), await chosenText(page), await tool(page)]).toEqual([[], '', 'room']);

  await page.keyboard.press('Control+,');
  await win(page).getByRole('button', { name: 'Done' }).focus();
  await page.keyboard.press('Control+a');
  expect([await picked(page), await chosenText(page)]).toEqual([[], '']);
  await done(page);

  await page.locator('[data-room-shape="cave"]').click();
  await page.locator('[data-cave-width]').focus();
  await page.keyboard.press('Control+a');
  expect([await picked(page), await tool(page)]).toEqual([['c', 'l', 'p'], 'select']);

  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('section.start-screen').waitFor();
  await page.keyboard.press('Control+a');
  expect([await picked(page), await chosenText(page)]).toEqual([[], '']);
});

test('Delete, the turns and Esc act on what is picked while another tool is on, but not from a text box', async ({ page }) => {
  await openApp(page);
  await furnish(page);
  for (const key of ['b', 'w', 'o', 't', 'p', 'l']) {
    await page.keyboard.press(key);
    await pick(page, ['c', 'l']);
    await page.keyboard.press('r');
    expect(await page.evaluate(() => (window as any).__app.doc.objects[0].rotation), key).toBe(15);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Delete');
    expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [doc.objects.length, doc.lights.length]; }), key).toEqual([0, 0]);
    await page.keyboard.press('Control+z');
    expect(await picked(page), key).toEqual(['c', 'l']);
    await page.keyboard.press('Escape');
    expect(await picked(page), key).toEqual([]);
  }
  // The number boxes of what is picked: none of these is a number's, and the crate stays as it is.
  await pick(page, ['c']);
  const angle = page.locator('[data-object-angle]');
  await angle.fill('12');
  for (const key of ['Backspace', '[', ']', 'r', 'Control+0', 'Delete']) await angle.press(key);
  await expect(angle).toHaveValue('1');
  // Esc is for the box alone, and drops what is half typed.
  await angle.press('Escape');
  await expect(angle).toHaveValue('0');
  expect([await picked(page), await page.evaluate(() => (window as any).__app.history.canUndo())]).toEqual([['c'], false]);
  await angle.fill('0');
  await pick(page, []);
  const name = page.locator('aside.properties label.field', { hasText: 'Name' }).locator('input');
  await name.fill('Mill');
  for (const key of ['Backspace', '[', ']', 'r', 'Control+0', 'Delete']) await name.press(key);
  await expect(name).toHaveValue('Mil[]r');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('[ and ] change the brush, and the panel follows, also from its own slider', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('b');
  await page.keyboard.press(']');
  await expect(page.locator('[data-square-size="2"]')).toHaveClass(/active/);
  await expect(page.locator('aside.properties')).toContainText('[ and ] change the brush.');
  await page.locator('[data-paint-mode="soft"]').click();
  const size = page.locator('aside.properties label.field', { hasText: 'Size' });
  await expect(size.locator('output')).toHaveText('1.5 squares');
  await size.locator('input').focus();
  await page.keyboard.press(']');
  await expect(size.locator('output')).toHaveText('1.75 squares');
  await page.keyboard.press('t');
  await page.keyboard.press(']');
  await expect(page.locator('[data-scatter-brush]')).toHaveValue('2.5');
});

test('Space and Enter press a button reached with Tab; after a click on it they are the map\'s', async ({ page }) => {
  await openApp(page);
  const rail = (id: string) => page.locator(`[data-tool="${id}"]`), cursor = () => page.evaluate(() => (window as any).__app.renderer.canvas.style.cursor);
  await rail('select').click();
  await page.keyboard.press('Tab');
  await expect(rail('brush')).toBeFocused();
  await page.keyboard.press('Space');
  expect(await tool(page)).toBe('brush');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  expect(await tool(page)).toBe('wall');

  // The same button, now clicked. Other keys in between change nothing: the browser then takes it for one reached by keys.
  await rail('wall').click();
  await page.keyboard.press('g');
  for (const [x, y] of [[3, 3], [8, 3]]) { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); }
  await rail('wall').click();
  await page.keyboard.press('g');
  await page.keyboard.down('Space');
  expect(await cursor()).toBe('grab');
  const before = await offset(page);
  await page.mouse.move(700, 450); await page.mouse.down();
  await page.mouse.move(740, 480); await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await offset(page);
  expect([after.x - before.x, after.y - before.y]).toEqual([40, 30]);
  await rail('wall').click();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.doc.walls.length)).toBe(1);
  // A menu opened with the mouse and closed with Esc gives its button the focus back, but Space is the map's still.
  await page.locator('[data-menu="edit"]').click();
  await page.keyboard.press('Escape');
  await page.keyboard.down('Space');
  await expect(page.locator('div.menu')).toHaveCount(0);
  expect(await cursor()).toBe('grab');
  await page.keyboard.up('Space');
  await expect(page.locator('div.menu')).toHaveCount(0);
});

test('Esc closes the list of maps and leaves what is picked alone', async ({ page }) => {
  await openApp(page);
  await furnish(page);
  await pick(page, ['c']);
  for (const key of ['v', 'w']) {
    await page.keyboard.press(key);
    await page.locator('[data-action="maps"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('section.map-switcher')).toBeHidden();
    expect(await picked(page)).toEqual(['c']);
  }
  await page.keyboard.press('Escape');
  expect(await picked(page)).toEqual([]);
});

test('Redo goes on with the wall being drawn and picks nothing, so Backspace only takes back points', async ({ page }) => {
  await openApp(page);
  await page.locator('aside.library [data-asset="starter:chest"]').click();
  const click = async (x: number, y: number) => { const p = await at(page, x, y); await page.mouse.click(p.x, p.y); };
  await click(5, 8);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('w');
  await click(3, 3);
  await click(8, 3);
  await page.keyboard.press('Control+y');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
  expect(await picked(page)).toEqual([]);
  await page.keyboard.press('Backspace');
  await click(8, 6);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => w.points))).toEqual([[{ x: 3, y: 3 }, { x: 8, y: 6 }]]);
  await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(1);
});

test('the Select hint tells of the double-click and of Alt', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('aside.properties')).toContainText('Double-click picks a whole room, Alt-click what lies beneath.');
});

test('a key the GM gave away before the Text tool came stays where it is', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { const s = (window as any).__settings; s.set({ keys: { grid: ['n'] } }); });
  await page.keyboard.press('n');
  expect(await tool(page)).toBe('select');
  expect(await page.evaluate(() => (window as any).__app.renderer.gridVisible)).toBe(false);
  await openTab(page);
  expect([await keys(page, 'grid'), await keys(page, 'tool:text')]).toEqual([['N'], []]);
  await expect(row(page, 'tool:text')).toContainText('No key');
});
