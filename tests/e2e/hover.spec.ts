import { expect, test, type Page } from '@playwright/test';
import { addSolidGround, decodePng, frames, openApp, pixelsAtGrid, resetView, type RGB } from './helpers';

type At = [number, number];
/** Where a grid point is on the page. */
const at = (page: Page, [x, y]: At) => page.evaluate(([x, y]) => {
  const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [x, y]);
async function go(page: Page, to: At, steps = 3) {
  const p = await at(page, to);
  await page.mouse.move(p.x, p.y, { steps });
}
/** What is outlined, and how the pointer looks over the map. */
const now = (page: Page) => page.evaluate(() => { const { renderer } = (window as any).__app; return [renderer.hoverId, renderer.canvas.style.cursor]; });
const picked = (page: Page) => page.evaluate(() => (window as any).__app.selected());
const dist = (a: RGB, b: RGB) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
const NONE = [null, 'default'];

const CHEST: At = [4.5, 4.5], TABLE: At = [8.5, 4.5], BARE: At = [2.5, 8.5];

/** A chest over a crate, and a table, on grey ground, 70 px per square from the map's corner. Select is chosen. */
async function furnished(page: Page): Promise<void> {
  await openApp(page);
  await addSolidGround(page, 'user:grey', '#808080');
  await page.evaluate(async () => {
    const app = (window as any).__app, { doc } = app;
    doc.layers[0].ground.slots[0] = 'user:grey';
    doc.layers[0].ground.slots[1] = 'starter:dirt';
    app.setGridVisible(false);
    const add = (id: string, asset: string, x: number, y: number, z: number) => doc.objects.push({ id, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z });
    add('crate', 'crate', 4.5, 4.5, 0); add('chest', 'chest', 4.5, 4.5, 1); add('table', 'table', 8.5, 4.5, 2);
    app.setTool('select');
    app.refresh();
    await app.renderer.settled();
  });
  await resetView(page);
}

test('a thin outline shows what a click takes, and never reaches an export', async ({ page }) => {
  await furnished(page);
  const box = await page.evaluate(() => { const { library } = (window as any).__app, m = library.get('starter:chest'); return { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare }; });
  const edge: At = [4.5 - box.w / 2, 4.5], look = async () => (await pixelsAtGrid(page, [edge, [2, 2]]))[0];
  const exported = () => page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', r.data))].join();
  });
  await go(page, BARE);
  expect(await now(page)).toEqual(NONE);
  const bare = await look(), without = await exported();
  await go(page, CHEST);
  expect(await now(page)).toEqual(['chest', 'pointer']);
  expect(dist(await look(), bare)).toBeGreaterThan(30);
  expect(await exported()).toBe(without);
  await page.mouse.down(); await page.mouse.up();
  expect(await picked(page)).toEqual(['chest']);
  expect(await now(page)).toEqual([null, 'move']);
  await go(page, BARE);
  await page.mouse.down(); await page.mouse.up();
  expect(await now(page)).toEqual(NONE);
  expect(dist(await look(), bare)).toBeLessThan(6);
});

