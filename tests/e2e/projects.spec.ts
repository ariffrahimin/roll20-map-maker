import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openApp, menuAction } from './helpers';

async function waitReady(page: Page) {
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell, null, { timeout: 30_000 });
}

const session = (page: Page) => page.evaluate(() => {
  const s = (window as any).__shell.actions.session;
  return s && { name: s.name, maps: s.maps.map((m: any) => m.name), path: s.path, dirty: s.dirty };
});

test('the app opens on the start screen with New project and Open project', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const start = page.locator('section.start-screen');
  await expect(start).toBeVisible();
  await expect(start.locator('h1')).toHaveText('Map Maker');
  await expect(start.locator('[data-action="new-project"]')).toHaveText('New project');
  await expect(start.locator('[data-action="open-project"]')).toHaveText('Open project…');
  await expect(page).toHaveTitle('Map Maker');
  // Editor shortcuts do nothing here.
  await page.keyboard.press('w');
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('select');
});

test('New project asks for a name and a first map, then shows the editor with the title Map Maker — <project> — <map>', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await page.click('[data-action="new-project"]');
  await expect(page.locator('dialog h2')).toHaveText('New project');
  await expect(page.locator('dialog input[name="name"]')).toHaveValue('Untitled project');
  await page.fill('dialog input[name="name"]', 'Curse of the Crossing');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog h2')).toHaveText('New map');
  await page.fill('dialog input[name="name"]', 'Tavern');
  await page.fill('dialog input[name="width"]', '12');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('section.start-screen')).toBeHidden();
  await expect(page).toHaveTitle('Map Maker — Curse of the Crossing — Tavern •');
  expect(await session(page)).toMatchObject({ name: 'Curse of the Crossing', maps: ['Tavern'] });
  expect(await page.evaluate(() => (window as any).__app.doc.width)).toBe(12);
});

test('Save downloads <project>.mapproject and Open brings back both maps', async ({ page }, info) => {
  await openApp(page);
  await page.evaluate(() => {
    const s = (window as any).__shell.actions.session;
    s.renameProject('Two maps');
    s.addMap((window as any).__mapDoc.createMap({ name: 'Second', width: 6, height: 5 }));
  });
  await expect(page).toHaveTitle('Map Maker — Two maps — Second •');
  const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save')]);
  expect(download.suggestedFilename()).toBe('Two maps.mapproject');
  const path = info.outputPath('two.mapproject');
  await download.saveAs(path);
  await page.evaluate(() => (window as any).__shell.actions.idle());
  await expect(page).toHaveTitle('Map Maker — Two maps — Second');

  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  expect(await session(page)).toMatchObject({ name: 'Untitled project', maps: ['Untitled map'] });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'two.mapproject', mimeType: 'application/zip', buffer: readFileSync(path) });
  await page.waitForFunction(() => (window as any).__shell.actions.session.name === 'Two maps');
  expect(await session(page)).toEqual({ name: 'Two maps', maps: ['Untitled map', 'Second'], path: null, dirty: false });
  await expect(page).toHaveTitle('Map Maker — Two maps — Untitled map');
});

test('opening a .battlemap makes a one-map project', async ({ page }) => {
  await openApp(page);
  const bytes = await page.evaluate(() => {
    const doc = (window as any).__mapDoc.createMap({ name: 'Goblin Cave', width: 7, height: 6 });
    return Array.from((window as any).__project.saveProject(doc, new Map()) as Uint8Array);
  });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menuAction(page, 'open')]);
  await chooser.setFiles({ name: 'cave.battlemap', mimeType: 'application/zip', buffer: Buffer.from(bytes) });
  await page.waitForFunction(() => (window as any).__shell.actions.session.name === 'Goblin Cave');
  expect(await session(page)).toEqual({ name: 'Goblin Cave', maps: ['Goblin Cave'], path: null, dirty: true });
  expect(await page.evaluate(() => (window as any).__app.doc.width)).toBe(7);
  await expect(page).toHaveTitle('Map Maker — Goblin Cave — Goblin Cave •');
});

test('Close project with unsaved changes offers Cancel, Don’t save and Save: Esc stays, Enter saves and closes', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => (window as any).__app.history.apply({ label: 'x', do: () => {}, undo: () => {} }));
  const dialog = page.locator('dialog');
  await menuAction(page, 'projects');
  await expect(dialog.locator('h2')).toHaveText('Unsaved changes');
  await expect(dialog).toContainText('Save the changes to “Untitled project” first?');
  await expect(dialog.locator('.buttons button')).toHaveText(['Cancel', 'Don\'t save', 'Save']);
  await expect(dialog.locator('button.primary')).toHaveText('Save');
  await expect(dialog.locator('button.primary')).toBeFocused();
  for (const stay of [() => page.keyboard.press('Escape'), () => page.click('dialog button[data-value="cancel"]')]) {
    await stay();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('section.start-screen')).toBeHidden();
    expect(await session(page)).toMatchObject({ dirty: true });
    await menuAction(page, 'projects');
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(download.suggestedFilename()).toBe('Untitled project.mapproject');
  await expect(page.locator('section.start-screen')).toBeVisible();
  await expect(page).toHaveTitle('Map Maker');
  expect(await session(page)).toBe(null);
});

