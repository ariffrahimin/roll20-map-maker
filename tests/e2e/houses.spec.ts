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
const contents = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__shell.actions.session.floorDocs().map((d: any) => JSON.stringify([d.objects, d.walls, d.lights, [...(d.rooms?.ids ?? [])], [...(d.rooms?.roofs ?? [])], d.notes, d.names])));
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

/** A small house of three floors at the left of a wide building, with stairs that match and a note upstairs. */
const cottage = (page: Page) => building(page, `
  const up = new MapBuilder('H, upper floor', 30, 16, 'solid-rock').room(3, 4, 6, 7).obj('stairs-down', 4, 5, 180).paint(7, 5, 8, 6, 'wood-planks').doc;
  up.notes = { items: [{ id: 'n', number: 4, title: 'Trap', text: '', pos: { x: 5.5, y: 6.5 } }] };
  return [up, new MapBuilder('H', 30, 16, 'grass').room(2, 3, 8, 8).obj('stairs-up', 4, 5).obj('trapdoor', 5.5, 7.5).doc,
    new MapBuilder('H, cellar', 30, 16, 'cave-rock').fillRock().room(4, 5, 7, 8).obj('stairs-up', 5.5, 7.5).doc];`, 1);
const pickCottage = async (page: Page) => { await page.locator('[data-tool="select"]').click(); await drag(page, [1.4, 2.4], [9.5, 9.5]); };
/** The house as the cottage has it: the box of its one room on each floor, highest first. */
const COTTAGE = [[3, 4, 7, 8], [2, 3, 9, 9], [4, 5, 8, 9]];
/** The box of each room, by floor, from left to right. */
const rooms = (page: Page): Promise<number[][][]> => page.evaluate(() => {
  const { session } = (window as any).__shell.actions, docs = session.floorDocs();
  return (docs.length ? docs : [(window as any).__app.doc]).map((d: any) => {
    const by = new Map<number, number[]>();
    (d.rooms?.ids ?? []).forEach((n: number, i: number) => {
      if (!n) return;
      const x = i % d.width, y = Math.floor(i / d.width), b = by.get(n) ?? [x, y, x + 1, y + 1];
      by.set(n, [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x + 1), Math.max(b[3], y + 1)]);
    });
    return [...by.values()].sort((a, b) => a[0] - b[0]);
  });
});
/** Where the newest of these things is on each floor, highest first. */
const lastOf = (page: Page, ...assets: (string | null)[]): Promise<(number[] | null)[]> => page.evaluate((assets) => {
  const docs = (window as any).__shell.actions.session.floorDocs();
  return assets.map((a, i) => { const o = a && docs[i].objects.filter((o: any) => o.asset === `starter:${a}`).pop(); return o ? [o.pos.x, o.pos.y].map((v) => Math.round(v * 1e6) / 1e6) : null; });
}, assets);
/** Sets down what is in the hand, with the pointer here. */
const setDown = async (page: Page, x: number, y: number) => { await hover(page, x, y); await page.mouse.down(); await page.mouse.up(); };
const inHand = (page: Page): Promise<boolean> => page.evaluate(() => !!(window as any).__app.tools.select.setDown);
const maps = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__shell.actions.session.maps.map((m: any) => m.name));
/** Adds these maps to the project: one is an ordinary map, several are a building with its ground floor at `open`, which is opened. */
const more = async (page: Page, make: string, open = 0) => {
  await page.evaluate(([make, open]) => {
    const w = window as any, docs = new Function('MapBuilder', make as string)(w.__templates.MapBuilder), { session } = w.__shell.actions;
    if (docs.length > 1) session.addBuilding(docs, open); else session.addMap(docs[0]);
  }, [make, open] as const);
  await frames(page);
};
const VILLAGE = "return [new MapBuilder('Village', 30, 16, 'grass').doc];";