test('it follows Undo, Redo, a hidden or locked layer, another tool and a zoom under a pointer that stands still, and goes with another size or map', async ({ page }) => {
  await furnished(page);
  await page.evaluate(() => { const app = (window as any).__app; app.select(['chest']); });
  await go(page, CHEST);
  await page.keyboard.press('Delete');
  expect(await now(page)).toEqual(['crate', 'pointer']);
  await page.keyboard.press('Control+z');
  expect(await now(page)).toEqual([null, 'move']);
  await page.keyboard.press('Escape');
  expect(await now(page)).toEqual(['chest', 'pointer']);
  await page.keyboard.press('Control+y');
  expect(await now(page)).toEqual(['crate', 'pointer']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');

  // As the Layers panel does it, by the keyboard.
  for (const what of ['toggle-hidden', 'toggle-locked']) {
    for (const want of [NONE, ['chest', 'pointer']]) {
      await page.locator(`li.layer-row[data-layer="objects"] [data-action="${what}"]`).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => now(page), what).toEqual(want);
    }
  }
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());

  await page.keyboard.press('b');
  expect(await now(page)).toEqual([null, 'crosshair']);
  await page.keyboard.press('v');
  expect(await now(page)).toEqual(['chest', 'pointer']);

  // The view goes elsewhere: what is under the pointer is worked out for its place there.
  const under = () => page.evaluate(() => {
    const app = (window as any).__app, { hover } = app, p = app.renderer.viewport.screenToGrid(hover.screen);
    const o = app.doc.objects.filter((o: any) => Math.abs(o.pos.x - p.x) < 0.3 && Math.abs(o.pos.y - p.y) < 0.3).at(-1);
    return [Math.abs(hover.grid.x - p.x) < 1e-6, o?.id ?? null];
  });
  await page.keyboard.press('Control+0');
  expect([true, (await now(page))[0]]).toEqual(await under());
  await page.evaluate(() => {
    const app = (window as any).__app, { viewport } = app.renderer, p = { ...app.hover.screen };
    viewport.setView({ zoom: 1, offset: { x: p.x - 8.5 * 70, y: p.y - 4.5 * 70 } });
    app.zoomBy(1);
  });
  expect(await now(page)).toEqual(['table', 'pointer']);
  // Another size or map: nothing until the pointer moves, and then what is there now.
  const nudge = async () => { const p = await page.evaluate(() => { const { hover, renderer } = (window as any).__app, r = renderer.canvas.getBoundingClientRect(); return { x: r.left + hover.screen.x, y: r.top + hover.screen.y }; }); await page.mouse.move(p.x + 1, p.y); };
  const look = (x: number, y: number) => page.evaluate(([x, y]) => { const { hover, renderer } = (window as any).__app, p = hover.screen; renderer.viewport.setView({ zoom: 1, offset: { x: p.x - x * 70, y: p.y - y * 70 } }); }, [x, y]);
  await page.evaluate(() => { const app = (window as any).__app; app.changeMapSize({ width: app.doc.width + 9, height: app.doc.height, keepX: 0, keepY: 0 }); });
  expect(await now(page)).toEqual(NONE);
  await look(4.5, 4.5);
  await nudge();
  expect(await now(page)).toEqual(['chest', 'pointer']);
  await page.keyboard.press('Control+z');
  expect(await now(page)).toEqual(NONE);
  await look(8.5, 4.5);
  await nudge();
  expect(await now(page)).toEqual(['table', 'pointer']);
  await page.evaluate(() => {
    const w = window as any, app = w.__app, p = app.hover.screen, next = w.__mapDoc.createMap({ width: 20, height: 20 });
    next.objects.push({ id: 'other', asset: 'starter:crate', pos: { x: 6.5, y: 6.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.setDoc(next, undefined, { zoom: 1, offset: { x: p.x - 6.5 * 70, y: p.y - 6.5 * 70 } });
  });
  expect(await now(page)).toEqual(NONE);
  await nudge();
  expect(await now(page)).toEqual(['other', 'pointer']);
});

test('it goes when the pointer leaves the map, and stays away while a button is held, also beside it', async ({ page }) => {
  await furnished(page);
  const panel = (await page.locator('aside.properties').boundingBox())!, beside = () => page.mouse.move(panel.x + 60, panel.y + 300, { steps: 4 });
  await go(page, CHEST);
  await beside();
  expect((await now(page))[0]).toBeNull();
  // A drag that ends beside the map.
  await go(page, CHEST);
  await page.mouse.down();
  expect(await now(page)).toEqual([null, 'move']);
  await go(page, TABLE);
  expect(await now(page)).toEqual([null, 'move']);
  await beside();
  expect((await now(page))[0]).toBeNull();
  await page.mouse.up();
  await frames(page);
  expect((await now(page))[0]).toBeNull();
  await page.keyboard.press('Control+z');
  expect((await now(page))[0]).toBeNull();
  // Esc ends a drag, but the button is still down: a click takes nothing yet.
  await go(page, BARE);
  await page.mouse.down(); await page.mouse.up();
  await go(page, CHEST);
  await page.mouse.down();
  await go(page, [6, 6]);
  await page.keyboard.press('Escape');
  await go(page, TABLE);
  expect((await now(page))[0]).toBeNull();
  await page.mouse.up();
  expect(await now(page)).toEqual(['table', 'pointer']);
});

test('nothing is outlined under an open window or menu', async ({ page }) => {
  await furnished(page);
  await go(page, CHEST);
  await page.keyboard.press('Control+,');
  await expect(page.locator('dialog[open]')).toBeVisible();
  await expect.poll(async () => (await now(page))[0]).toBeNull();
  await page.keyboard.press('Alt');
  await page.keyboard.press('Shift');
  expect((await now(page))[0]).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await go(page, TABLE);
  expect((await now(page))[0]).toBe('table');
  await page.locator('[data-menu="edit"]').click();
  expect((await now(page))[0]).toBeNull();
});

test('a double-click leaves the room picked, to be moved by its floor; its sides show the way they go', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app, t = app.tools.room, e = (x: number, y: number) => ({ grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0 });
    t.onPointerDown(e(2.5, 2.5)); t.onPointerMove(e(8.5, 6.5)); t.onPointerUp(e(8.5, 6.5));
    app.doc.objects.push({ id: 'chest', asset: 'starter:chest', pos: { x: 4.5, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
    app.setTool('select');
    app.select([]);
    app.refresh();
  });
  await resetView(page);
  await go(page, [7.5, 5.5]);
  expect(await now(page)).toEqual(NONE);
  const p = await at(page, [7.5, 5.5]);
  await page.mouse.dblclick(p.x, p.y);
  expect((await picked(page)).length).toBeGreaterThan(1);
  expect(await now(page)).toEqual([null, 'move']);
  // The chest is picked with its room. Without it, a click would take it alone.
  await go(page, CHEST);
  expect(await now(page)).toEqual([null, 'move']);
  await page.evaluate(() => { const app = (window as any).__app; app.select(app.selected().filter((id: string) => id !== 'chest')); });
  expect(await now(page)).toEqual(['chest', 'pointer']);
  await go(page, [10.5, 8]);
  await page.mouse.down(); await page.mouse.up();
  await go(page, [2, 4.3]);
  expect((await now(page))[1]).toBe('ew-resize');
  await go(page, [4.3, 7]);
  expect((await now(page))[1]).toBe('ns-resize');
});

test('the key that moves the map shows the hand and takes the outline away until it is let go', async ({ page }) => {
  await furnished(page);
  await go(page, CHEST);
  await page.keyboard.down('Space');
  expect(await now(page)).toEqual([null, 'grab']);
  await page.mouse.down();
  expect(await now(page)).toEqual([null, 'grabbing']);
  const p = await at(page, CHEST);
  await page.mouse.move(p.x + 70, p.y + 35, { steps: 4 });
  await page.mouse.up();
  expect(await now(page)).toEqual([null, 'grab']);
  await page.keyboard.up('Space');
  expect(await now(page)).toEqual(['chest', 'pointer']);
  for (const [key, look] of [['w', 'crosshair'], ['b', 'crosshair'], ['v', 'pointer']]) {
    await page.keyboard.press(key);
    expect((await now(page))[1], key).toBe(look);
  }
  await page.locator('aside.library [data-asset="starter:barrel"]').click();
  await go(page, TABLE);
  expect(await now(page)).toEqual([null, 'crosshair']);
  await page.mouse.down(); await page.mouse.up();
  expect(await now(page)).toEqual([null, 'move']);
});

test('a brush hides while the map is moved, and is back without a move of the pointer', async ({ page }) => {
  await furnished(page);
  const spot: At = [3.5, 8], half = 112;
  /** How many pixels around the spot aren't bare ground. */
  const ink = async () => {
    const p = await at(page, spot);
    await frames(page);
    const png = decodePng(await page.screenshot({ clip: { x: p.x - half, y: p.y - half, width: 2 * half, height: 2 * half } }));
    let n = 0;
    for (let i = 0; i < png.data.length; i += 4) if (dist({ r: png.data[i], g: png.data[i + 1], b: png.data[i + 2] }, { r: 128, g: 128, b: 128 }) > 20) n++;
    return n;
  };
  for (const [what, key, tool, settings] of [
    ['Pencil', 'b', 'brush', { mode: 'squares', shape: 'pencil', squareSize: 2 }], ['Soft brush', 'b', 'brush', { mode: 'soft', radius: 1 }],
    ['Scatter', 't', 'scatter', { brush: 2 }], ['Cave', 'o', 'room', { shape: 'cave', caveWidth: 2 }],
  ] as const) {
    await page.keyboard.press(key);
    await page.evaluate(([tool, settings]) => Object.assign((window as any).__app.tools[tool as string], settings), [tool, settings] as const);
    await go(page, spot);
    const shown = await ink();
    expect(shown, what).toBeGreaterThan(100);
    await page.keyboard.down('Space');
    expect(await ink(), `${what}, key held`).toBe(0);
    await page.keyboard.up('Space');
    expect(await ink(), `${what}, key let go`).toBe(shown);
    await page.mouse.down({ button: 'middle' });
    expect(await ink(), `${what}, middle button held`).toBe(0);
    await page.mouse.up({ button: 'middle' });
    expect(await ink(), `${what}, middle button let go`).toBe(shown);
  }
});

test('what is in the hand, the dot of the next wall point and a door to come hide while the map is moved', async ({ page }) => {
  await furnished(page);
  const shown = () => page.evaluate(() => { const r = (window as any).__app.renderer; return [r.previewObject, r.previewDot, r.previewWall].map((c: any) => c.visible && c.getLocalBounds().width > 0); });
  const whileMoving = async (what: string, before: boolean[], during: boolean[]) => {
    expect(await shown(), what).toEqual(before);
    await page.keyboard.down('Space');
    expect(await shown(), `${what}, key held`).toEqual(during);
    await page.keyboard.up('Space');
    expect(await shown(), `${what}, key let go`).toEqual(before);
  };
  await page.evaluate(() => (window as any).__app.tools.select.startPlacing('starter:chest'));
  await go(page, BARE);
  await whileMoving('a chest', [true, false, false], [false, false, false]);
  await page.keyboard.press('w');
  await go(page, [3, 7]);
  await whileMoving('the dot', [false, true, false], [false, false, false]);
  await page.mouse.down(); await page.mouse.up();
  await go(page, [7, 7]);
  // The wall that is being drawn stays.
  await whileMoving('a wall begun', [false, true, true], [false, false, true]);
  await page.mouse.down(); await page.mouse.up();
  await page.keyboard.press('Enter');
  await page.evaluate(() => { (window as any).__app.tools.wall.kind = 'door'; });
  await go(page, [5.5, 7]);
  await whileMoving('a door to come', [false, false, true], [false, false, false]);
});

test('a door that a click would close hides while the map is moved; a wall being drawn stays', async ({ page }) => {
  await furnished(page);
  await page.evaluate(() => { const app = (window as any).__app; app.doc.walls.push({ id: 'w', points: [{ x: 1, y: 7 }, { x: 3, y: 7 }, { x: 4, y: 7 }, { x: 8, y: 7 }], kinds: ['wall', 'door', 'wall'], style: 'dungeon', closed: false }); app.setTool('wall'); app.refresh(); });
  const shown = () => page.evaluate(() => { const { previewWall } = (window as any).__app.renderer; return previewWall.visible && previewWall.getLocalBounds().width > 0; });
  await go(page, [3.5, 7]);
  expect(await shown()).toBe(true);
  await page.keyboard.down('Space');
  expect(await shown()).toBe(false);
  await page.keyboard.up('Space');
  expect(await shown()).toBe(true);
  const p = await at(page, [2, 10]);
  await page.mouse.click(p.x, p.y);
  await go(page, [5, 10]);
  await page.keyboard.down('Space');
  expect(await shown()).toBe(true);
  await page.keyboard.up('Space');
});

test('the ring in the middle of a light is round, also close up', async ({ page }) => {
  await furnished(page);
  const corners = await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 4, color: '#ffc27a', intensity: 0.5 });
    app.zoomTo(2);
    app.refresh();
    const path = app.renderer.stack.lights.handles.context.instructions[0].data.path;
    return path.shapePath.shapePrimitives[0].shape.points?.length / 2;
  });
  expect(corners).toBeGreaterThanOrEqual(16);
});

