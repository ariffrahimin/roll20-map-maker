import { expect, test, type Page } from '@playwright/test';
import { openApp, resetView } from './helpers';

const panel = (page: Page) => page.locator('section.layers-panel');
const row = (page: Page, id: string) => page.locator(`li.layer-row[data-layer="${id}"]`);
const rowIds = (page: Page) => page.locator('li.layer-row').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.layer));
const docLayers = (page: Page) => page.evaluate(() => (window as any).__app.doc.layers.map((l: any) => l.id));

async function rowMenu(page: Page, id: string, action: string): Promise<void> {
  await row(page, id).locator('[data-action="layer-menu"]').click();
  await page.locator(`div.menu [data-action="${action}"]`).click();
}

async function addLayer(page: Page, kind: 'paint' | 'object'): Promise<void> {
  await panel(page).locator('[data-action="add-layer"]').click();
  await page.locator(`div.menu [data-action="add-${kind}-layer"]`).click();
}

/** Objects on the bottom object layer at (1.5 + i, 1.5). */
async function addCrates(page: Page, n: number, layer = 'objects'): Promise<void> {
  await page.evaluate(([n, layer]) => {
    const app = (window as any).__app;
    for (let i = 0; i < (n as number); i++) {
      app.doc.objects.push({ id: `c${i}`, asset: 'starter:crate', pos: { x: 1.5 + i, y: 1.5 }, rotation: 0, scale: 1, flipX: false, z: i, layer });
    }
    app.history.apply({ label: 'test', do: () => {}, undo: () => {} });
    app.refresh();
  }, [n, layer]);
}

async function dragOnto(page: Page, from: string, to: string): Promise<void> {
  await page.locator(from).dragTo(page.locator(to));
}

test('lists the starting layers top first', async ({ page }) => {
  await openApp(page);
  await expect(panel(page).locator('h2')).toHaveText('Layers');
  expect(await rowIds(page)).toEqual(['roofs', 'walls', 'lights', 'objects', 'base']);
  await expect(row(page, 'walls').locator('.layer-name')).toHaveText('Walls');
  await expect(row(page, 'base').locator('.layer-name')).toHaveText('Base ground');
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Empty');
  await expect(row(page, 'lights').locator('.layer-summary')).toHaveText('Empty');
  await expect(row(page, 'objects')).toHaveClass(/selected/);
  await expect(row(page, 'objects')).toHaveAttribute('aria-selected', 'true');
});

test('the Roofs row sits on top and has no Delete', async ({ page }) => {
  await openApp(page);
  expect(await rowIds(page)).toEqual(['roofs', 'walls', 'lights', 'objects', 'base']);
  await expect(row(page, 'roofs').locator('.layer-name')).toHaveText('Roofs');
  await expect(row(page, 'roofs').locator('.layer-summary')).toHaveText('Empty');
  await row(page, 'roofs').locator('[data-action="layer-menu"]').click();
  await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
});

test('adds a paint layer above the selected one and selects it', async ({ page }) => {
  await openApp(page);
  await row(page, 'base').click();
  await addLayer(page, 'paint');
  const ids = await docLayers(page);
  expect(ids).toHaveLength(6);
  const added = ids[1];
  await expect(row(page, added).locator('.layer-name')).toHaveText('Paint layer 2');
  await expect(row(page, added)).toHaveClass(/selected/);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
});

test('refuses a ninth paint layer', async ({ page }) => {
  await openApp(page);
  await row(page, 'base').click();
  for (let i = 0; i < 7; i++) await addLayer(page, 'paint');
  await panel(page).locator('[data-action="add-layer"]').click();
  const item = page.locator('div.menu [data-action="add-paint-layer"]');
  await expect(item).toBeDisabled();
  await expect(item).toHaveAttribute('title', 'A map can have at most 8 paint layers.');
});