test('a house is copied and duplicated with all its floors, also turned in the hand, each as one step', async ({ page }) => {
  await cottage(page);
  const before = await contents(page);
  const both = (x: number) => COTTAGE.map((b) => [b, [b[0] + x, b[1], b[2] + x, b[3]]]);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  await expect(page.locator('.map-notice')).not.toHaveClass(/shown/);
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  expect(await rooms(page)).toEqual(both(12));
  expect(await inHand(page)).toBe(false);
  await expect(tick(page)).toBeChecked();
  // The copy's note has the next number.
  expect(await page.evaluate(() => (window as any).__shell.actions.session.floorDocs()[0].notes.items.map((n: any) => [n.number, n.pos.x]))).toEqual([[4, 5.5], [5, 17.5]]);
  await go(page, 'Cellar');
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);

  await go(page, 'Ground floor');
  await page.keyboard.press('Control+v');
  await hover(page, 20, 7);
  await page.keyboard.press('r');
  await page.keyboard.press('f');
  await setDown(page, 20, 7);
  const [up, down] = await lastOf(page, 'stairs-down', 'stairs-up', null), [, hatch, cellar] = await lastOf(page, null, 'trapdoor', 'stairs-up');
  expect([up, hatch]).toEqual([down, cellar]);
  expect(up![0]).toBeGreaterThan(12);
  expect((await rooms(page)).map((r) => r.length)).toEqual([2, 2, 2]);
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);

  await pickCottage(page);
  await page.keyboard.press('Control+d');
  expect(await inHand(page)).toBe(true);
  await setDown(page, 17.5, 6);
  expect(await rooms(page)).toEqual(both(12));
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(before);
});

test('without "All its floors", and with only some rooms picked, one floor is copied', async ({ page }) => {
  await inn(page);
  await page.locator('[data-tool="select"]').click();
  await doubleClick(page, 18.6, 11.6);
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => (window as any).__app.clip.others)).toBeUndefined();
  await page.keyboard.press('Escape');
  await pickHouse(page);
  await tick(page).click();
  await page.keyboard.press('Control+c');
  await more(page, VILLAGE);
  await page.keyboard.press('Control+v');
  await setDown(page, 15, 10);
  expect(await maps(page)).toEqual(['The Crossing Inn, upper floor', 'The Crossing Inn', 'The Crossing Inn, cellar', 'Village']);
  await expect(page.locator('.map-notice')).not.toHaveClass(/shown/);
});

test('on a map without floors the missing ones are added in the same step, and Undo takes them away from wherever it is pressed', async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  // What becomes of the original doesn't matter any more.
  await page.keyboard.press('Delete');
  await offer(page).click();
  await more(page, VILLAGE);
  const names = await maps(page), added = [...names.slice(0, 3), 'Village, upper floor', 'Village', 'Village, cellar'];
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  const there = COTTAGE.map((b) => [[b[0] + 12, b[1], b[2] + 12, b[3]]]);
  const isBuilt = async (why: string) => {
    expect(await maps(page), why).toEqual(added);
    expect(await rooms(page), why).toEqual(there);
  };
  const isPlain = async (why: string) => {
    expect(await maps(page), why).toEqual(names);
    expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [doc.name, doc.floor ?? null, doc.objects.length, doc.notes ?? null, doc.rooms?.ids.some((n: number) => n) ?? false]; }), why).toEqual(['Village', null, 0, null, false]);
    await expect(page.locator('nav.floors-list .floor-row')).toHaveCount(0);
  };
  await expect(notice(page)).toHaveText('Added Upper floor and Cellar.');
  await expect(openFloor(page)).toHaveText('Ground floor');
  await isBuilt('pasted');
  expect(await page.evaluate(() => (window as any).__shell.actions.session.floorDocs().map((d: any) => [d.floor.level, !!d.floor.open, !!d.cave?.fill, d.width, d.height]))).toEqual([[1, true, false, 30, 16], [0, false, false, 30, 16], [-1, false, true, 30, 16]]);
  await page.keyboard.press('Control+z');
  await isPlain('Undo on the ground floor');
  await page.keyboard.press('Control+y');
  await isBuilt('Redo');

  for (const name of ['Upper floor', 'Cellar']) {
    await go(page, name);
    await page.keyboard.press('Control+z');
    await isPlain(`Undo on ${name}`);
    await page.keyboard.press('Control+y');
    await isBuilt(`Redo after ${name}`);
  }

  // A note being typed on an added floor is taken back first, and is written nowhere else.
  await go(page, 'Upper floor');
  await page.locator('[data-tool="text"]').click();
  await page.evaluate(() => { const { text } = (window as any).__app.tools; text.kind = 'note'; });
  await setDown(page, 16.5, 5.5);
  await page.keyboard.type('Ghost');
  await page.evaluate(() => (window as any).__app.undo());
  await expect(openFloor(page)).toHaveText('Upper floor');
  await page.evaluate(() => (window as any).__app.undo());
  await isPlain('Undo after a note');
  await page.evaluate(() => { (window as any).__app.redo(); });
  await isBuilt('Redo after a note');
  expect(await page.evaluate(() => JSON.stringify((window as any).__shell.actions.session.floorDocs().map((d: any) => d.notes ?? null)))).not.toContain('Ghost');
});

