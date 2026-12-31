import { expect, test, type Page } from '@playwright/test';
import { frames, openApp, pixelsAtGrid, settingsSaved } from './helpers';

/** Opens a building in place of the blank map. `make` gives its floors, highest first, from the builder and the templates. */
async function building(page: Page, make: string, ground: number): Promise<void> {
  await openApp(page);
  await page.evaluate(async ([make, ground]) => {
    const w = window as any, docs = new Function('MapBuilder', 'TEMPLATES', make as string)(w.__templates.MapBuilder, w.__templates.TEMPLATES), { session } = w.__shell.actions;
    session.addBuilding(docs, ground);
    session.deleteMap(session.maps[0].id);
    await w.__app.renderer.settled();
  }, [make, ground] as const);
  await frames(page);
}
const inn = (page: Page) => building(page, "const t = TEMPLATES.find((x) => x.id === 'crossing-inn'), { above, below } = t.others(); return [...above, t.build(), ...below];", 1);
const LEVELS = ['Upper floor', 'Ground floor', 'Cellar'];

const at = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => { const { renderer } = (window as any).__app, s = renderer.viewport.gridToScreen({ x, y }), r = renderer.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
async function hover(page: Page, x: number, y: number) { const p = await at(page, x, y); await page.mouse.move(p.x, p.y, { steps: 4 }); }
async function drag(page: Page, from: [number, number], to: [number, number]) {
  await hover(page, ...from); await page.mouse.down();
  await hover(page, ...to); await page.mouse.up();
}
const doubleClick = async (page: Page, x: number, y: number) => { const p = await at(page, x, y); await page.mouse.dblclick(p.x, p.y); };
/** Picks all rooms of the open map, with what is in them, as a box round the house does. */
const pickHouse = async (page: Page) => { await page.locator('[data-tool="select"]').click(); await drag(page, [8.4, 6.4], [21.3, 13.3]); };
const go = async (page: Page, name: string) => { await page.locator('nav.floors-list .floor-row', { hasText: name }).click(); await expect(openFloor(page)).toHaveText(name); };
const openFloor = (page: Page) => page.locator('nav.floors-list [aria-current]');
const notice = (page: Page) => page.locator('.map-notice .notice-text');
const offer = (page: Page) => page.locator('.map-notice [data-notice-button]');
const tick = (page: Page) => page.locator('aside.properties [data-all-floors]');
const hint = (page: Page) => page.locator('aside.properties [data-goes-along]');

/** The box round the squares with a room on each floor, highest first: left, top, right and bottom; null without rooms. */
const boxes = (page: Page): Promise<(number[] | null)[]> => page.evaluate(() => {
  const { session } = (window as any).__shell.actions;
  return session.floorDocs().map((d: any) => {
    const on = [...(d.rooms?.ids ?? [])].flatMap((n: number, i: number) => (n ? [[i % d.width, Math.floor(i / d.width)]] : []));
    if (!on.length) return null;
    const xs = on.map((p) => p[0]), ys = on.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1];
  });
});
const moved = (all: (number[] | null)[], x: number, y: number) => all.map((b) => b && [b[0] + x, b[1] + y, b[2] + x, b[3] + y]);
/** Everything on these floors but the paint, as text. */
const contents = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__shell.actions.session.floorDocs().map((d: any) => JSON.stringify([d.objects, d.walls, d.lights, [...d.rooms.ids], [...(d.rooms.roofs ?? [])], d.notes, d.names])));
const START = [[9, 7, 17, 13], [9, 7, 21, 13], [15, 8, 21, 13]];

