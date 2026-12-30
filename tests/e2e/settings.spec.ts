import { expect, test, type Page } from '@playwright/test';
import { menuAction, openApp, settingsSaved } from './helpers';

const change = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => (window as any).__settings.set(p), patch);

test('a grid hidden at start stays a button away', async ({ page }) => {
  await openApp(page);
  await change(page, { gridAtStart: false });
  // It is about the next start; the grid shown now stays.
  await expect(page.locator('[data-action="grid-toggle"]')).toHaveAttribute('aria-pressed', 'true');
  await openApp(page);
  const visible = () => page.evaluate(() => (window as any).__app.renderer.gridVisible);
  expect(await visible()).toBe(false);
  await expect(page.locator('[data-action="grid-toggle"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-action="grid-toggle"]').click();
  expect(await visible()).toBe(true);
});

test('the wheel zooms the other way when reversed, and further when fast', async ({ page }) => {
  await openApp(page);
  await page.mouse.move(700, 450);
  const step = () => page.evaluate(() => {
    const v = (window as any).__app.renderer.viewport, canvas = document.querySelector('main.stage canvas')!;
    const before = v.zoom;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: 700, clientY: 450, bubbles: true, cancelable: true }));
    return v.zoom / before;
  });
  expect(await step()).toBeCloseTo(Math.exp(-0.15), 5);
  await change(page, { wheelReversed: true });
  expect(await step()).toBeCloseTo(Math.exp(0.15), 5);
  await change(page, { wheelReversed: false, wheelSpeed: 'fast' });
  expect(await step()).toBeCloseTo(Math.exp(-0.3), 5);
});

test('the Walls panel says what Alt does, with and without snapping', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="wall"]').click();
  const panel = page.locator('aside.properties');
  await expect(panel).toContainText('Hold Alt to place freely.');
  await change(page, { snap: false });
  await expect(panel).toContainText('Hold Alt to snap to the grid.');
});

