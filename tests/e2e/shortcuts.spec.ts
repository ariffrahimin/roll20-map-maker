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
  for (const id of ['copy', 'cut', 'paste']) await expect(row(page, id).getByRole('button')).toHaveCount(0);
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
    ['Control+a', 'Your computer needs Ctrl+A itself.'],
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
  await expect(panel).toContainText('R / Shift+R turn, [ ] scale, F mirror, Delete removes.');
  await openTab(page);
  await rebind(page, 'rotate', 'q');
  await expect(panel).toContainText('Q / Shift+R turn, [ ] scale');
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
  await expect(page.locator('aside.properties')).toContainText('larger or smaller. K mirror.');
  await page.locator('[data-menu="edit"]').click();
  await expect(page.locator('div.menu [data-action="undo"] .hint')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await menuAction(page, 'settings');
  await expect(win(page)).toHaveCount(1);
});