test('the panel says which floors go along, once all rooms are picked, and remembers the choice', async ({ page }) => {
  await inn(page);
  await page.locator('[data-tool="select"]').click();
  await doubleClick(page, 14.5, 10.6);
  await expect(page.locator('aside.properties h2', { hasText: 'Room' })).toBeVisible();
  await expect(tick(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await pickHouse(page);
  await expect(tick(page)).toBeChecked();
  await expect(hint(page)).toHaveText('Upper floor and Cellar go along, but the cave on Cellar stays.');
  const y = (l: ReturnType<typeof tick>) => l.boundingBox().then((b) => b!.y);
  expect(await y(hint(page))).toBeGreaterThan(await y(tick(page)));
  expect(await y(page.locator('aside.properties [data-action="save-room"]'))).toBeGreaterThan(await y(hint(page)));

  await tick(page).click();
  await expect(tick(page)).not.toBeChecked();
  await expect(hint(page)).toHaveCount(0);
  await drag(page, [16, 13], [18, 13]);
  expect(await boxes(page)).toEqual([START[0], [11, 7, 23, 13], START[2]]);
  await settingsSaved(page);
  await page.reload();
  await inn(page);
  await pickHouse(page);
  await expect(tick(page)).not.toBeChecked();
});

test('a drag takes all floors, and one Undo from any of them brings all back; what lies beneath and the guide follow at once', async ({ page }) => {
  await inn(page);
  const before = await contents(page);
  await pickHouse(page);
  await drag(page, [16, 13], [18, 14]);
  const there = moved(START, 2, 1);
  expect(await boxes(page)).toEqual(there);
  await expect(tick(page)).toBeChecked();
  for (const name of LEVELS) {
    await go(page, name);
    await page.keyboard.press('Control+z');
    expect(await contents(page), `Undo on ${name}`).toEqual(before);
    await page.keyboard.press('Control+y');
    expect(await boxes(page), `Redo on ${name}`).toEqual(there);
  }

  /** Where the guide's walls begin, in squares, and how often what lies beneath was drawn. */
  const around = () => page.evaluate(() => {
    const { renderer } = (window as any).__app, at: number[] = Array.from(renderer.guide.children[0].geometry.getAttribute('aPosition').buffer.data);
    return { x: Math.round(Math.min(...at.filter((_, i) => i % 2 === 0)) * 2) / 2, below: renderer.below ? [...renderer.below.doc.rooms.ids].findIndex((n: number) => n) % renderer.below.doc.width : null, drawn: renderer.beneath.drawn.whole };
  });
  const rest = async () => { await page.evaluate(() => (window as any).__app.renderer.settled()); await frames(page, 5); };
  await go(page, 'Upper floor');
  await rest();
  const shown = await around();
  expect(shown.below).toBe(11);
  await page.keyboard.press('Control+z');
  await rest();
  const undone = await around();
  expect([undone.below, undone.x - shown.x]).toEqual([9, -2]);
  expect(undone.drawn).toBeGreaterThan(shown.drawn);
  await pickHouse(page);
  await drag(page, [9, 11.5], [10, 11.5]);
  await rest();
  const last = await around();
  expect([await boxes(page), last.below, last.x - undone.x]).toEqual([moved(START, 1, 0), 10, 1]);
  expect(last.drawn).toBeGreaterThan(undone.drawn);
});

test('R, Shift+R, F, the buttons and a turn in the middle of a drag turn all floors about one point', async ({ page }) => {
  await inn(page);
  const before = await contents(page);
  /** Stairs lie over each other, so the floors still fit. */
  const fits = () => page.evaluate(() => {
    const [up, ground, cellar] = (window as any).__shell.actions.session.floorDocs(), pos = (d: any, asset: string) => { const { x, y } = d.objects.find((o: any) => o.asset === `starter:${asset}`).pos; return [x, y].map((v: number) => Math.round(v * 1e6) / 1e6); };
    return [pos(up, 'stairs-down'), pos(ground, 'stairs-up'), pos(ground, 'trapdoor'), pos(cellar, 'stairs-up')];
  });
  const button = (way: string) => () => page.locator(`aside.properties [data-turn="${way}"]`).click();
  const ways: [string, () => Promise<unknown>][] = [
    ['R', () => page.keyboard.press('r')], ['Shift+R', () => page.keyboard.press('Shift+R')], ['F', () => page.keyboard.press('f')],
    ['Turn left', button('left')], ['Turn right', button('right')], ['Mirror', button('mirror')],
    ['R in a drag', async () => {
      await hover(page, 16, 13); await page.mouse.down();
      await hover(page, 14, 13);
      await page.keyboard.press('r');
      await hover(page, 13, 13);
      expect(await contents(page)).toEqual(before);
      await page.mouse.up();
    }],
  ];
  for (const [name, turn] of ways) {
    await pickHouse(page);
    await turn();
    const now = await contents(page), [a, b, c, d] = await fits();
    now.forEach((x, i) => expect(x, `${name}, ${LEVELS[i]}`).not.toBe(before[i]));
    expect([b, d], name).toEqual([a, c]);
    await page.keyboard.press('Control+z');
    expect(await contents(page), `${name}, undone`).toEqual(before);
    await page.keyboard.press('Escape');
  }
});

test('the outline stops where another floor would leave its map', async ({ page }) => {
  await building(page, "return [new MapBuilder('H, upper floor', 24, 16, 'solid-rock').room(9, 7, 16, 12).doc, new MapBuilder('H', 30, 16, 'grass').room(9, 7, 16, 12).doc];", 1);
  await pickHouse(page);
  await hover(page, 12.5, 13); await page.mouse.down();
  await hover(page, 28, 13);
  expect(await page.evaluate(() => (window as any).__app.tools.select.carry.d)).toEqual({ x: 7, y: 0 });
  await page.mouse.up();
  expect(await boxes(page)).toEqual([[16, 7, 24, 13], [16, 7, 24, 13]]);
});

test('a locked layer upstairs: nothing moves on any floor, and the message names layer and floor', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => { (window as any).__shell.actions.session.floorDocs()[0].layers.find((l: any) => l.kind === 'walls').locked = true; });
  const before = await contents(page);
  await pickHouse(page);
  for (const move of [() => drag(page, [16, 13], [18, 13]), () => page.keyboard.press('r')]) {
    await move();
    await expect(notice(page)).toHaveText('Walls is locked on Upper floor');
    expect(await contents(page)).toEqual(before);
    await page.evaluate(() => (window as any).__app.endNotice());
  }
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
});