test('rename by double-click; Escape cancels', async ({ page }) => {
  await openApp(page);
  await row(page, 'objects').locator('.layer-name').dblclick();
  const input = row(page, 'objects').locator('input.layer-name-input');
  await input.fill('Furniture');
  await input.press('Escape');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
  await row(page, 'objects').locator('.layer-name').dblclick();
  await row(page, 'objects').locator('input.layer-name-input').fill('Furniture');
  await row(page, 'objects').locator('input.layer-name-input').press('Enter');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Furniture');
  await page.evaluate(() => (window as any).__app.undo());
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
});

test('blank rename keeps the old name', async ({ page }) => {
  await openApp(page);
  await rowMenu(page, 'objects', 'rename-layer');
  const input = row(page, 'objects').locator('input.layer-name-input');
  await input.fill('   ');
  await input.press('Enter');
  await expect(row(page, 'objects').locator('.layer-name')).toHaveText('Objects');
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
});

test('long names are cut with an ellipsis', async ({ page }) => {
  await openApp(page);
  const before = (await row(page, 'objects').boundingBox())!.height;
  const long = 'The long dark hallway of the abandoned dwarven treasury';
  await row(page, 'objects').locator('.layer-name').dblclick();
  await row(page, 'objects').locator('input.layer-name-input').fill(long);
  await row(page, 'objects').locator('input.layer-name-input').press('Enter');
  const name = row(page, 'objects').locator('.layer-name');
  await expect(name).toHaveAttribute('title', long);
  expect(await name.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect((await row(page, 'objects').boundingBox())!.height).toBe(before);
});

test('eye hides the layer; summary says left out of export', async ({ page }) => {
  await openApp(page);
  const eye = row(page, 'objects').locator('[data-action="toggle-hidden"]');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Hidden · left out of export');
  expect(await page.evaluate(() => (window as any).__app.doc.layers[1].hidden)).toBe(true);
  await eye.click();
  await expect(row(page, 'objects').locator('.layer-summary')).toHaveText('Empty');
});

test('lock blocks painting with a notice', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await row(page, 'base').locator('[data-action="toggle-locked"]').click();
  await expect(row(page, 'base').locator('[data-action="toggle-locked"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => (window as any).__app.setTool('brush'));
  const p = await page.evaluate(() => {
    const app = (window as any).__app;
    const s = app.renderer.viewport.gridToScreen({ x: 3.5, y: 3.5 });
    const r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => (window as any).__app.notice)).toBe('Base ground is locked');
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(true); // only the lock
});

test('Move up / Move down by menu and by dragging give the same order', async ({ page }) => {
  await openApp(page);
  await rowMenu(page, 'objects', 'move-layer-up');
  expect(await docLayers(page)).toEqual(['base', 'lights', 'objects', 'walls', 'roofs']);
  await rowMenu(page, 'objects', 'move-layer-down');
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  await dragOnto(page, 'li.layer-row[data-layer="objects"]', 'li.layer-row[data-layer="lights"]');
  expect(await docLayers(page)).toEqual(['base', 'lights', 'objects', 'walls', 'roofs']);
  await dragOnto(page, 'li.layer-row[data-layer="objects"]', 'li.layer-row[data-layer="lights"]');
  expect(await docLayers(page)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  // Dropping onto the base row is clamped: the base stays at the bottom.
  await dragOnto(page, 'li.layer-row[data-layer="walls"]', 'li.layer-row[data-layer="base"]');
  expect(await docLayers(page)).toEqual(['base', 'walls', 'objects', 'lights', 'roofs']);
});

test('deleting a layer with contents asks first; undo brings everything back', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2];
  await rowMenu(page, added, 'delete-layer');
  expect(await docLayers(page)).not.toContain(added); // empty: no question
  await page.evaluate(() => (window as any).__app.undo());
  await addCrates(page, 3, added);
  await rowMenu(page, added, 'delete-layer');
  await expect(page.locator('dialog h2')).toHaveText('Delete Object layer 2?');
  await expect(page.locator('dialog')).toContainText('This deletes the layer and the 3 things on it. You can undo this.');
  await page.locator('dialog button[data-value="ok"]').click();
  expect(await docLayers(page)).not.toContain(added);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(0);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await docLayers(page)).toContain(added);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(3);
});

