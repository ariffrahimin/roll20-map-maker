import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, frames, openApp, pixelAtGrid, resetView } from './helpers';

const CHEST = 'aside.library [data-asset="starter:chest"]';
const picture = (page: Page) => page.locator('img.drag-picture');
const objects = (page: Page) => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => ({ asset: o.asset, x: o.pos.x, y: o.pos.y, rotation: o.rotation })));
const inHand = (page: Page) => page.evaluate(() => (window as any).__app.tools.select.placeAsset);
const picked = (page: Page) => page.evaluate(() => { const app = (window as any).__app; return app.selected().map((id: string) => app.doc.objects.findIndex((o: any) => o.id === id)); });

async function screenOf(page: Page, gx: number, gy: number) {
  return page.evaluate(([x, y]) => {
    const app = (window as any).__app, s = app.renderer.viewport.gridToScreen({ x, y }), r = app.renderer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }, [gx, gy]);
}
async function moveTo(page: Page, gx: number, gy: number) {
  const p = await screenOf(page, gx, gy);
  await page.mouse.move(p.x, p.y, { steps: 6 });
}
async function middleOf(page: Page, selector: string) {
  const b = (await page.locator(selector).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** Presses the mouse on a tile and moves it `dx` pixels to the right. */
async function pull(page: Page, dx: number, selector = CHEST) {
  const p = await middleOf(page, selector);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y);
  return p;
}
const isRed = (c: { r: number; g: number; b: number }) => c.r > c.g + 60 && c.r > c.b + 60;

async function start(page: Page) {
  await openApp(page);
  await resetView(page);
}

test('while an object is in the hand, the panel is about that object, not about the one picked before', async ({ page }) => {
  await start(page);
  const panel = page.locator('aside.properties'), sections = panel.locator('section h2');
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await moveTo(page, 3.5, 3.5);
  await page.mouse.down();
  await page.mouse.up();
  await expect(sections).toHaveText(['Layers', 'Select', 'Barrel', 'Map']);
  await page.locator(CHEST).click();
  await expect(sections).toHaveText(['Layers', 'Chest', 'Map']);
  await expect(panel.locator('button.danger')).toHaveCount(0);
  // Delete, with a chest in the hand, is not for the barrel.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+]');
  expect(await objects(page)).toHaveLength(1);
  expect(await inHand(page)).toBe('starter:chest');
  await panel.getByRole('button', { name: 'Turn right' }).click();
  await moveTo(page, 6.5, 6.5);
  await page.mouse.down();
  await page.mouse.up();
  expect((await objects(page)).map((o: { rotation: number }) => o.rotation)).toEqual([0, 15]);
  await expect(sections).toHaveText(['Layers', 'Select', 'Chest', 'Map']);
  await page.locator(CHEST).click();
  await page.keyboard.press('Escape');
  await expect(sections).toHaveText(['Layers', 'Select', 'Map']);
});

test('an object chosen in the Library is seen under the pointer, half see-through, and never in an export', async ({ page }) => {
  await start(page);
  await addSolidAsset(page, 'user:red', '#ff0000');
  await page.click('[data-tab-button="ground"]');
  await page.click('[data-tab-button="object"]');
  await page.locator('aside.library [data-asset="user:red"]').click();
  await expect(page.locator('aside.properties')).toContainText('Click the map to place the object');
  const ground = await pixelAtGrid(page, 5.3, 5.3);
  await moveTo(page, 5.5, 5.5);
  await expect.poll(async () => isRed(await pixelAtGrid(page, 5.3, 5.3))).toBe(true);
  const seen = await pixelAtGrid(page, 5.3, 5.3);
  // Half the red, half the ground.
  expect(Math.abs(seen.r - (255 + ground.r) / 2)).toBeLessThan(12);
  expect(Math.abs(seen.g - ground.g / 2)).toBeLessThan(12);
  const png = decodePng(Buffer.from(await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  }), 'base64'));
  const i = (Math.round(5.5 * 70) * png.width + Math.round(5.5 * 70)) * 4;
  expect(isRed({ r: png.data[i], g: png.data[i + 1], b: png.data[i + 2] })).toBe(false);
  // It goes when the pointer leaves the map, and comes back with it.
  const p = await middleOf(page, 'aside.properties');
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => isRed(await pixelAtGrid(page, 5.3, 5.3))).toBe(false);
  await moveTo(page, 5.5, 5.5);
  await expect.poll(async () => isRed(await pixelAtGrid(page, 5.3, 5.3))).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(async () => isRed(await pixelAtGrid(page, 5.3, 5.3))).toBe(false);
  await expect(page.locator('aside.properties')).not.toContainText('Click the map to place the object');
});