test('a house set down upstairs or in a cellar goes from there, and only floors that are missing are added', async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  const HILL = "return [new MapBuilder('Hill, upper floor', 30, 16, 'solid-rock').doc, new MapBuilder('Hill', 30, 16, 'grass').doc];";
  const put = COTTAGE.map((b) => [[b[0] + 12, b[1], b[2] + 12, b[3]]]);
  await more(page, HILL, 1);
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  await expect(notice(page)).toHaveText('Added Cellar.');
  expect(await rooms(page)).toEqual(put);
  await page.keyboard.press('Control+z');

  await go(page, 'Upper floor');
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  await expect(notice(page)).toHaveText('Added Second upper floor.');
  expect(await rooms(page)).toEqual(put);
  expect((await maps(page)).slice(3)).toEqual(['Hill, second upper floor', 'Hill, upper floor', 'Hill']);
  await page.keyboard.press('Control+z');

  await more(page, "return [new MapBuilder('Mine', 30, 16, 'grass').doc, new MapBuilder('Mine, cellar', 30, 16, 'cave-rock').doc];");
  await go(page, 'Cellar');
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  await expect(notice(page)).toHaveText('Added Lower cellar.');
  expect(await rooms(page)).toEqual(put);
});

test('a house that is cut is gone from all floors in one step, and pasted it is as if it had been moved', async ({ page }) => {
  await cottage(page);
  /** All floors without ids, and the paint of the open one upstairs. */
  const state = () => page.evaluate(() => {
    const docs = (window as any).__shell.actions.session.floorDocs(), of = (list: any[] | undefined, f: (x: any) => unknown) => (list ?? []).map((x) => JSON.stringify(f(x))).sort();
    const { slots, weights } = docs[0].layers[0].ground, n = docs[0].width * 16, look: string[] = [];
    for (let y = 8; y < docs[0].height * 16; y += 16) for (let x = 8; x < n; x += 16) { const i = (y * n + x) * 4, all = [...weights[0].slice(i, i + 4), ...weights[1].slice(i, i + 4)]; look.push(slots[all.indexOf(Math.max(...all))] ?? 'none'); }
    return [look.join(), ...docs.map((d: any) => [of(d.objects, (o) => [o.asset, o.pos, o.rotation, o.scale]), of(d.notes?.items, (x) => [x.number, x.title, x.pos]), d.walls.length])];
  });
  const before = await contents(page), start = await state();
  await pickCottage(page);
  await drag(page, [5, 9], [17, 10]);
  const asMoved = await state(), there = await rooms(page);
  expect(there).toEqual(COTTAGE.map((b) => [[b[0] + 12, b[1] + 1, b[2] + 12, b[3] + 1]]));
  await page.keyboard.press('Control+z');
  for (const from of ['Ground floor', 'Upper floor', 'Cellar']) {
    await go(page, from);
    await pickCottage(page);
    await page.keyboard.press('Control+x');
    expect(await rooms(page), from).toEqual([[], [], []]);
    expect(await page.evaluate(() => (window as any).__shell.actions.session.floorDocs().map((d: any) => [d.objects.length, d.walls.length, d.notes?.items.length ?? 0])), from).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    expect(((await state())[0] as string).includes('wood'), `${from}: no boards are left upstairs`).toBe(false);
    await page.keyboard.press('Control+v');
    // The middle of what is in the hand.
    await setDown(page, ...({ 'Ground floor': [17.5, 7], 'Upper floor': [17.5, 7], Cellar: [18, 8] } as Record<string, [number, number]>)[from]);
    expect(await rooms(page), from).toEqual(there);
    expect(await state(), from).toEqual(asMoved);
    await page.keyboard.press('Control+z');
    expect(await rooms(page), from).toEqual([[], [], []]);
    await go(page, 'Cellar');
    await page.keyboard.press('Control+z');
    expect(await contents(page), from).toEqual(before);
    expect(await state(), from).toEqual(start);
    await page.keyboard.press('Escape');
  }
});