test('base row has no drag, hide or delete', async ({ page }) => {
  await openApp(page);
  await expect(row(page, 'base')).not.toHaveAttribute('draggable', 'true');
  await expect(row(page, 'objects')).toHaveAttribute('draggable', 'true');
  await expect(row(page, 'base').locator('[data-action="toggle-hidden"]')).toBeDisabled();
  await row(page, 'base').locator('[data-action="layer-menu"]').click();
  await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
  await expect(page.locator('div.menu [data-action="move-layer-down"]')).toBeDisabled();
});

test('walls and lights have no delete', async ({ page }) => {
  await openApp(page);
  for (const id of ['walls', 'lights']) {
    await row(page, id).locator('[data-action="layer-menu"]').click();
    await expect(page.locator('div.menu [data-action="delete-layer"]')).toBeDisabled();
    await page.keyboard.press('Escape');
  }
});

test('an open object layer lists its contents with Show N more', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 7);
  const expand = row(page, 'objects').locator('[data-action="expand"]');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  const items = row(page, 'objects').locator('ul.layer-contents li.layer-item');
  await expect(items).toHaveCount(5);
  await expect(items.first()).toContainText('Crate');
  await expect(row(page, 'objects').locator('button.show-more')).toHaveText('Show 2 more');
  await row(page, 'objects').locator('button.show-more').click();
  await expect(items).toHaveCount(7);
});

test('clicking a contents row selects it on the map', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 2);
  await page.evaluate(() => (window as any).__app.setTool('wall'));
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await row(page, 'objects').locator('li.layer-item[data-item="c1"]').click();
  expect(await page.evaluate(() => [...(window as any).__app.selected()])).toEqual(['c1']);
  expect(await page.evaluate(() => (window as any).__app.activeTool.id)).toBe('select');
  await expect(row(page, 'objects').locator('li.layer-item[data-item="c1"]')).toHaveClass(/selected/);
});

const items = (page: Page) => row(page, 'objects').locator('li.layer-item');
const itemIds = (page: Page) => items(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item));
const picked = (page: Page) => page.evaluate(() => [...(window as any).__app.selected()].sort());
/** Whether an element lies inside the part of the list that shows. */
const inSight = (page: Page, sel: string) => page.evaluate((sel) => {
  const a = document.querySelector(sel)!.getBoundingClientRect(), b = document.querySelector('.layer-list')!.getBoundingClientRect(), p = document.querySelector('.layers-panel')!.getBoundingClientRect();
  return a.height > 0 && a.top >= b.top - 0.5 && a.bottom <= Math.min(b.bottom, p.bottom) + 0.5;
}, sel);

test('picking something leaves the list as it is: shut stays shut, open scrolls to it', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 34);
  await page.evaluate(() => (window as any).__app.select(['c0']));
  await expect(row(page, 'objects').locator('[data-action="expand"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(items(page)).toHaveCount(0);
  await expect(row(page, 'objects')).toHaveClass(/selected/);
  await page.evaluate(() => (window as any).__app.select([]));
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await expect(items(page)).toHaveCount(5);
  // The 30th from the top.
  await page.evaluate(() => (window as any).__app.select(['c4']));
  await expect(items(page)).toHaveCount(34);
  await expect(row(page, 'objects').locator('li.layer-item[data-item="c4"]')).toHaveClass(/selected/);
  expect(await inSight(page, 'li.layer-item[data-item="c4"]')).toBe(true);
  await page.evaluate(() => (window as any).__app.select(['c33']));
  expect(await inSight(page, 'li.layer-item[data-item="c33"]')).toBe(true);
});

test('the list has the topmost object first, and To front moves its row up', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 3);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  expect(await itemIds(page)).toEqual(['c2', 'c1', 'c0']);
  await page.evaluate(() => (window as any).__app.select(['c0']));
  await page.locator('[data-order="top"]').click();
  expect(await itemIds(page)).toEqual(['c0', 'c2', 'c1']);
});

