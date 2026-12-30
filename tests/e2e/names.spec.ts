import { expect, test, type Page } from '@playwright/test';
import { frames, openApp } from './helpers';

const LETTERS = ['storybook', 'carved', 'old-script', 'by-hand', 'plain'] as const;
const inn = (id: string, x: number, y: number, more: object = {}) => ({ id, pos: { x, y }, text: 'Inn', letters: 'storybook', size: 1, color: '#f7ecd2', rotation: 0, ...more });
const num = (number: number, x: number, y: number, more: object = {}) => ({ id: `n${number}`, pos: { x, y }, number, title: 'Zugzwang', text: 'Zugzwang', ...more });

/** Helpers inside the page: pictures of the map as pixels, and where two of them differ. */
async function tools(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any;
    const read = async (blob: Blob) => {
      const b = await createImageBitmap(blob), c = document.createElement('canvas');
      c.width = b.width; c.height = b.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(b, 0, 0);
      return ctx.getImageData(0, 0, c.width, c.height);
    };
    w.__pic = async (opts: object, what = 'map') => {
      const all = { kind: 'image', ppg: 70, format: 'png', ...opts }, map = await w.__export.prepareExport(w.__app, all);
      const p = what === 'map' ? map : await w.__export.prepareSecrets(w.__app, map.secrets, all);
      if (!p.filename.endsWith('.uvtt')) return read(new Blob([p.data]));
      const u = JSON.parse(new TextDecoder().decode(p.data));
      return read(await (await fetch(`data:image/png;base64,${u.image}`)).blob());
    };
    /** Where the two differ inside this part of the map, in squares; null when nowhere. */
    w.__ink = (a: ImageData, b: ImageData | null, ppg: number, x0 = 0, y0 = 0, x1 = a.width / ppg, y1 = a.height / ppg, most = 60) => {
      let l = Infinity, t = Infinity, r = -Infinity, d = -Infinity;
      for (let y = Math.floor(y0 * ppg); y < Math.min(a.height, y1 * ppg); y++) for (let x = Math.floor(x0 * ppg); x < Math.min(a.width, x1 * ppg); x++) {
        const i = (y * a.width + x) * 4;
        const by = b ? Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]), Math.abs(a.data[i + 3] - b.data[i + 3])) : a.data[i + 3];
        if (by > most) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); d = Math.max(d, y + 1); }
      }
      return l === Infinity ? null : [l / ppg, t / ppg, r / ppg, d / ppg];
    };
  });
}
/** A map with these names and notes, over what `before` puts on it. */
async function show(page: Page, size: [number, number], texts: { names?: object; notes?: object }, base = ''): Promise<void> {
  await page.evaluate(([size, texts, base]) => {
    const w = window as any, b = new w.__templates.MapBuilder('Test', size[0], size[1], 'grass');
    if (base) new Function('b', base)(b);
    Object.assign(b.doc, texts);
    w.__app.setDoc(b.doc);
  }, [size, texts, base] as const);
}