test('when one floor refuses, nothing is changed or added, and the house stays in the hand', async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  const state = async () => [await contents(page), await maps(page), await page.evaluate(() => [(window as any).__app.doc.layers.length, (window as any).__app.history.canUndo()])];
  const refused = async (why: string) => {
    const before = await state();
    await page.keyboard.press('Control+v');
    await setDown(page, 17.5, 6);
    await expect(notice(page)).toHaveText(why);
    expect(await state(), why).toEqual(before);
    expect(await inHand(page), why).toBe(true);
    await page.keyboard.press('Escape');
  };
  const other = (size = '30, 16') => more(page, `return [new MapBuilder('Hill, upper floor', ${size}, 'solid-rock').doc, new MapBuilder('Hill', 30, 16, 'grass').doc];`, 1);
  await other();
  // No object layer on the open floor either: none is added for a paste that doesn't happen.
  await page.evaluate(() => {
    const { session } = (window as any).__shell.actions, [up, ground] = session.floorDocs();
    up.layers.find((l: any) => l.kind === 'walls').locked = true;
    ground.layers = ground.layers.filter((l: any) => l.kind !== 'objects');
  });
  await refused('Walls is locked on Upper floor');
  await other('12, 16');
  await refused('There is no room for this on Upper floor');
  await other();
  await page.evaluate(() => { const { session } = (window as any).__shell.actions, e = session.entries.find((x: any) => x.id === session.building()[0].id); Object.assign(e, { floor: e.doc.floor, raw: {}, problem: 'It is broken.', doc: null, history: null }); });
  await refused("Upper floor can't be opened");

  // Cutting is all or nothing, too.
  await go(page, 'Ground floor');
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.switchTo(session.maps[1].id); session.floorDocs()[2].layers.find((l: any) => l.kind === 'walls').locked = true; });
  await frames(page);
  const before = await state();
  await pickCottage(page);
  await page.keyboard.press('Control+x');
  await expect(notice(page)).toHaveText('Walls is locked on Cellar');
  expect(await state()).toEqual(before);
});

/** The open map's layers, the selected one, where the next object would go, and how many things lie on no layer. */
const layersNow = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app, { doc } = app, ids = doc.layers.map((l: any) => l.id);
  return { ids, selected: app.layerId, next: app.layerTarget('objects')?.id ?? null, lost: doc.objects.filter((o: any) => !ids.includes(o.layer)).length };
});

for (const gm of [false, true]) test(`a layer for objects that the open floor lacks${gm ? ", while the GM's is chosen," : ''} comes with the house and goes with one Undo`, async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  await more(page, `const bare = (name, ground) => { const d = new MapBuilder(name, 30, 16, ground).doc; d.layers = d.layers.filter((l) => l.kind !== 'objects'); return d; }, hill = bare('Hill', 'grass');
    if (${gm}) hill.layers.push({ id: 'secrets', kind: 'objects', name: 'Secrets', gm: true });
    return [bare('Hill, upper floor', 'solid-rock'), hill];`, 1);
  if (gm) await page.evaluate(() => (window as any).__app.selectLayer('secrets'));
  const before = await contents(page), was = await layersNow(page), now = { ids: expect.arrayContaining([...was.ids, 'objects']), selected: 'objects', next: 'objects', lost: 0 };
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  expect(await layersNow(page)).toEqual(now);
  await page.keyboard.press('Control+z');
  const undone = await layersNow(page);
  expect([undone.ids, undone.next, was.ids.includes(undone.selected)]).toEqual([was.ids, null, true]);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo())).toBe(false);
  expect(await contents(page)).toEqual(before);

  await page.keyboard.press('Control+y');
  const again = await layersNow(page);
  expect([again.ids.includes('objects'), again.next, again.lost]).toEqual([true, 'objects', 0]);
  await go(page, 'Upper floor');
  await page.keyboard.press('Control+z');
  await go(page, 'Ground floor');
  expect((await layersNow(page)).ids).toEqual(was.ids);
  expect(await contents(page)).toEqual(before);
});