test('Shift-click in the list adds and takes away; a picked door makes way', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 3);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await items(page).nth(0).click();
  await items(page).nth(2).click({ modifiers: ['Shift'] });
  expect(await picked(page)).toEqual(['c0', 'c2']);
  await items(page).nth(0).click({ modifiers: ['Shift'] });
  expect(await picked(page)).toEqual(['c0']);
  const door = await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.walls.push({ id: 'w', points: [2, 4, 5, 8].map((x) => ({ x, y: 5 })), kinds: ['wall', 'door', 'wall'] });
    app.history.apply({ label: 'test', do: () => {}, undo: () => {} });
    app.refresh();
    const id = 'opening:w@4.5,5';
    app.select([id]);
    return [id, [...app.selected()]];
  });
  expect(door[1]).toEqual([door[0]]);
  await items(page).nth(1).click({ modifiers: ['Shift'] });
  expect(await picked(page)).toEqual(['c1']);
});

test('dragging one of several picked rows moves them all in one step; another row moves alone', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2], onto = `li.layer-row[data-layer="${added}"] .layer-name`;
  await addCrates(page, 4);
  const layers = () => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => o.layer));
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await page.evaluate(() => (window as any).__app.select(['c0', 'c1', 'c2']));
  await dragOnto(page, 'li.layer-item[data-item="c1"]', onto);
  expect(await layers()).toEqual([added, added, added, 'objects']);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await layers()).toEqual(['objects', 'objects', 'objects', 'objects']);
  await page.evaluate(() => (window as any).__app.select(['c0', 'c1', 'c2']));
  await dragOnto(page, 'li.layer-item[data-item="c3"]', onto);
  expect(await layers()).toEqual(['objects', 'objects', 'objects', added]);
  // Let go on the layer they are on already: nothing happened.
  const before = await page.evaluate(() => (window as any).__app.history.revision);
  await dragOnto(page, 'li.layer-item[data-item="c1"]', 'li.layer-row[data-layer="objects"] .layer-name');
  expect(await page.evaluate(() => (window as any).__app.history.revision)).toBe(before);
});

test('while a layer is dragged, the line shows where it lands', async ({ page }) => {
  await openApp(page);
  const start = await rowIds(page); // top first
  for (const from of start.slice(0, -1)) for (const to of start) {
    if (from === to) continue;
    const got = await page.evaluate(([from, to]) => {
      const app = (window as any).__app, at = (id: string) => document.querySelector<HTMLElement>(`li.layer-row[data-layer="${id}"]`)!;
      const send = (id: string, type: string) => at(id).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
      send(from, 'dragstart'); send(to, 'dragover');
      const c = at(to).classList, line = c.contains('drop-above') ? 'above' : c.contains('drop-below') ? 'below' : null, on = c.contains('drop-on');
      const before = app.history.revision;
      send(to, 'drop'); send(from, 'dragend');
      const now = [...document.querySelectorAll<HTMLElement>('li.layer-row')].map((e) => e.dataset.layer!), moved = app.history.revision !== before;
      if (moved) app.undo();
      return { line, on, now, moved, left: document.querySelectorAll('.drop-above, .drop-below, .drop-on').length };
    }, [from!, to!]);
    // Where the line says it lands: the others as they were, with this one put in beside the row that has the line.
    const rest = start.filter((id) => id !== from), at = rest.indexOf(to) + (got.line === 'below' ? 1 : 0);
    const said = got.line ? [...rest.slice(0, at), from, ...rest.slice(at)] : start;
    expect([got.now, got.on, got.moved, got.left], `${from} on ${to}`).toEqual([said, false, JSON.stringify(said) !== JSON.stringify(start), 0]);
  }
  expect(await rowIds(page)).toEqual(start);
});