test('what was done since on another floor has to be undone first, and a button goes there', async ({ page }) => {
  await inn(page);
  await pickHouse(page);
  await drag(page, [16, 13], [18, 13]);
  await go(page, 'Upper floor');
  // The stool, 16.5, 8.5 before.
  await drag(page, [18.5, 8.5], [17.5, 9.5]);
  await go(page, 'Ground floor');
  const there = await contents(page);
  await page.keyboard.press('Control+z');
  await expect(notice(page)).toHaveText('First undo what you did since on Upper floor');
  expect(await contents(page)).toEqual(there);
  await offer(page).click();
  await expect(openFloor(page)).toHaveText('Upper floor');
  await expect(page.locator('.map-notice')).not.toHaveClass(/shown/);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await boxes(page)).toEqual(START);

  // The other way: something from before the move, undone upstairs, has to be redone first.
  await drag(page, [16.5, 8.5], [15.5, 9.4]);
  await go(page, 'Ground floor');
  await pickHouse(page);
  await drag(page, [16, 13], [18, 13]);
  await page.keyboard.press('Control+z');
  await go(page, 'Upper floor');
  await page.keyboard.press('Control+z');
  await go(page, 'Ground floor');
  await page.keyboard.press('Control+y');
  await expect(notice(page)).toHaveText('First redo what you did since on Upper floor');
  await expect(offer(page)).toHaveText('Go there');
  await offer(page).click();
  await expect(openFloor(page)).toHaveText('Upper floor');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  expect(await boxes(page)).toEqual(moved(START, 2, 0));
});

test('Delete takes the open floor of the house only, and offers the others, as one step', async ({ page }) => {
  await inn(page);
  const before = await contents(page), SAID = 'Its other floors are still there';
  for (const how of ['key', 'button'] as const) {
    await pickHouse(page);
    if (how === 'key') await page.keyboard.press('Delete');
    else await page.locator('aside.properties [data-action="delete-selection"]').click();
    expect(await boxes(page)).toEqual([START[0], null, START[2]]);
    await expect(notice(page)).toHaveText(SAID);
    await expect(offer(page)).toHaveText('Delete them too');
    await offer(page).click();
    expect(await boxes(page)).toEqual([null, null, null]);
    await go(page, how === 'key' ? 'Cellar' : 'Ground floor');
    await page.keyboard.press('Control+z');
    expect(await contents(page)).toEqual(before);
    expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
    await go(page, 'Ground floor');
  }
  // Undo gives back what was picked.
  await pickHouse(page);
  const picked = await page.evaluate(() => (window as any).__app.selected().length);
  await page.keyboard.press('Delete');
  await offer(page).click();
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => (window as any).__app.selected().length)).toBe(picked);

  // It ends with anything else that is done, on this floor or another.
  const since: (() => Promise<unknown>)[] = [
    () => page.keyboard.press('Control+z'),
    () => page.evaluate(() => { const { session } = (window as any).__shell.actions; session.applyTo(session.building()[0].id, { label: 'x', do() {}, undo() {} }); }),
    () => go(page, 'Cellar'),
  ];
  for (const act of since) {
    if (!(await boxes(page))[1]) await page.keyboard.press('Control+z');
    await pickHouse(page);
    await page.keyboard.press('Delete');
    await expect(offer(page)).toBeVisible();
    await act();
    await expect(offer(page)).toBeHidden();
    expect((await boxes(page))[0]).toEqual(START[0]);
  }
  await go(page, 'Ground floor');
  await page.keyboard.press('Control+z');

  // Not without the tick, nor for one room.
  await pickHouse(page);
  await tick(page).click();
  await page.keyboard.press('Delete');
  expect((await boxes(page))[1]).toBeNull();
  await expect(notice(page)).not.toHaveText(SAID);
});

