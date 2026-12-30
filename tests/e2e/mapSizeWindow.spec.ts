import { expect, test, type Page } from '@playwright/test';
import { decodePng, frames, menuAction, openApp, type RGB } from './helpers';

const win = (page: Page) => page.locator('dialog.modal');
const field = (page: Page, name: 'width' | 'height') => win(page).locator(`input[name=${name}]`);
const sides = (page: Page) => win(page).locator('[data-size-change]');
const loss = (page: Page) => win(page).locator('[data-size-loss]');
const note = (page: Page) => win(page).locator('[data-size-note]');
const inPanel = (page: Page) => page.locator('aside.properties [data-action="map-size"]');
const size = (page: Page) => page.evaluate(() => { const d = (window as any).__app.doc; return [d.width, d.height]; });
const canUndo = (page: Page) => page.evaluate(() => (window as any).__app.history.canUndo() as boolean);
const objectsAt = (page: Page) => page.evaluate(() => (window as any).__app.doc.objects.map((o: any) => [o.pos.x, o.pos.y]));

/** Opens the finished map with this id as a project of its own. */
async function openTemplate(page: Page, id: string): Promise<void> {
  await openApp(page);
  await menuAction(page, 'new-project');
  await win(page).locator('[data-value="ok"]').click();
  await win(page).locator(`[data-template="${id}"]`).click();
  await win(page).locator('[data-value="ok"]').click();
  await expect(win(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

/** Puts trees and lights with their middles at these places on the open map, outside its history. */
async function put(page: Page, trees: [number, number][], lights: [number, number][] = []): Promise<void> {
  await page.evaluate(([trees, lights]) => {
    const app = (window as any).__app;
    trees.forEach(([x, y], z) => app.doc.objects.push({ id: `t${z}`, asset: 'starter:tree', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z }));
    lights.forEach(([x, y], i) => app.doc.lights.push({ id: `l${i}`, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1 }));
    app.refresh();
  }, [trees, lights] as const);
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** The picture's pixels: `frame` is where the new map's edge is drawn, `all` everything drawn. */
async function readPicture(page: Page) {
  const { url, theme } = await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return {
      url: document.querySelector<HTMLCanvasElement>('canvas[data-size-picture]')!.toDataURL(),
      theme: ['accent', 'panel', 'field', 'selected', 'line'].map((n) => css.getPropertyValue(`--${n}`).trim()),
    };
  });
  const png = decodePng(Buffer.from(url.split(',')[1], 'base64'));
  const [accent, panel, field, selected, line] = theme.map((c): RGB => ({ r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16) }));
  const at = (x: number, y: number) => { const i = (y * png.width + x) * 4; return { r: png.data[i], g: png.data[i + 1], b: png.data[i + 2], a: png.data[i + 3] }; };
  const bounds = (test: (x: number, y: number) => boolean): Box => {
    const b = { x0: png.width, y0: png.height, x1: 0, y1: 0 };
    for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) if (test(x, y)) {
      b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x + 1); b.y1 = Math.max(b.y1, y + 1);
    }
    return b;
  };
  const mean = (b: Box): RGB => {
    const sum = { r: 0, g: 0, b: 0 }, n = (b.x1 - b.x0) * (b.y1 - b.y0);
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { const c = at(x, y); sum.r += c.r; sum.g += c.g; sum.b += c.b; }
    return { r: sum.r / n, g: sum.g / n, b: sum.b / n };
  };
  return { at, mean, panel, field, selected, line, width: png.width, height: png.height, frame: bounds((x, y) => apart(at(x, y), accent) < 6), all: bounds((x, y) => at(x, y).a === 255) };
}
type Picture = Awaited<ReturnType<typeof readPicture>>;

const apart = (a: RGB, b: RGB) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/** Waits until the map itself is in the picture, in place of the plain squares. */
async function mapDrawn(page: Page): Promise<void> {
  await expect.poll(async () => {
    const p = await readPicture(page);
    return ['selected', 'line'].some((k) => apart(p.at(p.width / 2 + 3, p.height / 2 + 3), p[k as 'selected' | 'line']) < 6);
  }).toBe(false);
}