test('with one floor alone, a layer for objects that the map lacks stays a step of its own', async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await tick(page).click();
  await page.keyboard.press('Control+c');
  await more(page, "const d = new MapBuilder('Hill', 30, 16, 'grass').doc; d.layers = d.layers.filter((l) => l.kind !== 'objects'); return [d];");
  const was = await layersNow(page);
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  await page.keyboard.press('Control+z');
  expect([await rooms(page), (await layersNow(page)).ids.includes('objects')]).toEqual([[[]], true]);
  await page.keyboard.press('Control+z');
  expect((await layersNow(page)).ids).toEqual(was.ids);
});

test('what lies on a hidden layer is left out, and the message names layer and floor', async ({ page }) => {
  await cottage(page);
  await page.evaluate(() => { (window as any).__shell.actions.session.floorDocs()[0].layers.find((l: any) => l.kind === 'objects').hidden = true; });
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  await expect(notice(page)).toHaveText('Copied. What is on Objects was left out on Upper floor.');
  await page.keyboard.press('Control+d');
  await expect(notice(page)).toHaveText('What is on Objects was left out on Upper floor.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+x');
  await expect(notice(page)).toHaveText('Cut. What is on Objects was left out on Upper floor.');
});

/** The stairs that lead to another floor, with those that lead back at the same place. */
const stairsMatch = (page: Page) => page.evaluate(() => {
  const docs = (window as any).__shell.actions.session.floorDocs(), up = ['stairs-up', 'ladder-up'], down = ['stairs-down', 'trapdoor'];
  const at = (d: any, kinds: string[]) => d.objects.filter((o: any) => kinds.some((k) => o.asset === `starter:${k}`)).map((o: any) => `${o.pos.x.toFixed(3)},${o.pos.y.toFixed(3)}`).sort();
  return docs.slice(1).map((d: any, i: number) => [at(d, up), at(docs[i], down)]);
});

test('the ready-made inn is set down on a new map with its three floors, as one step', async ({ page }) => {
  await openApp(page);
  const [name] = await maps(page);
  await page.click('aside.library [data-tab-button="saved"]');
  await page.locator('.room-tile', { hasText: 'Crossing Inn' }).click();
  await expect.poll(() => inHand(page)).toBe(true);
  await hover(page, 12, 8);
  await page.keyboard.press('r');
  await setDown(page, 12, 8);
  await expect(notice(page)).toHaveText('Added Upper floor and Cellar.');
  expect(await maps(page)).toEqual([`${name}, upper floor`, name, `${name}, cellar`]);
  const pairs = await stairsMatch(page);
  expect(pairs).toHaveLength(2);
  for (const [up, down] of pairs) { expect(up).toHaveLength(1); expect(up).toEqual(down); }
  expect((await rooms(page)).every((r) => r.length > 0)).toBe(true);
  await go(page, 'Upper floor');
  await page.keyboard.press('Control+z');
  expect(await maps(page)).toEqual([name]);
  expect(await page.evaluate(() => { const { doc, history } = (window as any).__app; return [doc.objects.length, doc.walls.length, doc.floor ?? null, history.canUndo()]; })).toEqual([0, 0, null, false]);
});