test('things dropped on a layer mark the whole row', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2];
  await addCrates(page, 1);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  const marks = await page.evaluate((added) => {
    const send = (sel: string, type: string) => document.querySelector(sel)!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    send('li.layer-item', 'dragstart');
    return [added, 'walls', 'objects'].map((id) => { send(`li.layer-row[data-layer="${id}"]`, 'dragover'); return [...document.querySelector(`li.layer-row[data-layer="${id}"]`)!.classList].filter((c) => c.startsWith('drop')); });
  }, added);
  expect(marks).toEqual([['drop-on'], [], []]);
});

test('"Layers" and the plus stay in sight while a long list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await openApp(page);
  for (let i = 0; i < 7; i++) await addLayer(page, 'object');
  await page.locator('.layer-list').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  expect(await page.locator('.layer-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  const [head, box] = [(await panel(page).locator('.layers-head').boundingBox())!, (await panel(page).boundingBox())!];
  expect(head.y).toBeGreaterThanOrEqual(box.y);
  expect(await inSight(page, 'li.layer-row[data-layer="base"]')).toBe(true);
  const plus = panel(page).locator('[data-action="add-layer"]');
  expect(await plus.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
});

test('greyed-out choices in a layer’s menu say why', async ({ page }) => {
  await openApp(page);
  const tips = async (id: string) => {
    await row(page, id).locator('[data-action="layer-menu"]').click();
    const got = await page.locator('div.menu button').evaluateAll((els) => els.filter((e) => (e as HTMLButtonElement).disabled).map((e) => [(e as HTMLElement).dataset.action, (e as HTMLElement).title]));
    await page.keyboard.press('Escape');
    return Object.fromEntries(got);
  };
  const stays = 'The base layer stays at the bottom', every = 'Every map has this layer';
  expect(await tips('base')).toEqual({ 'move-layer-up': stays, 'move-layer-down': stays, 'delete-layer': every });
  expect(await tips('roofs')).toEqual({ 'move-layer-up': 'It is on top already', 'delete-layer': every });
  expect(await tips('objects')).toEqual({ 'move-layer-down': "It can't go below the base layer" });
  expect(await tips('walls')).toEqual({ 'delete-layer': every });
});

test('dropping a contents row on another object layer moves it', async ({ page }) => {
  await openApp(page);
  await addLayer(page, 'object');
  const added = (await docLayers(page))[2];
  await addCrates(page, 2);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await dragOnto(page, 'li.layer-item[data-item="c1"]', `li.layer-row[data-layer="${added}"] .layer-name`);
  expect(await page.evaluate(() => (window as any).__app.doc.objects.find((o: any) => o.id === 'c1').layer)).toBe(added);
  await expect(row(page, added).locator('.layer-summary')).toHaveText('1 object');
});

for (const scheme of ['light', 'dark'] as const) test(`layout: the right panel fits at 1024×720 (${scheme} theme)`, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.emulateMedia({ colorScheme: scheme });
  await openApp(page);
  await row(page, 'base').click();
  for (let i = 0; i < 4; i++) await addLayer(page, 'paint');
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => [...document.querySelectorAll('aside.panel.properties *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); })
    .map((e) => e.className || e.tagName));
  expect(over).toEqual([]);
  const box = (await panel(page).boundingBox())!;
  const aside = (await page.locator('aside.panel.properties').boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(aside.height * 0.45 + 1);
});

test('a pick in a long list leaves the list where it is, also on a layer that is not the marked one', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 40);
  await row(page, 'objects').locator('[data-action="expand"]').click();
  await page.locator('.show-more').click();
  await items(page).nth(0).click();
  const top = () => page.locator('ol.layer-list').evaluate((e) => Math.round(e.scrollTop));
  await items(page).nth(33).scrollIntoViewIfNeeded();
  const there = await top();
  expect(there).toBeGreaterThan(200);
  await items(page).nth(33).click({ modifiers: ['Shift'] });
  expect(await picked(page)).toEqual(['c39', 'c6']);
  expect(await top()).toBe(there);
  // No text of the page is marked by it: Ctrl+C is for the picked things.
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
  await page.evaluate(() => (window as any).__app.selectLayer('walls'));
  await items(page).nth(33).scrollIntoViewIfNeeded();
  const again = await top();
  await items(page).nth(33).click();
  expect(await picked(page)).toEqual(['c6']);
  expect(await top()).toBe(again);
  // Picked on the map: the list goes to the thing picked last.
  await page.evaluate(() => (window as any).__app.select(['c39', 'c3']));
  const list = (await page.locator('ol.layer-list').boundingBox())!, last = (await page.locator('li.layer-item[data-item="c3"]').boundingBox())!;
  expect(last.y >= list.y - 1 && last.y + last.height <= list.y + list.height + 1).toBe(true);
});

test('roads and rivers go by their own names in the list', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app, layer = app.doc.layers.find((l: any) => l.kind === 'objects').id, of = (id: string, style: string, y: number) => ({ id, layer, points: [{ x: 1, y }, { x: 9, y }], style, texture: 'starter:water', width: 2, edges: 0.5, bank: true });
    app.doc.paths = [of('a', 'river', 3), of('b', 'custom', 6)];
    app.refresh();
  });
  await row(page, 'objects').locator('[data-action="expand"]').click();
  expect(await items(page).allTextContents()).toEqual(['Road or river', 'River']);
});