/** The middle of the kept map, clear of everything near its edges. */
const keptColour = (p: Picture) => {
  const x = (p.frame.x0 + p.frame.x1) >> 1, y = (p.frame.y0 + p.frame.y1) >> 1;
  return p.mean({ x0: x - 20, y0: y - 20, x1: x + 20, y1: y + 20 });
};

/** A strip outside the frame, past its light edge, is at least 6 px wide, and shows the map dimmed and with stripes. */
function expectCut(p: Picture, strip: Box): void {
  expect(strip.x1 - strip.x0).toBeGreaterThanOrEqual(6);
  expect(strip.y1 - strip.y0).toBeGreaterThanOrEqual(6);
  const kept = keptColour(p), light: number[] = [];
  let other = 0;
  for (let y = strip.y0; y < strip.y1; y++) for (let x = strip.x0; x < strip.x1; x++) {
    const c = p.at(x, y);
    if (apart(c, kept) > 30) other++;
    light.push(c.r + c.g + c.b);
  }
  expect(other / light.length, 'share of the strip that looks unlike the kept map').toBeGreaterThan(0.6);
  expect(Math.max(...light) - Math.min(...light), 'the stripes against what is between them').toBeGreaterThan(150);
}
/** The frame's light edge outside its line. */
const EDGE = 2;

/** Opens the window on a blank map of this size. */
async function openSized(page: Page, width: number, height: number): Promise<void> {
  await openApp(page);
  await page.evaluate(([width, height]) => (window as any).__app.changeMapSize({ width, height, keepX: 0, keepY: 0 }), [width, height]);
  await inPanel(page).click();
  await mapDrawn(page);
}