test('a press that is cancelled ends where the pointer was last, not where the browser says', async ({ page }) => {
  await furnished(page);
  // As the browser sends it: with no usable place.
  const cancel = () => page.evaluate(() => { (window as any).__app.renderer.canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, clientX: 0, clientY: 0, bubbles: true })); });
  await go(page, CHEST);
  await page.mouse.down();
  await cancel();
  expect(await picked(page)).toEqual(['chest']);
  expect(await now(page)).toEqual([null, 'move']);
  await page.evaluate(() => (window as any).__app.select([]));
  expect(await now(page)).toEqual(['chest', 'pointer']);
  await page.mouse.up();
  // A press without a move before it, as a finger's.
  const tap = await at(page, TABLE);
  await page.evaluate(({ x, y }) => {
    const app = (window as any).__app, { canvas } = app.renderer;
    app.leaveMap();
    canvas.setPointerCapture = () => {};
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true }));
  }, tap);
  await cancel();
  await page.evaluate(() => (window as any).__app.select([]));
  expect(await now(page)).toEqual(['table', 'pointer']);
  // A room being drawn is made as it was shown.
  await page.keyboard.press('o');
  await go(page, [2.5, 6.5]);
  await page.mouse.down();
  await go(page, [4.5, 8.5]);
  await cancel();
  await page.mouse.up();
  expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [...doc.rooms.ids].flatMap((id: number, i: number) => (id ? [`${i % doc.width},${Math.floor(i / doc.width)}`] : [])); }))
    .toEqual([6, 7, 8].flatMap((y) => [2, 3, 4].map((x) => `${x},${y}`)));
});