test('a layer locked upstairs keeps the others, and the first Delete stays one step', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => { (window as any).__shell.actions.session.floorDocs()[0].layers.find((l: any) => l.kind === 'walls').locked = true; });
  await pickHouse(page);
  await page.keyboard.press('Delete');
  await offer(page).click();
  await expect(notice(page)).toHaveText('Walls is locked on Upper floor');
  expect(await boxes(page)).toEqual([START[0], null, START[2]]);
  await page.keyboard.press('Control+z');
  expect(await boxes(page)).toEqual(START);
});

/** The maps of the project, in their order, each with where its rooms begin and its things and walls as text. */
const allMaps = (page: Page): Promise<{ left: number; all: string }[]> => page.evaluate(() => {
  const { session } = (window as any).__shell.actions;
  return session.maps.map((m: any) => { const d = session.mapDoc(m.id); return { left: [...d.rooms.ids].reduce((x, n, i) => (n ? Math.min(x, i % d.width) : x), Infinity), all: JSON.stringify([d.objects, d.walls, d.lights]) }; });
});
/** Opens the map at this place in the list and picks all that is on it. */
const pickAllOn = async (page: Page, n: number) => {
  await page.evaluate((n) => { const { session } = (window as any).__shell.actions; session.switchTo(session.maps[n].id); }, n);
  await frames(page);
  await page.keyboard.press('Control+a');
};

test('two houses with the same ids in one project: each takes its own floors along', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => {
    const w = window as any, t = w.__templates.TEMPLATES.find((x: any) => x.id === 'crossing-inn'), { above, below } = t.others();
    w.__shell.actions.session.addBuilding([...above, t.build(), ...below], 1);
  });
  const before = await allMaps(page);
  expect(before.slice(3)).toEqual(before.slice(0, 3));
  await pickAllOn(page, 1);
  await expect(tick(page)).toBeVisible();
  await pickAllOn(page, 4);
  await drag(page, [16, 13], [17, 13]);
  const now = await allMaps(page);
  expect(now.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(now.slice(3).map((m) => m.left)).toEqual(before.slice(3).map((m) => m.left + 1));
});

test('a copy of a floor is a map of its own: nothing goes along with it, and all does with the floor', async ({ page }) => {
  await inn(page);
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.duplicateMap(session.activeId); });
  const before = await allMaps(page);
  await pickAllOn(page, 1);
  await expect(tick(page)).toBeVisible();
  await pickAllOn(page, 3);
  await expect(page.locator('aside.properties [data-action="save-room"]')).toBeVisible();
  await expect(tick(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await drag(page, [16, 13], [17, 13]);
  const now = await allMaps(page);
  expect(now.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(now[3].left).toBe(before[3].left + 1);
  await page.keyboard.press('Control+z');

  await pickAllOn(page, 3);
  await pickAllOn(page, 1);
  await expect(tick(page)).toBeVisible();
  await drag(page, [16, 13], [17, 13]);
  const then = await allMaps(page);
  expect(then.map((m) => m.left)).toEqual(before.map((m, i) => m.left + (i < 3 ? 1 : 0)));
  expect(then[3]).toEqual(before[3]);
});

/** Two floors that are the same, down to the ids. */
const twins = (page: Page) => building(page, "return ['H, upper floor', 'H'].map((name) => new MapBuilder(name, 24, 16, 'solid-rock').room(9, 7, 16, 12).doc);", 1);

test('floors of one house with the same ids are not taken for each other', async ({ page }) => {
  await twins(page);
  const before = await contents(page);
  expect(before[0]).toBe(before[1]);
  await page.keyboard.press('Control+a');
  await go(page, 'Upper floor');
  await page.keyboard.press('Control+a');
  await expect(hint(page)).toHaveText('Ground floor goes along.');
  await page.keyboard.press('Delete');
  await offer(page).click();
  expect(await boxes(page)).toEqual([null, null]);
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);
});