for (const theme of ['light', 'dark'] as const) {
  test(`one square cut from a 100 × 100 map shows on every side (${theme} theme)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openSized(page, 100, 100);
    const cut = async (width: string, height: string, keep: string) => {
      await win(page).getByRole('radio', { name: keep, exact: true }).check();
      await field(page, 'width').fill(width);
      await field(page, 'height').fill(height);
      await win(page).screenshot({ path: test.info().outputPath(`one-${width}x${height}-${keep.replace(' ', '-')}-${theme}.png`) });
      return readPicture(page);
    };
    const right = await cut('99', '100', 'Top left');
    expectCut(right, { ...right.frame, x0: right.frame.x1 + EDGE, x1: right.all.x1 });
    const top = await cut('100', '99', 'Bottom left');
    expectCut(top, { ...top.frame, y0: top.all.y0, y1: top.frame.y0 - EDGE });
    const corner = await cut('99', '99', 'Bottom left');
    expectCut(corner, { ...corner.frame, x0: corner.frame.x1 + EDGE, x1: corner.all.x1 });
    expectCut(corner, { ...corner.frame, y0: corner.all.y0, y1: corner.frame.y0 - EDGE });
    expectCut(corner, { x0: corner.frame.x1 + EDGE, x1: corner.all.x1, y0: corner.all.y0, y1: corner.frame.y0 - EDGE });
    const other = await cut('99', '99', 'Top right');
    expectCut(other, { ...other.frame, x0: other.all.x0, x1: other.frame.x0 - EDGE });
    expectCut(other, { ...other.frame, y0: other.frame.y1 + EDGE, y1: other.all.y1 });
  });
}

test('one square kept of a 100 × 100 map still shows inside its frame', async ({ page }) => {
  await openSized(page, 100, 100);
  await field(page, 'width').fill('1');
  const p = await readPicture(page), x = (p.frame.x0 + p.frame.x1) >> 1, y = (p.frame.y0 + p.frame.y1) >> 1;
  const inside = p.mean({ x0: x - 1, x1: x + 1, y0: y - 20, y1: y + 20 });
  // Green grass, not the frame's red or its light edge.
  expect(inside.g).toBeGreaterThan(inside.r);
  expect(apart(inside, p.panel)).toBeGreaterThan(100);
});

test('one square added to a 99 wide map shows inside the frame', async ({ page }) => {
  await openSized(page, 99, 100);
  await win(page).getByRole('radio', { name: 'Right', exact: true }).check();
  await field(page, 'width').fill('100');
  await win(page).screenshot({ path: test.info().outputPath('one-added.png') });
  const p = await readPicture(page);
  // The longest run of the empty squares' colour from the frame's left side, over some rows (one may lie on a grid line).
  const runs = [0, 1, 2, 3, 4].map((dy) => {
    const y = ((p.frame.y0 + p.frame.y1) >> 1) + dy;
    let n = 0;
    for (let x = p.frame.x0; x < p.frame.x0 + 40; x++) if (apart(p.at(x, y), p.field) < 6) n++;
    return n;
  });
  expect(Math.max(...runs)).toBeGreaterThanOrEqual(6);
});

test('at an ordinary size the cut part is dimmed and the added part is empty squares', async ({ page }) => {
  await openSized(page, 30, 20);
  await field(page, 'width').fill('22');
  await field(page, 'height').fill('25');
  const p = await readPicture(page);
  // 8 squares cut on the right beside the kept 20, 5 added below them.
  const px = (p.frame.y1 - p.frame.y0) / 25;
  expectCut(p, { x0: p.frame.x1 + EDGE, x1: p.all.x1, y0: p.frame.y0 + 4, y1: Math.round(p.frame.y0 + 6 * px) });
  expect((p.all.x1 - p.frame.x1) / px).toBeCloseTo(8, 0);
  const added = p.mean({ x0: p.frame.x0 + 5, x1: p.frame.x0 + 40, y0: Math.round(p.frame.y0 + 21 * px), y1: p.frame.y1 - 5 });
  expect(apart(added, p.field)).toBeLessThan(30);
  expect(apart(added, keptColour(p))).toBeGreaterThan(100);
});

test('has its full width where the browser does not know :has', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      for (let i = sheet.cssRules.length - 1; i >= 0; i--) if (sheet.cssRules[i].cssText.split('{')[0].includes(':has(')) sheet.deleteRule(i);
    }
  });
  await inPanel(page).click();
  const box = await win(page).boundingBox();
  expect(box!.width).toBeGreaterThan(620);
});

test('Enter in the window changes the map and the size in the panel', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  await expect(win(page).locator('h2')).toHaveText('Map size');
  await expect(sides(page)).toHaveText('The size stays as it is.');
  await expect(win(page).getByRole('radio', { name: 'Top left' })).toBeChecked();
  await field(page, 'width').fill('40');
  await field(page, 'height').fill('25');
  await expect(sides(page)).toHaveText('10 squares added on the right, 5 at the bottom.');
  await expect(loss(page)).toHaveText('');
  await expect(note(page)).toHaveText('');
  await field(page, 'height').press('Enter');
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([40, 25]);
  await expect(page.locator('aside.properties')).toContainText('40 × 25 squares');
});

test('Bottom right, from the panel\'s button, adds squares on the left and at the top', async ({ page }) => {
  await openApp(page);
  await put(page, [[2.5, 3.5]]);
  await inPanel(page).click();
  await win(page).getByRole('radio', { name: 'Bottom right' }).check();
  await field(page, 'width').fill('33');
  await field(page, 'height').fill('24');
  await expect(sides(page)).toHaveText('3 squares added on the left, 4 at the top.');
  await win(page).getByRole('button', { name: 'Change size' }).click();
  expect(await size(page)).toEqual([33, 24]);
  expect(await objectsAt(page)).toEqual([[5.5, 7.5]]);
});

test('cutting says what goes, and Undo brings it back in one step', async ({ page }) => {
  await openApp(page);
  await put(page, [[2.5, 3.5], [27.5, 3.5], [28.5, 4.5]], [[29, 10]]);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('25');
  await expect(sides(page)).toHaveText('5 squares cut from the right.');
  await expect(loss(page)).toHaveText('Cuts off 2 objects and 1 light.');
  await win(page).getByRole('radio', { name: 'Top right', exact: true }).check();
  await expect(sides(page)).toHaveText('5 squares cut from the left.');
  await expect(loss(page)).toHaveText('Cuts off 1 object.');
  await win(page).getByRole('radio', { name: 'Top left' }).check();
  await win(page).getByRole('button', { name: 'Change size' }).click();
  expect(await size(page)).toEqual([25, 20]);
  expect(await objectsAt(page)).toEqual([[2.5, 3.5]]);
  await menuAction(page, 'undo');
  expect(await size(page)).toEqual([30, 20]);
  expect(await objectsAt(page)).toEqual([[2.5, 3.5], [27.5, 3.5], [28.5, 4.5]]);
  expect(await canUndo(page)).toBe(false);
  await expect(page.locator('aside.properties')).toContainText('30 × 20 squares');
});

test('cutting says how many names and notes go', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const { doc } = (window as any).__app, at = (x: number) => ({ x, y: 4 });
    doc.names = { items: [{ id: 'mill', pos: at(27), text: 'Mill', letters: 'plain', size: 1, color: '#f7ecd2', rotation: 0 }] };
    doc.notes = { items: [5, 26, 27, 28].map((x, i) => ({ id: `n${i}`, pos: at(x), number: i + 1, title: '', text: '' })) };
  });
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('25');
  await expect(loss(page)).toHaveText('Cuts off 1 name and 3 notes.');
});

test('0, 101 and 2.5 are refused, and nothing is said about them until they are right', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  const error = win(page).locator('.error');
  for (const wrong of ['0', '101', '2.5', '']) {
    await field(page, 'width').fill(wrong);
    await expect(sides(page)).toHaveText('');
    await expect(note(page)).toHaveText('');
    await field(page, 'width').press('Enter');
    await expect(error).toHaveText('Width and height must be whole numbers from 1 to 100.');
    await expect(win(page)).toBeVisible();
  }
  expect(await size(page)).toEqual([30, 20]);
  await field(page, 'width').fill('100');
  await expect(error).toHaveText('');
  await expect(note(page)).toHaveText('At 175 pixels per square this map is too large to export, and at 140 Roll20 would shrink it. 70 is fine.');
});

test('Esc, Cancel and the same size leave the map and its history alone', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('12');
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await menuAction(page, 'map-size');
  await expect(field(page, 'width')).toHaveValue('30');
  await field(page, 'width').fill('12');
  await win(page).getByRole('button', { name: 'Cancel' }).click();
  await menuAction(page, 'map-size');
  await win(page).getByRole('radio', { name: 'Middle' }).check();
  await win(page).getByRole('button', { name: 'Change size' }).click();
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([30, 20]);
  expect(await canUndo(page)).toBe(false);
});

test('works with the keyboard alone', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-menu="edit"]').focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp'); // the last item but two
  await expect(page.locator('div.menu [data-action="map-size"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field(page, 'width')).toBeFocused();
  await page.keyboard.type('36');
  await page.keyboard.press('Tab');
  await page.keyboard.type('26');
  await page.keyboard.press('Tab');
  const at = (name: string) => win(page).getByRole('radio', { name, exact: true });
  await expect(at('Top left')).toBeFocused();
  // The arrows go the way they point, and stop at the sides.
  for (const [key, name] of [['ArrowDown', 'Left'], ['ArrowRight', 'Middle'], ['ArrowUp', 'Top'], ['ArrowUp', 'Top'], ['ArrowDown', 'Middle'], ['ArrowDown', 'Bottom'], ['ArrowRight', 'Bottom right'], ['ArrowRight', 'Bottom right'], ['ArrowLeft', 'Bottom']] as const) {
    await page.keyboard.press(key);
    await expect(at(name)).toBeFocused();
    await expect(at(name)).toBeChecked();
  }
  const ring = await at('Bottom').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(ring).toBe('solid');
  await expect(sides(page)).toHaveText('3 squares added on the left, 6 at the top, 3 on the right.');
  await page.keyboard.press('Enter');
  await expect(win(page)).toHaveCount(0);
  expect(await size(page)).toEqual([36, 26]);
});

test('the picture shows plain squares at once, then the map, and keeps its place while numbers change', async ({ page }) => {
  await openApp(page);
  const renders = () => page.evaluate(() => (window as any).__renders as number);
  await page.evaluate(() => {
    const extract = (window as any).__app.renderer.pixi.extract, real = extract.canvas.bind(extract);
    (window as any).__renders = 0;
    extract.canvas = (o: unknown) => { (window as any).__renders++; return real(o); };
  });
  /** The colour in the middle of the picture, read in the same breath as the window opens if asked to. */
  const middle = (open = false) => page.evaluate((open) => {
    if (open) document.querySelector<HTMLButtonElement>('aside.properties [data-action="map-size"]')!.click();
    const c = document.querySelector<HTMLCanvasElement>('canvas[data-size-picture]')!;
    return [...c.getContext('2d')!.getImageData(c.width / 2 + 2, c.height / 2 + 2, 1, 1).data].join() + (open ? ` after ${(window as any).__renders}` : '');
  }, open);
  const [plain, drawn] = (await middle(true)).split(' after ');
  expect(plain).toMatch(/,255$/);
  expect(drawn).toBe('0');
  await expect.poll(renders).toBe(1);
  await expect.poll(() => middle()).not.toBe(plain);
  const box = () => win(page).locator('[data-size-picture]').boundingBox();
  const frame = () => win(page).boundingBox();
  const before = [await box(), await frame()];
  for (const w of ['5', '58', '100', '7.5', '30']) {
    await field(page, 'width').fill(w);
    expect([await box(), await frame()], `at ${w}`).toEqual(before);
  }
  expect(await renders()).toBe(1);
  await page.keyboard.press('Escape');
});

test('focus goes back to where the window was opened from', async ({ page }) => {
  await openApp(page);
  const edit = page.locator('[data-menu="edit"]');
  const closings: [string, () => Promise<void>][] = [
    ['Esc', () => page.keyboard.press('Escape')],
    ['Cancel', () => win(page).getByRole('button', { name: 'Cancel' }).click()],
    ['Change size', async () => {
      await field(page, 'width').fill(String((await size(page))[0] + 1));
      await field(page, 'width').press('Enter');
    }],
  ];
  for (const [how, close] of closings) {
    await inPanel(page).click();
    await close();
    await expect(win(page)).toHaveCount(0);
    await expect(inPanel(page), `the panel's button after ${how}`).toBeFocused();
    await menuAction(page, 'map-size');
    await close();
    await expect(win(page)).toHaveCount(0);
    await expect(edit, `the Edit menu's button after ${how}`).toBeFocused();
  }
  expect(await size(page)).toEqual([32, 20]);
});