test('names have the same letters in the same place on the screen and in pictures of any size, over a roof', async ({ page }) => {
  await openApp(page);
  await tools(page);
  const cells = [[0, 0], [5.3, 0], [10.6, 0], [0, 5], [5.3, 5]], turns = [0, 30, 180, 0, 90];
  const names = LETTERS.map((letters, i) => inn(letters, cells[i][0] + 2.6, cells[i][1] + 2.5, { letters, text: 'Áinn\nby gj', rotation: turns[i], color: i % 2 ? '#2a1c10' : '#f7ecd2' }));
  const roof = "b.room(1, 1, 4, 4, { roof: 'thatch' })";
  await show(page, [16, 10], { names: { items: names } }, roof);
  const boxes = await page.evaluate(async ([names, cells]) => {
    const w = window as any, out: any[] = [], ppgs = [70, 140, 280];
    const pics: any[] = [];
    for (const ppg of ppgs) pics.push(await w.__pic({ ppg }));
    w.__app.doc.names.hidden = true;
    for (const [k, ppg] of ppgs.entries()) {
      const bare = await w.__pic({ ppg });
      out.push(cells.map(([x, y]) => w.__ink(pics[k], bare, ppg, x, y, x + 5.3, y + 5)));
    }
    delete w.__app.doc.names.hidden;
    return { out, own: names.map((n) => w.__letters.nameBox(n)) };
  }, [names, cells] as const);
  // On the screen: the same part of the page with the names and without them.
  const shot = async (hidden: boolean) => {
    const clip = await page.evaluate((hidden) => {
      const app = (window as any).__app;
      if (hidden) app.doc.names.hidden = true;
      app.renderer.viewport.setView({ zoom: 0.6, offset: { x: 40, y: 40 } });
      app.renderer.grid.visible = false;
      app.refresh();
      const r = app.renderer.canvas.getBoundingClientRect();
      return { x: r.left + 40, y: r.top + 40, width: 16 * 42, height: 10 * 42 };
    }, hidden);
    await page.evaluate(() => (window as any).__app.renderer.settled());
    await frames(page);
    return (await page.screenshot({ clip })).toString('base64');
  };
  const a = await shot(false), b = await shot(true);
  const seen: number[][] = await page.evaluate(async ([a, b, cells]) => {
    const w = window as any, read = async (s: string) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d')!; x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height); };
    const [p, q] = [await read(a), await read(b)];
    return cells.map(([x, y]) => w.__ink(p, q, 42, x, y, x + 5.3, y + 5));
  }, [a, b, cells] as const);

  names.forEach((n: any, i) => {
    const [small, mid, large] = boxes.out.map((o: any) => o[i]) as number[][], { w, h } = boxes.own[i], r = (turns[i] * Math.PI) / 180;
    const [hw, hh] = [(w * Math.abs(Math.cos(r)) + h * Math.abs(Math.sin(r))) / 2, (w * Math.abs(Math.sin(r)) + h * Math.abs(Math.cos(r))) / 2];
    for (const [what, box] of Object.entries({ small, mid, seen: seen[i] })) box.forEach((v, k) => expect.soft(Math.abs(v - large[k]), `${n.letters} ${what} ${k}`).toBeLessThan(what === 'seen' ? 0.05 : 0.035));
    // Within its box, which isn't larger than it has to be.
    expect.soft(large[0], n.letters).toBeGreaterThan(n.pos.x - hw - 0.03);
    expect.soft(large[1], n.letters).toBeGreaterThan(n.pos.y - hh - 0.03);
    expect.soft(large[2], n.letters).toBeLessThan(n.pos.x + hw + 0.03);
    expect.soft(large[3], n.letters).toBeLessThan(n.pos.y + hh + 0.03);
    if (turns[i] === 0) expect.soft(large[2] - large[0], n.letters).toBeGreaterThan(w - 0.3);
  });
});

test('the first picture after the start already has the right letters', async ({ page }) => {
  await openApp(page);
  await tools(page);
  const same = await page.evaluate(async (LETTERS) => {
    const w = window as any, { doc } = new w.__templates.MapBuilder('Test', 12, 10, 'grass');
    doc.names = { items: LETTERS.map((letters, i) => ({ id: letters, pos: { x: 6, y: 1 + i * 2 }, text: 'Łódź Квас', letters, size: 1, color: '#ffffff', rotation: 0 })) };
    doc.notes = { items: [{ id: 'n', pos: { x: 1, y: 1 }, number: 5, title: '', text: '' }] };
    w.__app.setDoc(doc);
    const first = await w.__pic({ audience: 'gm' });
    await new Promise((r) => setTimeout(r, 500));
    return w.__ink(first, await w.__pic({ audience: 'gm' }), 70, 0, 0, 12, 10, 0);
  }, LETTERS);
  expect(same).toBeNull();
});

test('letters that a kind lacks are still letters', async ({ page }) => {
  await openApp(page);
  await tools(page);
  const chars = [...'ŁóźÑКиї東京'];
  await show(page, [chars.length * 2, 4], { names: { items: chars.flatMap((text, i) => [inn(`a${i}`, i * 2 + 1, 1, { text, letters: 'carved' }), inn(`b${i}`, i * 2 + 1, 3, { text, letters: 'old-script' })]) } });
  const shapes = await page.evaluate(async (n) => {
    const w = window as any, pic: ImageData = await w.__pic({});
    w.__app.doc.names.hidden = true;
    const bare: ImageData = await w.__pic({});
    return [0, 1].map((row) => Array.from({ length: n }, (_, i) => {
      let s = '';
      for (let y = row * 140; y < (row + 1) * 140; y += 4) for (let x = i * 140; x < (i + 1) * 140; x += 4) { const k = (y * pic.width + x) * 4; s += Math.abs(pic.data[k] - bare.data[k]) > 60 ? '1' : '0'; }
      return s;
    }));
  }, chars.length);
  for (const row of shapes) {
    expect(new Set(row).size).toBe(chars.length);
    for (const s of row) expect(s).toContain('1');
  }
});