test('Don’t save closes the project without writing, and nothing is offered for restore', async ({ page }) => {
  await openApp(page);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.evaluate(async () => {
    (window as any).__app.history.apply({ label: 'x', do: () => {}, undo: () => {} });
    await (window as any).__shell.actions.autosaver.tick();
  });
  await menuAction(page, 'projects');
  await page.click('dialog button[data-value="discard"]');
  await expect(page.locator('section.start-screen')).toBeVisible();
  expect(await session(page)).toBe(null);
  await page.reload();
  await waitReady(page);
  await expect(page.locator('section.start-screen .restore button')).toHaveCount(0);
  expect(downloads).toBe(0);
});

test('with a restore on offer, New project asks before discarding it; Cancel keeps the offer', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const a = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ name: 'Crypt', width: 5, height: 5 });
    const bytes = (window as any).__project.saveProjectArchive({ name: 'Saved prep', maps: [{ id: 'abcd1234', name: 'Crypt', doc }] }, new Map());
    await a.platform.appDataWrite('autosave.mapproject', bytes);
  });
  await page.reload();
  await waitReady(page);
  const banner = page.locator('section.start-screen .restore');
  await expect(banner).toContainText('The app closed with unsaved changes in “Saved prep”.');

  await page.click('[data-action="new-project"]');
  await expect(page.locator('dialog h2')).toHaveText('Unsaved changes');
  await expect(page.locator('dialog')).toContainText('Discard the unsaved changes in “Saved prep” from last time?');
  await expect(page.locator('dialog button[data-value="ok"]')).toHaveText('Discard');
  await page.click('dialog button[data-value="cancel"]');
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('section.start-screen')).toBeVisible();
  await expect(banner).toContainText('The app closed with unsaved changes in “Saved prep”.');
  expect(await session(page)).toBe(null);

  await page.click('[data-action="new-project"]');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog h2')).toHaveText('New project');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('dialog h2')).toHaveText('New map');
  await page.click('dialog button[data-value="ok"]');
  await expect(page.locator('section.start-screen')).toBeHidden();
  await page.evaluate(() => (window as any).__shell.actions.idle());
  expect(await page.evaluate(async () => (await (window as any).__app.platform.appDataRead('autosave.mapproject'))?.length ?? 0)).toBe(0);
});

test('a restored autosave appears on the start screen and Restore opens it unsaved', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const a = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ name: 'Crypt', width: 5, height: 5 });
    const bytes = (window as any).__project.saveProjectArchive({ name: 'Saved prep', maps: [{ id: 'abcd1234', name: 'Crypt', doc }] }, new Map());
    await a.platform.appDataWrite('autosave.mapproject', bytes);
  });
  await page.reload();
  await waitReady(page);
  const banner = page.locator('section.start-screen .restore');
  await expect(banner).toContainText('The app closed with unsaved changes in “Saved prep”.');
  await banner.locator('[data-action="restore"]').click();
  await expect(page.locator('section.start-screen')).toBeHidden();
  await expect(page).toHaveTitle('Map Maker — Saved prep — Crypt •');
  expect(await session(page)).toMatchObject({ name: 'Saved prep', maps: ['Crypt'], dirty: true });
});

test('Enter held down does not answer the question about unsaved changes', async ({ page }) => {
  await openApp(page);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.evaluate(() => (window as any).__app.history.apply({ label: 'x', do: () => {}, undo: () => {} }));
  await page.locator('header.top-bar [data-menu="file"]').click();
  await page.locator('div.menu [data-action="projects"]').focus();
  await page.keyboard.down('Enter');
  const save = page.locator('dialog button[data-value="save"]');
  await expect(save).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter'); // the key repeating
  await expect(save).toBeVisible();
  await page.keyboard.up('Enter');
  // The same with Space, which presses a button when it comes up.
  await save.evaluate((b) => b.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true })));
  expect(await save.evaluate((b) => !b.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true })))).toBe(true);
  expect(downloads).toBe(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('section.start-screen')).toBeVisible();
  await expect.poll(() => downloads).toBe(1);
});