test('the window closes when another map is opened, and changes neither map', async ({ page }) => {
  await openApp(page);
  await inPanel(page).click();
  await field(page, 'width').fill('12');
  await page.evaluate(() => {
    const w = window as any;
    w.__first = w.__app.doc;
    w.__app.setDoc(w.__mapDoc.createMap({ width: 7, height: 6 }));
  });
  await expect(win(page)).toHaveCount(0);
  await expect(inPanel(page)).toBeFocused();
  expect(await size(page)).toEqual([7, 6]);
  expect(await page.evaluate(() => (window as any).__first.width)).toBe(30);
});

test('a screen reader hears what changes, the export note too, once typing has paused', async ({ page }) => {
  await openApp(page);
  await inPanel(page).click();
  const spoken = win(page).locator('[aria-live="polite"]');
  await expect(spoken).toHaveText('The size stays as it is.');
  await page.evaluate(() => {
    const live = document.querySelector('dialog [aria-live="polite"]')!, heard: string[] = [];
    (window as any).__heard = heard;
    new MutationObserver(() => heard.push(live.textContent!)).observe(live, { childList: true, characterData: true, subtree: true });
  });
  // Three numbers in one breath: each shows at once, and none is spoken yet.
  const shown = await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('dialog input[name=width]')!;
    return ['1', '10', '100'].map((v) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelector('dialog [data-size-change]')!.textContent;
    });
  });
  expect(shown).toEqual(['29 squares cut from the right.', '20 squares cut from the right.', '70 squares added on the right.']);
  await expect(spoken).toHaveText('70 squares added on the right. At 175 pixels per square this map is too large to export, and at 140 Roll20 would shrink it. 70 is fine.');
  expect(await page.evaluate(() => (window as any).__heard.length)).toBe(1);
  // The same words are not found twice, and the spoken copy takes no room.
  await expect(win(page).locator('.size-says')).toHaveAttribute('aria-hidden', 'true');
  expect((await spoken.boundingBox())!.height).toBeLessThanOrEqual(1);
});

