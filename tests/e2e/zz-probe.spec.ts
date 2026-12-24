import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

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


/** Notes every key, click and close, and whether each key got as far as the window. */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as any; w.__log = []; const t0 = performance.now(); const at = () => Math.round(performance.now() - t0);
  const n = (x: any) => `${x?.tagName ?? 'doc'}${x?.closest?.('dialog') ? '(in window)' : ''} "${(x?.textContent ?? '').trim().slice(0, 6)}"`;
  const d = () => { const x = document.querySelector('dialog.settings') as any; return x ? (x.open ? 'open' : 'CLOSED-THERE') : 'none'; };
  for (const ty of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click', 'cancel', 'close']) window.addEventListener(ty, (e: any) => w.__log.push(`${at()} ${ty} ${e.key ?? ''} -> ${n(e.target)} dlg=${d()} tool=${w.__app.activeTool.id}`), true);
  window.addEventListener('keydown', (e: any) => w.__log.push(`${at()}   got to window ${e.key} prevented=${e.defaultPrevented} tool=${w.__app.activeTool.id}`));
  w.__app.on('tool', () => w.__log.push(`${at()}   tool is now ${w.__app.activeTool.id}`));
});
const tail = (page: Page, k: number): Promise<string> => page.evaluate((k) => (window as any).__log.slice(-k).join('\n'), k);
test('a key in use is swapped only when asked', async ({ page }) => {
  await openApp(page);
  await watch(page);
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
  const got = await tool(page);
  if (got !== 'brush') { console.log(`LOST, tool=${got}\n` + (await tail(page, 24))); await page.waitForTimeout(1500); console.log(`later, tool=${await tool(page)}\n` + (await tail(page, 5))); }
  expect(got).toBe('brush');
  await page.keyboard.press('b');
  expect(await tool(page)).toBe('select');
});
test('a key in use is swapped only when asked, unwatched', async ({ page }) => {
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

test('Esc then ?', async ({ page }) => {
  await openApp(page);
  await watch(page);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Control+,'); await win(page).waitFor(); await page.keyboard.press('Escape'); await page.keyboard.press('?');
    await page.waitForTimeout(1200);
    if (!(await win(page).count())) { console.log('NOT OPENED\n' + (await tail(page, 14))); await page.keyboard.press('?'); }
    await done(page); await win(page).waitFor({ state: 'detached' });
  }
});