test('another map marks the layer the tool in the hand works on', async ({ page }) => {
  await openApp(page);
  for (const [tool, layer] of [['room', 'walls'], ['light', 'lights'], ['brush', 'base'], ['scatter', 'objects']]) {
    await page.evaluate((tool) => { const w = window as any; w.__app.setTool(tool); w.__app.setDoc(w.__mapDoc.createMap({ width: 12, height: 9 })); }, tool);
    await expect(page.locator('li.layer-row.selected')).toHaveAttribute('data-layer', layer);
  }
});

test('an object layer can be only for the GM: a check in its menu, a mark in its row', async ({ page }) => {
  await openApp(page);
  await addCrates(page, 2);
  const summary = row(page, 'objects').locator('.layer-summary'), check = page.locator('div.menu [data-action="layer-gm"]');
  for (const id of ['base', 'lights', 'walls', 'roofs']) {
    await row(page, id).locator('[data-action="layer-menu"]').click();
    await expect(check, id).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  await row(page, 'objects').locator('[data-action="layer-menu"]').click();
  await expect(check).toHaveText('Only for the GM');
  await expect(check).toHaveAttribute('aria-checked', 'false');
  await check.click();
  await expect(summary).toHaveText('Only for the GM · 2 objects');
  await expect(row(page, 'objects')).toHaveClass(/gm-layer/);
  await expect(page.locator('p.library-footer')).toHaveText('Placing on Objects, hidden from players');
  await row(page, 'objects').locator('[data-action="layer-menu"]').click();
  await expect(check).toHaveAttribute('aria-checked', 'true');
  await check.click();
  await expect(summary).toHaveText('2 objects');
  await page.keyboard.press('Control+z');
  await expect(summary).toHaveText('Only for the GM · 2 objects');
});

/** A name and two notes, each list as one step. */
async function addTexts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app, { doc, history } = app;
    const list = (key: string, items: unknown[]) => history.apply({ label: 'test', do: () => { doc[key] = { items }; }, undo: () => { delete doc[key]; } });
    list('names', [{ id: 'inn', pos: { x: 5, y: 4 }, text: 'Inn', letters: 'plain', size: 1, color: '#f7ecd2', rotation: 0 }]);
    list('notes', [1, 2].map((number) => ({ id: `n${number}`, pos: { x: 6 + number, y: 4 }, number, title: '', text: '' })));
    app.refresh();
  });
}