test('a picture that cannot be drawn is logged, and the plain squares stay', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  await openApp(page);
  await page.evaluate(() => { (window as any).__app.renderer.pixi.extract.canvas = () => { throw new Error('no picture today'); }; });
  await inPanel(page).click();
  await expect.poll(() => warnings.filter((w) => w.includes('no picture today')).length).toBe(1);
  await field(page, 'width').fill('31');
  await expect(sides(page)).toHaveText('1 square added on the right.');
});

test('an unfinished road is finished first, so the window counts it', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-tool="path"]').click();
  const click = async (x: number, y: number) => {
    const at = await page.evaluate(([x, y]) => {
      const { viewport, canvas } = (window as any).__app.renderer, s = viewport.gridToScreen({ x, y }), r = canvas.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    }, [x, y]);
    await page.mouse.click(at.x, at.y);
  };
  await click(5, 5);
  await click(25, 5);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('15');
  await expect(loss(page)).toHaveText('Cuts through 1 road or river.');
  await page.keyboard.press('Escape');
});

for (const theme of ['light', 'dark'] as const) {
  test(`fits 1024 × 700 with Large text (${theme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.emulateMedia({ colorScheme: theme });
    await openTemplate(page, 'crossing-inn');
    const picture = async (name: string) => {
      await frames(page);
      await page.screenshot({ path: test.info().outputPath(`${name}-${theme}.png`) });
    };
    const fits = () => win(page).evaluate((d) => {
      const r = d.getBoundingClientRect(), bad: string[] = [];
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push('window');
      if (d.scrollHeight > d.clientHeight || d.scrollWidth > d.clientWidth) bad.push('scrolls');
      return bad;
    });
    for (const text of ['normal', 'large']) {
      await page.evaluate((textSize) => (window as any).__settings.set({ textSize }), text);
      await inPanel(page).click();
      await mapDrawn(page);
      const [w, h] = await size(page);
      await picture(`same-${text}`);
      await field(page, 'width').fill(String(w + 12));
      await field(page, 'height').fill(String(h + 6));
      await picture(`grow-${text}`);
      expect(await fits()).toEqual([]);
      await win(page).getByRole('radio', { name: 'Middle' }).check();
      await field(page, 'width').fill(String(w - 9));
      await field(page, 'height').fill(String(h - 7));
      await picture(`cut-${text}`);
      expect(await fits()).toEqual([]);
      await field(page, 'width').fill('100');
      await field(page, 'height').fill(String(h - 7));
      await picture(`both-${text}`);
      expect(await fits()).toEqual([]);
      await field(page, 'width').fill('0');
      await field(page, 'width').press('Enter');
      await picture(`wrong-${text}`);
      expect(await fits()).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });
}

/** A 24 x 16 house with an upper floor and a cellar, the ground floor open; two crates in the cellar's last columns. */
async function openBuilding(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(async () => {
    const w = window as any, { actions } = w.__shell, { session } = actions;
    const doc = new w.__templates.MapBuilder('Inn', 24, 16, 'grass').room(9, 7, 16, 12, { floor: 'wood-planks', roof: 'thatch' }).doc;
    session.addMap(doc);
    session.deleteMap(session.maps[0].id);
    await actions.addFloor('above');
    actions.stepFloor(-1);
    await actions.idle();
    await actions.addFloor('below');
    const cellar = w.__app.doc;
    cellar.name = 'Cellar';
    for (const [i, x] of [22.5, 23.5].entries()) cellar.objects.push({ id: `c${i}`, asset: 'starter:crate', pos: { x, y: 3.5 }, rotation: 0, scale: 1, flipX: false, z: i });
    actions.stepFloor(1);
    await actions.idle();
  });
}
const floors = (page: Page) => page.evaluate(() => (window as any).__app.floors().map((d: any) => [d.width, d.height, d.walls.length ? Math.min(...d.walls.flatMap((l: any) => l.points.map((p: any) => p.x))) : null]));

test('all floors of a building change together, each with a step of its own', async ({ page }) => {
  await openBuilding(page);
  expect(await floors(page)).toEqual([[24, 16, 9], [24, 16, 9], [24, 16, null]]);
  const steps = await page.evaluate(() => (window as any).__app.history.canUndo());
  await menuAction(page, 'map-size');
  await expect(win(page).getByLabel('Only this floor')).not.toBeChecked();
  await win(page).getByRole('radio', { name: 'Top right', exact: true }).check();
  await field(page, 'width').fill('28');
  await expect(sides(page)).toHaveText('4 squares added on the left.');
  await expect(loss(page)).toHaveText('');
  await field(page, 'width').press('Enter');
  await expect(win(page)).toHaveCount(0);
  expect(await floors(page)).toEqual([[28, 16, 13], [28, 16, 13], [28, 16, null]]);
  // Undo is the open floor's alone, and it lies right over the others all the same.
  await menuAction(page, 'undo');
  expect(await floors(page)).toEqual([[28, 16, 13], [24, 16, 9], [28, 16, null]]);
  expect(await canUndo(page)).toBe(steps);
  const shift = () => page.evaluate(() => { const [up, down] = (window as any).__app.floors(); return (up.origin?.x ?? 0) - (down.origin?.x ?? 0); });
  expect(await shift()).toBe(4);
  // The same again: the upper floor grows by as much once more, as the open one does.
  await page.evaluate(() => (window as any).__shell.actions.stepFloor(1));
  await menuAction(page, 'undo');
  expect(await floors(page)).toEqual([[24, 16, 9], [24, 16, 9], [28, 16, null]]);
  expect(await shift()).toBe(0);
});

test('what goes is told floor by floor; "Only this floor" leaves the others', async ({ page }) => {
  await openBuilding(page);
  await menuAction(page, 'map-size');
  await field(page, 'width').fill('22');
  await expect(loss(page)).toHaveText('On Cellar: 2 objects will be gone.');
  await field(page, 'width').fill('12');
  await expect(loss(page)).toContainText('On Inn, upper floor: ');
  await expect(loss(page)).toContainText('On Inn: ');
  await win(page).getByLabel('Only this floor').check();
  await expect(loss(page)).not.toContainText('Cellar');
  await expect(loss(page)).toContainText('On Inn: ');
  await win(page).getByRole('radio', { name: 'Bottom right' }).check();
  await field(page, 'width').fill('27');
  await expect(loss(page)).toHaveText('');
  await field(page, 'width').press('Enter');
  expect(await floors(page)).toEqual([[24, 16, 9], [27, 16, 12], [24, 16, null]]);
  expect(await page.evaluate(() => { const [up, down] = (window as any).__app.floors(); return (down.origin?.x ?? 0) - (up.origin?.x ?? 0); })).toBe(3);
});

test('a map without floors has no such box', async ({ page }) => {
  await openApp(page);
  await menuAction(page, 'map-size');
  await expect(win(page).locator('input[type="checkbox"]')).toHaveCount(0);
});