test('when the other floors can\'t be deleted after all, the first Delete stays, and the message says so', async ({ page }) => {
  await twins(page);
  const before = await contents(page);
  await pickHouse(page);
  await page.keyboard.press('Delete');
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.applyShared = () => { throw new Error('test'); }; });
  await offer(page).click();
  await expect(notice(page)).toHaveText('The other floors could not be deleted');
  expect(await boxes(page)).toEqual([[9, 7, 17, 13], null]);
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);
});

test("a room's side, its floor, its roof and its walls change on the open floor only", async ({ page }) => {
  await inn(page);
  const [up, , cellar] = await contents(page);
  await pickHouse(page);
  await page.selectOption('[data-room-floor-now]', 'starter:sand');
  await page.selectOption('[data-room-roof-now]', 'slate');
  await page.locator('aside.properties [data-wall-style="rough"]').click();
  await page.keyboard.press('Escape');
  await doubleClick(page, 18.6, 11.6);
  await drag(page, [21, 11.5], [22, 11.5]);
  const now = await contents(page);
  expect([now[0], now[2]]).toEqual([up, cellar]);
  expect(await boxes(page)).toEqual([START[0], [9, 7, 22, 13], START[2]]);
  expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [doc.layers[0].ground.slots.includes('starter:sand'), doc.walls.some((w: any) => w.style === 'rough')]; })).toEqual([true, true]);
});

test('a temple: its terrace of boards moves with it, and the dungeon that runs on stays', async ({ page }) => {
  await building(page, `
    return [new MapBuilder('T, upper floor', 24, 16, 'solid-rock').paint(11, 8, 16, 12, 'wood-planks').doc, new MapBuilder('T', 24, 16, 'grass').room(9, 7, 18, 12).doc,
      new MapBuilder('T, cellar', 24, 16, 'cave-rock').room(11, 7, 20, 12).doc, new MapBuilder('T, lower cellar', 24, 16, 'cave-rock').room(19, 7, 23, 12).doc];`, 1);
  /** The first square of the terrace with boards, from its left. */
  const terrace = () => page.evaluate(() => {
    const d = (window as any).__shell.actions.session.floorDocs()[0], [w] = d.layers[0].ground.weights, n = d.width * 16;
    for (let x = 0; x < d.width; x++) if (w[((10 * 16 + 8) * n + x * 16 + 8) * 4] < 128) return x;
    return -1;
  });
  expect(await terrace()).toBe(11);
  await pickHouse(page);
  await expect(hint(page)).toHaveText('Upper floor and Cellar go along. Lower cellar stays: most of it lies elsewhere.');
  await drag(page, [13.5, 13], [11.5, 13]);
  expect(await terrace()).toBe(9);
  expect(await boxes(page)).toEqual([null, [7, 7, 17, 13], [9, 7, 19, 13], [19, 7, 24, 13]]);
});

/** An upper floor of one room beside a painted terrace with a crate on it, over a ground floor. */
const TERRACE = `const up = new MapBuilder('T, upper floor', 24, 16, 'solid-rock').room(9, 7, 12, 12).paint(13, 7, 18, 12, 'wood-planks').obj('crate', 16.5, 9.5).doc;
  return [up, new MapBuilder('T', 24, 16, 'grass').room(8, 6, 19, 13).doc];`;
/** How many squares have boards on them upstairs, and how many things and walls lie there. */
const upstairs = (page: Page) => page.evaluate(() => {
  const d = (window as any).__shell.actions.session.floorDocs()[0], [w] = d.layers[0].ground.weights, n = d.width * 16;
  let boards = 0;
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) if (w[((y * 16 + 8) * n + x * 16 + 8) * 4] < 128) boards++;
  return [boards, d.objects.length, d.walls.length];
});