test('with Alt held the outline goes to what is beneath, and back', async ({ page }) => {
  await furnished(page);
  await go(page, CHEST);
  await page.keyboard.down('Alt');
  expect((await now(page))[0]).toBe('crate');
  await page.mouse.down(); await page.mouse.up();
  expect(await picked(page)).toEqual(['crate']);
  expect((await now(page))[0]).toBe('chest');
  await page.keyboard.up('Alt');
  expect((await now(page))[0]).toBe('chest');
});

test.describe('without a mouse', () => {
  test.use({ hasTouch: true });
  test('a finger outlines nothing, a pen only while it is over the map', async ({ page }) => {
    await furnished(page);
    // Every outline there was, however short.
    await page.evaluate(() => {
      const w = window as any, { renderer } = w.__app, set = renderer.setHover.bind(renderer);
      w.__seen = [];
      renderer.setHover = (id: string | null) => { if (id) requestAnimationFrame(() => { if (renderer.hoverId) w.__seen.push(id); }); set(id); };
    });
    const p = await at(page, CHEST);
    await page.touchscreen.tap(p.x, p.y);
    await frames(page);
    expect(await picked(page)).toEqual(['chest']);
    const table = await at(page, TABLE);
    await page.touchscreen.tap(table.x, table.y);
    await frames(page);
    expect(await picked(page)).toEqual(['table']);
    expect(await page.evaluate(() => (window as any).__seen)).toEqual([]);
    const pen = (type: string, [x, y]: At, buttons = 0) => page.evaluate(([type, x, y, buttons]) => {
      const { canvas } = (window as any).__app.renderer, r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type as string, { clientX: r.left + (x as number) * 70, clientY: r.top + (y as number) * 70, pointerType: 'pen', pointerId: 9, button: 0, buttons: buttons as number, bubbles: type !== 'pointerleave' }));
    }, [type, x, y, buttons] as const);
    await pen('pointermove', CHEST);
    expect(await now(page)).toEqual(['chest', 'pointer']);
    await pen('pointerleave', CHEST);
    expect((await now(page))[0]).toBeNull();
  });
});