test('a tile dragged onto the map is placed there once, turned on the way, and picked', async ({ page }) => {
  await start(page);
  await pull(page, 6);
  await expect(picture(page)).toBeVisible();
  expect(await inHand(page)).toBe('starter:chest');
  await moveTo(page, 5.5, 4);
  await expect(picture(page)).toBeHidden();
  await page.keyboard.press('r');
  // Undo has nothing to undo, and the drag goes on.
  await page.keyboard.press('Control+z');
  await page.mouse.up();
  expect(await objects(page)).toEqual([{ asset: 'starter:chest', x: 5.5, y: 4, rotation: 15 }]);
  expect(await picked(page)).toEqual([0]);
  expect(await inHand(page)).toBe(null);
  await expect(picture(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect(await objects(page)).toEqual([]);
});

test('let go anywhere else, or after Esc, a dragged tile adds nothing; the same tile then still arms with a click', async ({ page }) => {
  await start(page);
  const nothing = async () => {
    await expect(picture(page)).toHaveCount(0);
    expect(await objects(page)).toEqual([]);
    expect(await inHand(page)).toBe(null);
  };
  await pull(page, 30);
  const layers = await middleOf(page, 'li.layer-row[data-layer="walls"]');
  await page.mouse.move(layers.x, layers.y, { steps: 8 });
  await expect(picture(page)).toBeVisible();
  await page.mouse.up();
  await nothing();
  // Back on the tile it came from: that isn't a click.
  const p = await pull(page, 30);
  await page.mouse.move(p.x, p.y);
  await page.mouse.up();
  await nothing();
  await pull(page, 30);
  await moveTo(page, 5, 5);
  await page.keyboard.press('Escape');
  expect(await inHand(page)).toBe(null);
  await page.mouse.up();
  await nothing();
  await page.click(CHEST);
  expect(await inHand(page)).toBe('starter:chest');
  await expect(page.locator(CHEST)).toHaveClass(/active/);
});

test('a press that moves 2 pixels is a click, and textures are not dragged', async ({ page }) => {
  await start(page);
  await pull(page, 2);
  await expect(picture(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await inHand(page)).toBe('starter:chest');
  await page.keyboard.press('Escape');
  await page.click('[data-tab-button="ground"]');
  await pull(page, 30, 'aside.library [data-asset="starter:dirt"]');
  await moveTo(page, 5, 5);
  await expect(picture(page)).toHaveCount(0);
  expect(await inHand(page)).toBe(null);
  await page.mouse.up();
  expect(await objects(page)).toEqual([]);
});

test('a finger on a tile scrolls the list and drags nothing', async ({ page }) => {
  await start(page);
  const touch = (type: string, dx: number) => page.locator(CHEST).evaluate((el, [type, dx]) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(type as string, { bubbles: true, pointerId: 7, isPrimary: true, pointerType: 'touch', button: 0, buttons: 1, clientX: r.left + 9 + (dx as number), clientY: r.top + 9 }));
  }, [type, dx] as const);
  await touch('pointerdown', 0);
  await touch('pointermove', 40);
  await expect(picture(page)).toHaveCount(0);
  expect(await inHand(page)).toBe(null);
});

test('another map, another size, another tool or a window that opens ends a drag from the Library, and nothing lands', async ({ page }) => {
  await start(page);
  const over = async (act: () => Promise<unknown>) => {
    await pull(page, 30);
    await moveTo(page, 5, 5);
    await act();
    await moveTo(page, 6, 5);
    await page.mouse.up();
    await expect(picture(page)).toHaveCount(0);
    expect(await objects(page)).toEqual([]);
    expect(await inHand(page)).toBe(null);
    expect(await page.evaluate(() => (window as any).__app.doc.walls.length)).toBe(0);
  };
  await over(() => page.keyboard.press('Control+,'));
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await over(() => page.evaluate(() => { const app = (window as any).__app; app.changeMapSize({ width: app.doc.width + 4, height: app.doc.height, keepX: 0, keepY: 0 }); }));
  // The step back to the old size ends one as well.
  await over(() => page.keyboard.press('Control+z'));
  await over(() => page.keyboard.press('w'));
  await over(() => page.evaluate(() => (window as any).__app.setDoc((window as any).__mapDoc.createMap({ width: 10, height: 10 }))));
});

test('a tile dropped on a locked layer adds nothing, says why and is put away', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.layers.find((l: any) => l.kind === 'objects').locked = true;
    app.refresh();
  });
  await pull(page, 30);
  await moveTo(page, 5, 5);
  await page.mouse.up();
  await expect(page.locator('footer.status-bar span.status-notice')).toHaveText('Objects is locked');
  expect(await objects(page)).toEqual([]);
  expect(await inHand(page)).toBe(null);
});