test('names and notes have rows on top once there are any, with an eye and a lock and nothing else', async ({ page }) => {
  await openApp(page);
  const layers = ['roofs', 'walls', 'lights', 'objects', 'base'];
  expect(await rowIds(page)).toEqual(layers);
  await addTexts(page);
  expect(await rowIds(page)).toEqual(['text:notes', 'text:names', ...layers]);
  const notes = row(page, 'text:notes'), names = row(page, 'text:names');
  await expect(notes.locator('.layer-name')).toHaveText('Notes');
  await expect(notes.locator('.layer-summary')).toHaveText('Only for the GM · 2 notes');
  await expect(notes).toHaveClass(/gm-layer/);
  await expect(names.locator('.layer-summary')).toHaveText('1 name');
  await expect(names).not.toHaveClass(/gm-layer/);
  const left = async (id: string) => (await row(page, id).locator('[data-action="toggle-locked"]').boundingBox())!.x;
  expect(await left('text:notes')).toBeCloseTo(await left('walls'), 0);
  for (const r of [notes, names]) {
    await expect(r.locator('button')).toHaveCount(2);
    await expect(r).not.toHaveAttribute('draggable', 'true');
    await r.locator('.layer-name').dblclick();
    await expect(page.locator('.layer-name-input')).toHaveCount(0);
  }
  // Nothing can be put above them.
  await dragOnto(page, 'li.layer-row[data-layer="walls"]', 'li.layer-row[data-layer="text:notes"]');
  expect(await rowIds(page)).toEqual(['text:notes', 'text:names', ...layers]);
  await expect(page.locator('.drop-above, .drop-below, .drop-on')).toHaveCount(0);
});

test('hidden or locked names and notes: off the map, unpicked, one undo', async ({ page }) => {
  await openApp(page);
  await addTexts(page);
  const state = () => page.evaluate(() => { const { doc, selected } = (window as any).__app; void selected; return [!!doc.names?.hidden, !!doc.notes?.hidden, !!doc.notes?.locked, [...(window as any).__app.selected()]]; });
  await page.evaluate(() => (window as any).__app.select(['inn', 'n1']));
  await page.locator('[data-layer="text:names"] [data-action="toggle-hidden"]').click();
  await expect(row(page, 'text:names').locator('.layer-summary')).toHaveText('Hidden · left out of export');
  await expect(row(page, 'text:names')).toHaveClass(/hidden-layer/);
  expect(await state()).toEqual([true, false, false, ['n1']]);
  await page.locator('[data-layer="text:notes"]').getByRole('button', { name: 'Lock notes' }).click();
  expect(await state()).toEqual([true, false, true, []]);
  await expect(page.locator('[data-layer="text:notes"]').getByRole('button', { name: 'Unlock notes' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await state()).toEqual([false, false, false, []]);
});

test('a click on the row takes the Text tool for names or for notes', async ({ page }) => {
  await openApp(page);
  await addTexts(page);
  const now = () => page.evaluate(() => { const app = (window as any).__app; return [app.activeTool.id, app.tools.text.kind, app.selected().length]; });
  await page.evaluate(() => (window as any).__app.select(['inn']));
  await row(page, 'text:notes').click();
  expect(await now()).toEqual(['text', 'note', 0]);
  await expect(page.locator('[data-note="n1"]')).toBeVisible();
  await row(page, 'text:names').click();
  expect(await now()).toEqual(['text', 'name', 0]);
  await expect(page.locator('[data-note="n1"]')).toHaveCount(0);
});

test('without a note left the row goes, but not while it is hidden or locked', async ({ page }) => {
  await openApp(page);
  await addTexts(page);
  await page.evaluate(() => (window as any).__app.select(['inn', 'n1', 'n2']));
  await page.keyboard.press('Delete');
  await expect(page.locator('li.layer-row')).toHaveCount(5);
  await page.keyboard.press('Control+z');
  await page.locator('[data-layer="text:names"] [data-action="toggle-locked"]').click();
  await page.evaluate(() => { const app = (window as any).__app; app.doc.names = { ...app.doc.names, items: [] }; app.history.apply({ label: 'test', do: () => {}, undo: () => {} }); });
  await expect(row(page, 'text:names').locator('.layer-summary')).toHaveText('Empty');
  await page.locator('[data-layer="text:names"] [data-action="toggle-locked"]').click();
  await expect(row(page, 'text:names')).toHaveCount(0);
});