test('Paint shows the squares or the circle it paints, as [ and ] make it, and a stroke paints just those', async ({ page }) => {
  await furnished(page);
  const brush = () => page.evaluate(() => { const { renderer: r } = (window as any).__app; return [r.previewRectShape && [r.previewRectLook, ...Object.values(r.previewRectShape)], r.previewCircleShape?.r ?? null]; });
  await page.keyboard.press('b');
  await page.evaluate(() => Object.assign((window as any).__app.tools.brush, { mode: 'squares', shape: 'pencil', squareSize: 1, slot: 1 }));
  await go(page, [3.5, 8.5]);
  expect(await brush()).toEqual([['brush', 3, 8, 1, 1], null]);
  await page.keyboard.press(']');
  expect(await brush()).toEqual([['brush', 3, 8, 2, 2], null]);
  const spots: At[] = [[3.5, 8.5], [4.5, 9.5], [5.5, 8.5], [2.5, 8.5], [4, 8.5], [5, 8.5]];
  const before = await pixelsAtGrid(page, spots);
  await page.mouse.down(); await page.mouse.up();
  await go(page, [14.5, 2.5]);
  const after = await pixelsAtGrid(page, spots);
  expect(after.slice(0, 4).map((c, i) => dist(c, before[i]) > 20)).toEqual([true, true, false, false]);
  await page.evaluate(() => Object.assign((window as any).__app.tools.brush, { mode: 'soft', radius: 1.5 }));
  await go(page, [6, 8]);
  expect(await brush()).toEqual([null, 1.5]);
  await page.keyboard.press(']');
  expect(await brush()).toEqual([null, 1.75]);
  const panel = (await page.locator('aside.properties').boundingBox())!;
  await page.mouse.move(panel.x + 60, panel.y + 300);
  expect(await brush()).toEqual([null, null]);
});