test('the export window starts from the settings, and keeps a choice made in it', async ({ page }) => {
  await openApp(page);
  await change(page, { exportKind: 'image', exportPpg: 140, exportFormat: 'webp' });
  const bar = page.locator('.status-ppg');
  await expect(bar).toHaveText('140 px a square');
  const dlg = page.locator('dialog.modal');
  const chosen = async () => {
    await menuAction(page, 'export');
    const now = [await dlg.locator('input[name=kind]:checked').inputValue(), await dlg.locator('select[name=ppg]').inputValue(), await dlg.locator('select[name=format]').inputValue()];
    return now;
  };
  expect(await chosen()).toEqual(['image', '140', 'webp']);
  await dlg.locator('select[name=ppg]').selectOption('70');
  const saved = page.waitForEvent('download');
  await dlg.locator('[data-value="ok"]').click();
  await saved;
  // The message that the map was exported.
  await dlg.getByRole('button', { name: 'OK' }).click();
  expect(await chosen()).toEqual(['image', '70', 'webp']);
  await dlg.locator('[data-value="cancel"]').click();
  await change(page, { exportFormat: 'png' });
  expect(await chosen()).toEqual(['image', '140', 'png']);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`large text fits the smallest window (${scheme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);
    const cut = () => page.evaluate(() => {
      const bad: string[] = [];
      for (const b of document.querySelectorAll<HTMLElement>('header.top-bar button, nav.tool-rail button, footer.status-bar button, aside button')) {
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        // A long name in the library ends in "…" by design.
        const clipped = b.scrollWidth > b.clientWidth && getComputedStyle(b).textOverflow !== 'ellipsis';
        if (clipped || r.left < 0 || r.right > innerWidth || (b.closest('nav.tool-rail') && r.bottom > document.querySelector('footer.status-bar')!.getBoundingClientRect().top)) bad.push(`${b.className} ${b.textContent}`);
      }
      const bar = document.querySelector('header.top-bar')!, foot = document.querySelector('footer.status-bar')!;
      if (bar.scrollWidth > bar.clientWidth) bad.push('top bar');
      if (foot.scrollWidth > foot.clientWidth) bad.push('status bar');
      if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) bad.push('page');
      return bad;
    });
    const picture = () => page.evaluate(async () => {
      const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', r.data))].join();
    });
    const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('nav.tool-rail button span')!).fontSize));
    const before = await picture(), small = await size();
    const normal: string[][] = [], large: string[][] = [];
    const tools = ['select', 'brush', 'wall', 'room', 'scatter', 'path', 'light', 'text'];
    for (const t of tools) { await page.locator(`[data-tool="${t}"]`).click(); normal.push(await cut()); }
    await change(page, { textSize: 'large' });
    expect(await size()).toBeCloseTo(small * 1.15, 1);
    for (const t of tools) { await page.locator(`[data-tool="${t}"]`).click(); large.push(await cut()); }
    expect(normal).toEqual(tools.map(() => []));
    expect(large).toEqual(tools.map(() => []));
    expect(await picture()).toBe(before);
    await page.screenshot({ path: test.info().outputPath('large.png') });
  });
}

const win = (page: Page) => page.locator('dialog.settings');
const tab = (page: Page) => win(page).locator('[role="tab"][aria-selected="true"]').getAttribute('data-tab');
const stored = (page: Page) => page.evaluate(() => (window as any).__settings.get());

test('the window opens from the keys, the File menu and the start screen, each on its tab', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Control+,');
  expect(await tab(page)).toBe('general');
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await page.keyboard.press('?');
  expect(await tab(page)).toBe('shortcuts');
  await win(page).getByRole('button', { name: 'Done' }).click();
  await expect(win(page)).toHaveCount(0);
  await menuAction(page, 'settings');
  expect(await tab(page)).toBe('general');
  await page.keyboard.press('Escape');
  await menuAction(page, 'shortcuts');
  expect(await tab(page)).toBe('shortcuts');
  await page.keyboard.press('Escape');
  // A name being typed takes the question mark.
  const name = page.locator('aside.properties input[type=text]').first();
  await name.fill('Where');
  await name.press('?');
  await expect(name).toHaveValue('Where?');
  await expect(win(page)).toHaveCount(0);

  await page.reload();
  await page.locator('section.start-screen [data-action="settings"]').click();
  expect(await tab(page)).toBe('general');
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  expect(await tab(page)).toBe('shortcuts');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  expect(await tab(page)).toBe('general');
});

test('arrows move between the tabs, and keys pressed in the window do not reach the map', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Control+,');
  const seen = [];
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) {
    await page.keyboard.press(k);
    seen.push(await tab(page));
  }
  expect(seen).toEqual(['editing', 'export', 'shortcuts', 'general', 'shortcuts']);
  await expect(win(page).locator('[data-tab="shortcuts"]')).toBeFocused();
  const sizes = [];
  for (const t of ['general', 'editing', 'export', 'shortcuts']) {
    await win(page).locator(`[data-tab="${t}"]`).click();
    const b = (await win(page).boundingBox())!;
    sizes.push([b.width, b.height]);
  }
  expect(new Set(sizes.map(String)).size).toBe(1);
  // Also after a click on the window's plain background, and on the dimmed map around it.
  const at = (await win(page).boundingBox())!;
  for (const [x, y] of [[at.x + 6, at.y + 6], [10, 890]]) {
    await page.mouse.click(x, y);
    await page.keyboard.press('b');
    await page.keyboard.press('g');
  }
  // Some browsers give the keyboard to the page behind after such a click.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('b');
  expect(await page.evaluate(() => [(window as any).__app.activeTool === (window as any).__app.tools.select, (window as any).__app.renderer.gridVisible])).toEqual([true, true]);
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await page.keyboard.press('g');
  expect(await page.evaluate(() => (window as any).__app.renderer.gridVisible)).toBe(false);
});

test('every setting changes at once and is there again after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await page.keyboard.press('Control+,');
  const want = {
    general: { theme: 'dark', textSize: 'large', sharpMap: false, recoveryMinutes: 5, checkUpdates: false },
    editing: { gridAtStart: false, snap: false, wheelSpeed: 'slow', wheelReversed: true },
    export: { exportKind: 'image', exportPpg: 175, exportFormat: 'webp' },
  };
  const each = async (visit: (key: string, value: unknown) => Promise<void>) => {
    for (const [t, settings] of Object.entries(want)) {
      await win(page).locator(`[data-tab="${t}"]`).click();
      for (const [k, v] of Object.entries(settings)) await visit(k, v);
    }
  };
  await each(async (k, v) => {
    const row = win(page).locator(`[data-setting="${k}"]`);
    if (typeof v === 'boolean') await row.setChecked(v);
    else await row.locator(`[data-value="${v}"]`).click();
    expect((await stored(page))[k]).toBe(v);
  });
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await expect(win(page).locator('.settings-note')).toHaveText('');
  await settingsSaved(page);
  await page.reload();
  await page.locator('section.start-screen [data-action="settings"]').click();
  await each(async (k, v) => {
    const row = win(page).locator(`[data-setting="${k}"]`);
    if (typeof v === 'boolean') await expect(row).toBeChecked({ checked: v });
    else await expect(row.locator('[aria-pressed="true"]')).toHaveAttribute('data-value', String(v));
  });
});

test('the theme is one choice, here and in the View menu', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'theme-dark');
  await page.keyboard.press('Control+,');
  await expect(win(page).locator('[data-setting="theme"] [data-value="dark"]')).toHaveAttribute('aria-pressed', 'true');
  await win(page).locator('[data-setting="theme"] [data-value="light"]').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-menu="view"]').click();
  await expect(page.locator('div.menu [data-action="theme-light"]')).toHaveAttribute('aria-checked', 'true');
});

test('the window says when the settings could not be saved', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const p = (window as any).__app.platform;
    (window as any).__write = p.appDataWrite;
    p.appDataWrite = () => Promise.reject(new Error('disk full'));
  });
  await page.keyboard.press('Control+,');
  await win(page).locator('[data-setting="textSize"] [data-value="large"]').click();
  await expect(win(page).locator('.settings-note')).toHaveText("Couldn't save your settings. They hold until the app closes.");
  expect((await stored(page)).textSize).toBe('large');
  await page.evaluate(() => { (window as any).__app.platform.appDataWrite = (window as any).__write; });
  await win(page).locator('[data-setting="textSize"] [data-value="normal"]').click();
  await expect(win(page).locator('.settings-note')).toHaveText('');
});

/** Where a grid point is on the screen. */
const screen = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [x, y]);
const click = async (page: Page, x: number, y: number) => { const p = await screen(page, x, y); await page.mouse.click(p.x, p.y); };
const walls = (page: Page): Promise<unknown[]> => page.evaluate(() => (window as any).__app.doc.walls.map((w: any) => w.points));

test('a wall half drawn is still half drawn after the window closes', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await click(page, 3, 3);
  await click(page, 8, 3);
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  expect(await walls(page)).toEqual([]);
  await click(page, 8, 7);
  await page.keyboard.press('Enter');
  expect(await walls(page)).toEqual([[{ x: 3, y: 3 }, { x: 8, y: 3 }, { x: 8, y: 7 }]]);
});

test("a copied room's outline still waits after the window closes", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.room;
    const e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: 0, y: 0 }, button: 0 });
    t.onPointerDown(e(4.5, 4.5)); t.onPointerMove(e(8.5, 7.5)); t.onPointerUp(e(8.5, 7.5));
    app.setTool('select');
  });
  const from = await screen(page, 3.5, 3.5), to = await screen(page, 9.5, 8.5);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(page.locator('[data-set-down]')).toHaveCount(1);
  await page.keyboard.press('?');
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await expect(page.locator('[data-set-down]')).toHaveCount(1);
});

test('Space let go inside the window does not leave the map moving', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await page.keyboard.down('Space');
  await page.keyboard.press('Control+,');
  await expect(win(page)).toHaveCount(1);
  await page.keyboard.up('Space');
  await page.keyboard.press('Escape');
  await click(page, 3, 3);
  await click(page, 8, 3);
  await page.keyboard.press('Enter');
  expect(await walls(page)).toHaveLength(1);
});

test('opening the window in the middle of a drag does not leave the crate, or the map, stuck to the mouse', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 5.5, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
  });
  const state = () => page.evaluate(() => {
    const app = (window as any).__app;
    return JSON.stringify([app.doc.objects[0].pos, app.renderer.viewport.offset]);
  });
  for (const button of ['left', 'middle'] as const) {
    const from = await screen(page, 5.5, 5.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button });
    await page.mouse.move(from.x + 60, from.y + 40, { steps: 3 });
    await page.keyboard.press('Control+,');
    await expect(win(page)).toHaveCount(1);
    await page.mouse.up({ button });
    await page.keyboard.press('Escape');
    await expect(win(page)).toHaveCount(0);
    const after = await state();
    await page.mouse.move(from.x + 200, from.y + 150, { steps: 3 });
    expect(await state(), button).toBe(after);
  }
});

/**
 * Closes the window and presses a key at once. On a slow computer the browser gets round to the
 * window's `close` event, and to moving the keyboard off the hidden button, only after that key.
 */
const closeThenPress = (page: Page, how: 'Done' | 'Esc', key: string) => page.evaluate(([how, key]) => {
  const dlg = document.querySelector<HTMLDialogElement>('dialog.settings')!;
  const button = dlg.querySelector<HTMLButtonElement>('.settings-foot button')!;
  if (how === 'Done') button.click();
  // What the browser does for Esc.
  else if (dlg.dispatchEvent(new Event('cancel', { cancelable: true }))) dlg.close();
  const target = button.isConnected ? button : document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}, [how, key]);

for (const how of ['Done', 'Esc'] as const) {
  test(`a key pressed right after ${how} reaches the map`, async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Control+,');
    await closeThenPress(page, how, 'b');
    expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('brush');
    await expect(win(page)).toHaveCount(0);
  });

  test(`the window opens again right after ${how}`, async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Control+,');
    await closeThenPress(page, how, '?');
    await expect(win(page)).toHaveCount(1);
    expect(await tab(page)).toBe('shortcuts');
    // The first window's own `close` event comes later and must leave the new one alone.
    await page.waitForTimeout(200);
    await expect(win(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win(page)).toHaveCount(0);
    await page.keyboard.press('?');
    await expect(win(page)).toBeVisible();
  });
}