const SPOTS: [number, number][] = [[14.5, 8.5], [15.5, 11.5], [18.3, 9.7]];

test('"Delete them too" leaves the same of a house, whichever floor it was deleted on', async ({ page }) => {
  await building(page, TERRACE, 1);
  const before = await contents(page), start = await upstairs(page);
  expect(start[0]).toBeGreaterThan(30);
  for (const name of ['Ground floor', 'Upper floor']) {
    await go(page, name);
    const boards = await pixelsAtGrid(page, SPOTS);
    await page.locator('[data-tool="select"]').click();
    await drag(page, [7.4, 5.4], [20.6, 14.6]);
    await page.keyboard.press('Delete');
    await offer(page).click();
    expect(await upstairs(page), name).toEqual([0, 0, 0]);
    expect(await boxes(page), name).toEqual([null, null]);
    if (name === 'Upper floor') {
      // The boards are gone from the screen too: drawing all ground anew changes nothing.
      const seen = await pixelsAtGrid(page, SPOTS);
      expect(seen).not.toEqual(boards);
      await page.evaluate(() => (window as any).__app.renderer.markGroundDirty());
      expect(await pixelsAtGrid(page, SPOTS)).toEqual(seen);
    }
    await page.keyboard.press('Control+z');
    expect([await contents(page), await upstairs(page)], name).toEqual([before, start]);
    expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
  }
});

test('a house whose other floors all stay: the panel says so, without a tick box', async ({ page }) => {
  await building(page, "return [new MapBuilder('H', 24, 16, 'grass').room(9, 7, 12, 10).doc, new MapBuilder('H, cellar', 24, 16, 'cave-rock').room(12, 7, 22, 14).doc];", 0);
  await pickHouse(page);
  await expect(hint(page)).toHaveText('Cellar stays: most of it lies elsewhere.');
  await expect(tick(page)).toHaveCount(0);
});

test('Undo, Page Up and Delete in the middle of a drag leave all floors as one', async ({ page }) => {
  await inn(page);
  const before = await contents(page), hold = async () => {
    await pickHouse(page);
    await hover(page, 16, 13); await page.mouse.down();
    await hover(page, 18, 14);
  };
  await hold();
  await page.keyboard.press('Delete');
  expect(await contents(page)).toEqual(before);
  await page.mouse.up();
  expect(await boxes(page)).toEqual(moved(START, 2, 1));
  await page.keyboard.press('Control+z');

  await hold();
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);
  await page.mouse.up();
  expect(await contents(page)).toEqual(before);

  await hold();
  await page.keyboard.press('PageUp');
  await expect(openFloor(page)).toHaveText('Upper floor');
  await page.mouse.up();
  expect(await boxes(page)).toEqual(moved(START, 2, 1));
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);
});

test('a message that offers something goes when that is gone: the floor to go to, or the whole project', async ({ page }) => {
  await inn(page);
  await pickHouse(page);
  await drag(page, [16, 13], [18, 13]);
  await go(page, 'Upper floor');
  await drag(page, [18.5, 8.5], [17.5, 9.5]);
  await go(page, 'Ground floor');
  await page.keyboard.press('Control+z');
  await expect(offer(page)).toHaveText('Go there');
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.deleteMap(session.building()[0].id); });
  await expect(offer(page)).toBeHidden();

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluate(() => { const app = (window as any).__app, { session } = (window as any).__shell.actions; app.selectAll(); session.markSaved(null); });
  await page.keyboard.press('Delete');
  await expect(offer(page)).toHaveText('Delete them too');
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.markSaved(null); return (window as any).__shell.actions.closeProject(); });
  await expect(page.locator('.start-screen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('what goes along is worked out once more for a whole drag, when the house has landed', async ({ page }) => {
  await inn(page);
  await pickHouse(page);
  await page.evaluate(() => {
    const w = window as any;
    let now = w.__app.found;
    w.__found = 0;
    Object.defineProperty(w.__app, 'found', { get: () => now, set: (f) => { now = f; w.__found++; } });
  });
  await drag(page, [16, 13], [18, 13]);
  expect(await boxes(page)).toEqual(moved(START, 2, 0));
  await expect(tick(page)).toBeChecked();
  expect(await page.evaluate(() => (window as any).__found)).toBe(1);
});