for (const theme of ['light', 'dark']) {
  test.describe(`on a sharp screen, ${theme}`, () => {
    test.use({ deviceScaleFactor: 2 });
    test('the points of a road, the ring of a light and the circle of Soft brush are round', async ({ page }) => {
      await furnished(page);
      await page.evaluate((theme) => {
        const w = window as any, app = w.__app;
        w.__theme.set(theme);
        app.doc.lights.push({ id: 'light', pos: { x: 4.5, y: 8.5 }, radius: 1, color: '#000000', intensity: 0 });
        app.refresh();
        app.select(['light']);
        app.renderer.setPathHandles([{ x: 1.5, y: 8.5 }]);
        app.renderer.setPreviewCircle({ x: 8, y: 8.5, r: 1.5 });
      }, theme);
      await frames(page);
      for (const [what, x, r] of [['point', 1.5, 6], ['ring', 4.5, 22], ['circle', 8, 105]] as const) {
        const p = await at(page, [x, 8.5]), out = r + 8, png = decodePng(await page.screenshot({ clip: { x: p.x - out, y: p.y - out, width: 2 * out, height: 2 * out } }));
        /** How far it reaches from its middle at this angle, in real pixels. */
        const reach = (angle: number) => {
          for (let d = 2 * out - 1; d > 0; d -= 0.25) {
            const i = (Math.floor(2 * out + Math.sin(angle) * d) * png.width + Math.floor(2 * out + Math.cos(angle) * d)) * 4;
            if (dist({ r: png.data[i], g: png.data[i + 1], b: png.data[i + 2] }, { r: 128, g: 128, b: 128 }) > 40) return d;
          }
          return 0;
        };
        const all = Array.from({ length: 72 }, (_, i) => reach((i * Math.PI) / 36));
        // The few corners Pixi gives a small circle leave its sides a pixel and more further in.
        expect.soft(Math.min(...all), `${what}: ${JSON.stringify(all)}`).toBeGreaterThan(2 * r - 2);
        expect.soft(Math.max(...all) - Math.min(...all), `${what}: ${JSON.stringify(all)}`).toBeLessThan(1.8);
      }
    });
  });
}