test("the open floor of a house looks as it was copied, whatever layers the map has", async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  await more(page, `const doc = new MapBuilder('Fen', 30, 16, 'grass').doc, over = { id: 'mist', kind: 'paint', name: 'Mist' };
    doc.layers.push(over);
    return [doc];`);
  // Mist lies over the furniture, is painted all over and chosen for painting.
  await page.evaluate(() => {
    const { __app: app } = window as any, { doc } = app, mist = doc.layers.find((l: any) => l.id === 'mist');
    const base = doc.layers[0].ground, [a, b] = base.weights;
    mist.ground = { slots: ['starter:sand', ...Array(7).fill(null)], weights: [new Uint8ClampedArray(a.length), new Uint8ClampedArray(b.length)] };
    for (let i = 0; i < a.length; i += 4) mist.ground.weights[0][i] = 255;
    app.selectLayer('mist');
    app.refresh();
  });
  await page.keyboard.press('Control+v');
  await setDown(page, 17.5, 6);
  const look = () => page.evaluate(() => {
    const { doc } = (window as any).__app, n = doc.width * 16, i = ((6 * 16 + 8) * n + 17 * 16 + 8) * 4, mist = doc.layers.find((l: any) => l.id === 'mist');
    const { slots, weights: [a, b] } = doc.layers[0].ground, all = [...a.slice(i, i + 4), ...b.slice(i, i + 4)];
    return [mist.ground.weights[0][i], slots[all.indexOf(Math.max(...all))] !== 'starter:grass'];
  });
  expect(await look()).toEqual([0, true]);
  // On the screen as well: drawing all ground anew changes nothing.
  const spots: [number, number][] = [[16.5, 5.5], [18.5, 6.5]], seen = await pixelsAtGrid(page, spots);
  await page.evaluate(() => (window as any).__app.renderer.markGroundDirty());
  expect(await pixelsAtGrid(page, spots)).toEqual(seen);
});

test('a house with the same ids as another is pasted beside it and into its building, and the other stays', async ({ page }) => {
  await twins(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const HERE = [[9, 7, 17, 13]], first = await contents(page);
  await more(page, "return ['G, upper floor', 'G'].map((name) => new MapBuilder(name, 40, 16, 'solid-rock').room(9, 7, 16, 12).doc);", 1);
  const beside = await contents(page), all = await allMaps(page);
  expect(all.slice(2)).toEqual(all.slice(0, 2));
  await page.keyboard.press('Control+v');
  await setDown(page, 27, 10);
  expect(await rooms(page)).toEqual([0, 1].map(() => [...HERE, [23, 7, 31, 13]]));
  // No two things of one floor have the same id, and those that were there are as before.
  expect(await page.evaluate(() => (window as any).__shell.actions.session.floorDocs().map((d: any) => new Set(d.walls.map((w: any) => w.id)).size === d.walls.length))).toEqual([true, true]);
  // The copy that is picked now is one house, the old one beside it another.
  await drag(page, [27, 13], [29, 13]);
  expect(await rooms(page)).toEqual([0, 1].map(() => [...HERE, [25, 7, 33, 13]]));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await contents(page)).toEqual(beside);
  await page.evaluate(() => { const { session } = (window as any).__shell.actions; session.switchTo(session.maps[1].id); });
  expect(await contents(page)).toEqual(first);
});

test("a house of one's own is saved with its floors, whatever the tick box says, and taken again in a new project", async ({ page }) => {
  await cottage(page);
  await pickCottage(page);
  await page.keyboard.press('Control+c');
  await tick(page).click();
  const save = page.locator('aside.properties [data-action="save-room"]'), which = page.locator('dialog[open] [data-floors] button');
  await save.click();
  await expect(which).toHaveText(['All 3 floors', 'Only this one']);
  await expect(which.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await which.nth(0).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
  await expect(notice(page)).toHaveText('House is saved in the Library');
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  await frames(page);
  const [name] = await maps(page);
  // What was copied is forgotten with the old project.
  await page.keyboard.press('Control+v');
  expect([await inHand(page), await maps(page), await rooms(page)]).toEqual([false, [name], [[]]]);
  await page.click('aside.library [data-tab-button="saved"]');
  await page.locator('.room-tile', { hasText: 'House' }).first().click();
  await expect.poll(() => inHand(page)).toBe(true);
  await setDown(page, 12, 8);
  await expect(notice(page)).toHaveText('Added Upper floor and Cellar.');
  const there = await rooms(page), [x, y] = [there[1][0][0] - 2, there[1][0][1] - 3];
  expect(there).toEqual(COTTAGE.map((b) => [[b[0] + x, b[1] + y, b[2] + x, b[3] + y]]));
  for (const [up, down] of await stairsMatch(page)) { expect(up).toHaveLength(1); expect(up).toEqual(down); }
  expect(await page.evaluate(() => (window as any).__shell.actions.session.floorDocs()[0].notes.items.map((n: any) => [n.number, n.title]))).toEqual([[1, 'Trap']]);
  await page.keyboard.press('Control+z');
  expect(await maps(page)).toEqual([name]);
});