test('players never see a number, and the GM sees each', async ({ page }) => {
  await openApp(page);
  await tools(page);
  const spots: [number, number][] = [[2, 2], [5, 2], [8, 2], [2, 6], [5, 6], [8, 6], [10.5, 4]];
  await show(page, [12, 8], { names: { items: [inn('a', 4, 4, { text: 'Millbrook' })] }, notes: { items: spots.map(([x, y], i) => num(i ? i * 7 : 100, x, y)) } }, "b.room(1, 1, 3, 3, { roof: 'thatch' })");
  const r = await page.evaluate(async (spots) => {
    const w = window as any, { doc } = w.__app, kinds = [{ kind: 'uvtt' }, { kind: 'uvtt', secretDoors: 'door' }, {}];
    const told = [];
    for (const k of kinds) told.push(await w.__pic(k));
    const gm = await w.__pic({ audience: 'gm' }), alone = await w.__pic({}, 'secrets'), { notes, names } = doc;
    delete doc.notes;
    const without: any[] = [];
    for (const k of kinds) without.push(await w.__pic(k));
    delete doc.names;
    const bare = await w.__pic({});
    const at = (p: ImageData, x: number, y: number) => [...p.data.subarray((Math.round(y * 70) * p.width + Math.round(x * 70)) * 4, (Math.round(y * 70) * p.width + Math.round(x * 70)) * 4 + 4)];
    const spot = (p: ImageData, [x, y]: [number, number]) => at(p, x, y - 0.24);
    const out: any = {
      same: told.map((p, i) => w.__ink(p, without[i], 70, 0, 0, 12, 8, 0)),
      name: w.__ink(told[2], bare, 70) !== null,
      gm: spots.map((s) => spot(gm, s)), alone: spots.map((s) => spot(alone, s)),
      aloneAtName: w.__ink(alone, null, 70, 2.5, 3.4, 5.5, 4.6, 0), nameForGm: w.__ink(gm, bare, 70, 2.5, 3.4, 5.5, 4.6) !== null,
    };
    // Hidden, they are in nobody's picture.
    Object.assign(doc, { names: { ...names, hidden: true }, notes: { ...notes, hidden: true } });
    out.hidden = w.__ink(await w.__pic({ audience: 'gm' }), bare, 70, 0, 0, 12, 8, 0);
    return out;
  }, spots);
  expect(r.same).toEqual([null, null, null]);
  expect([r.name, r.nameForGm]).toEqual([true, true]);
  expect(r.aloneAtName).toBeNull();
  expect(r.hidden).toBeNull();
  const violet = Array.from({ length: spots.length }, () => [0x8a, 0x4f, 0xd0, 255]);
  expect(r.alone).toEqual(violet);
  expect(r.gm).toEqual(violet);
});

test('the largest name there can be is drawn', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await openApp(page);
  await tools(page);
  await show(page, [100, 100], { names: { items: [inn('a', 50, 50, { text: 'W'.repeat(120), size: 6, color: '#ff0000' })] } });
  await page.evaluate(() => (window as any).__app.renderer.settled());
  for (const zoom of [0.1, 1, 8]) {
    const sides = await page.evaluate((zoom) => {
      const app = (window as any).__app, v = app.renderer.viewport, c = app.renderer.canvas;
      v.setView({ zoom, offset: { x: c.clientWidth / 2 - 52 * 70 * zoom, y: c.clientHeight / 2 - 50 * 70 * zoom } });
      app.refresh();
      return new Promise<number[]>((r) => setTimeout(() => r(app.renderer.stack.texts.children.flatMap((s: any) => s.children.map((x: any) => Math.max(x.texture.width, x.texture.height)))), 300));
    }, zoom);
    expect(Math.max(...sides)).toBeLessThanOrEqual(4096);
    expect(Math.max(...sides)).toBeGreaterThan(500);
    const red = await page.evaluate(() => {
      const c: HTMLCanvasElement = (window as any).__app.renderer.canvas, k = document.createElement('canvas');
      k.width = c.width; k.height = c.height;
      const x = k.getContext('2d')!;
      x.drawImage(c, 0, 0);
      const { data } = x.getImageData(0, 0, k.width, k.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) n++;
      return n;
    });
    expect(red, `zoom ${zoom}`).toBeGreaterThan(500);
  }
  expect(errors).toEqual([]);
});