test('a barrel in the hand shows the version that is then placed', async ({ page }) => {
  await openApp(page);
  await addSolidGrounds(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 12, height: 8, baseTexture: 'user:grass' }));
    app.renderer.setGridVisible(false);
    // Each barrel takes two ids and uses the first: in pairs, so that both versions come up.
    let n = 0;
    (crypto as any).randomUUID = () => `barrel-${n >> 1}-${n++ & 1}`;
  });
  await resetView(page);
  /** The colours in the middle of the barrel at (x, 3), clear of its edge and shadow. */
  const middle = async (x: number) => {
    await page.evaluate(() => (window as any).__app.renderer.settled());
    await frames(page);
    const p = await screenOf(page, x - 0.25, 2.75);
    return [...decodePng(await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y), width: 35, height: 35 } })).data];
  };
  const apart = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  const ground = await middle(1.5), placed: number[][] = [];
  await page.keyboard.down('Shift');
  for (let x = 1.5; x < 9; x += 2) {
    await moveTo(page, x, 3);
    // Its picture may still be loading.
    await expect.poll(async () => apart(await middle(x), ground)).toBeGreaterThan(4);
    const shown = await middle(x);
    await page.mouse.down();
    await page.mouse.up();
    await moveTo(page, x + 1, 6);
    const now = await middle(x);
    placed.push(now);
    // Half the barrel, half the ground.
    expect(apart(shown, now.map((v, i) => (v + ground[i]) / 2))).toBeLessThan(2);
  }
  await page.keyboard.up('Shift');
  expect(Math.max(...placed.map((p) => apart(p, placed[0])))).toBeGreaterThan(8);
});

test('a drag from the Library that is cancelled, or let go unseen or outside the window, ends clean', async ({ page }) => {
  await start(page);
  const clean = async () => {
    await expect(picture(page)).toHaveCount(0);
    expect(await inHand(page)).toBe(null);
    expect(await objects(page)).toEqual([]);
    expect(await page.evaluate(() => [document.body.classList.contains('dragging-tile'), (window as any).__app.renderer.previewObject.children.length])).toEqual([false, 0]);
  };
  const send = (type: string, buttons: number) => page.evaluate(([type, buttons]) => {
    window.dispatchEvent(new PointerEvent(type as string, { pointerId: 1, buttons: buttons as number, clientX: 600, clientY: 400 }));
  }, [type, buttons] as const);
  for (const end of [() => send('pointercancel', 0), () => send('pointermove', 0)]) {
    await pull(page, 30);
    await expect(picture(page)).toHaveCount(1);
    await end();
    await clean();
    // What comes after belongs to no drag.
    await moveTo(page, 5, 5);
    await page.mouse.up();
    await clean();
  }
  await pull(page, 30);
  await page.mouse.move(-20, 300);
  await page.mouse.up();
  await clean();
  // Only a click with the mouse may be the end of the drag: Enter on the tile takes the object.
  await pull(page, 30);
  await page.mouse.up();
  await clean();
  await page.locator(CHEST).focus();
  await page.keyboard.press('Enter');
  expect(await inHand(page)).toBe('starter:chest');
});

test('beside the squares of the map the picture stays with the pointer and a drop adds nothing; a click there places as before', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { (window as any).__app.renderer.viewport.offset = { x: 200, y: 150 }; });
  const shown = () => page.evaluate(() => (window as any).__app.renderer.previewObject.children.length);
  await pull(page, 30);
  await moveTo(page, 3, 3);
  await expect(picture(page)).toBeHidden();
  expect(await shown()).toBe(1);
  await moveTo(page, -1, 3);
  await expect(picture(page)).toBeVisible();
  expect(await shown()).toBe(0);
  await page.mouse.up();
  await expect(picture(page)).toHaveCount(0);
  expect(await objects(page)).toEqual([]);
  expect(await inHand(page)).toBe(null);
  await page.click(CHEST);
  await moveTo(page, -1, 3);
  expect(await shown()).toBe(1);
  await page.mouse.down();
  await page.mouse.up();
  expect(await objects(page)).toEqual([{ asset: 'starter:chest', x: -1, y: 3, rotation: 0 }]);
});

test('after a drop beside the squares, Paste goes to the middle of the view, as with no pointer over the map', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.renderer.viewport.offset = { x: 200, y: 150 };
    app.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 9.5, y: 1.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    app.select(['c']);
  });
  await page.keyboard.press('Control+c');
  const pasted = async () => { await page.keyboard.press('Control+v'); return (await objects(page)).at(-1)!; };
  // The pointer has not been over the map yet.
  const middle = await pasted();
  await pull(page, 30);
  await moveTo(page, 3, 3);
  await moveTo(page, -1, 3);
  await page.mouse.up();
  expect(await pasted()).toEqual(middle);
  // Over the squares again, it is the pointer that says where.
  await moveTo(page, 3.5, 3.5);
  expect(await pasted()).toMatchObject({ x: 3.5, y: 3.5 });
});

test('Alt held down or let go over the map moves the preview at once, and the object lands there', async ({ page }) => {
  await start(page);
  await page.click(CHEST);
  await moveTo(page, 5.2, 4.3);
  const shown = () => page.evaluate(() => { const { x, y } = (window as any).__app.renderer.previewObject.children[0].position; return [Math.round(x * 10) / 10, Math.round(y * 10) / 10]; });
  expect(await shown()).toEqual([5, 4.5]);
  await page.keyboard.down('Alt');
  expect(await shown()).toEqual([5.2, 4.3]);
  await page.keyboard.up('Alt');
  expect(await shown()).toEqual([5, 4.5]);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const [o] = await objects(page);
  expect([o.x, o.y].map((v) => Math.round(v * 10) / 10)).toEqual([5.2, 4.3]);
});
