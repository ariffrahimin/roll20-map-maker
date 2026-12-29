import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, openApp } from './helpers';

/** What a map is made of here: two rooms and drawn walls in one style, a cave and some things; `secrets`: with what only the GM sees. */
interface Made { style: string; secrets: boolean }

async function build(page: Page, made: Made): Promise<void> {
  await page.evaluate(({ style, secrets }) => {
    const w = window as any, app = w.__app;
    const b = new w.__templates.MapBuilder('Test', 20, 14, 'grass')
      .room(2, 2, 5, 6, { style, floor: 'flagstone' }).room(6, 2, 9, 6, { style }).wall([[10, 2], [10, 7]], style).wall([[2, 9], [7, 9], [10, 12]], style)
      .opening('door', 4.5, 7).cave([[12, 4.5], [16, 5]], 5);
    if (secrets) b.opening('secret', 6, 4.5).opening('secret', 10, 4.5).opening('secret', 4.5, 9).opening('secret', 8.5, 10.5);
    const { doc } = b, o = (id: string, asset: string, x: number, y: number, layer: string, z: number) => ({ id, asset, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z, layer });
    doc.objects.push(o('crate', 'starter:crate', 3.5, 3.5, 'objects', 0));
    if (secrets) {
      doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
      doc.objects.push(o('trap', 'starter:spiked-pit', 14.5, 9.5, 'gm', 1), o('door', 'starter:trapdoor', 3.5, 3.5, 'gm', 2));
      doc.paths = [...(doc.paths ?? []), { id: 'tunnel', layer: 'gm', points: [{ x: 13, y: 12 }, { x: 18, y: 12 }], style: 'road', texture: 'starter:dirt', width: 1, edges: 0.5, bank: false }];
    }
    app.setDoc(doc);
  }, made);
}
async function make(page: Page, opts: object, what: 'map' | 'secrets' = 'map') {
  const r = await page.evaluate(async ([opts, what]) => {
    const w = window as any, all = { ppg: 70, format: 'png', ...(opts as object) }, map = await w.__export.prepareExport(w.__app, all);
    const p = what === 'map' ? map : await w.__export.prepareSecrets(w.__app, map.secrets, all);
    const text = p.filename.endsWith('.uvtt') ? new TextDecoder().decode(p.data) : null;
    let s = '';
    if (!text) for (let i = 0; i < p.data.length; i += 0x8000) s += String.fromCharCode(...p.data.subarray(i, i + 0x8000));
    return { text, png: btoa(s), filename: p.filename, width: p.width, height: p.height, secrets: map.secrets && [map.secrets.objects.map((x: any) => x.id), map.secrets.walls.length] };
  }, [opts, what] as const);
  const u = r.text === null ? null : JSON.parse(r.text);
  return { ...r, u, img: decodePng(Buffer.from(u ? u.image : r.png, 'base64')) };
}
type Img = ReturnType<typeof decodePng>;
/** The squares, as "x,y", in which two pictures of one size differ by more than `most`, or in which the first isn't empty. */
function squares(a: Img, b: Img | null, most = 0): string[] {
  const out = new Set<string>(), ppg = 70;
  for (let i = 0; i < a.data.length; i += 4) {
    const by = b ? Math.max(...[0, 1, 2, 3].map((k) => Math.abs(a.data[i + k] - b.data[i + k]))) : a.data[i + 3];
    if (by > most) out.add(`${Math.floor(((i / 4) % a.width) / ppg)},${Math.floor(Math.floor(i / 4 / a.width) / ppg)}`);
  }
  return [...out].sort();
}
/** Whether every one of `list` is at most a square from one of these points. */
const all = (list: string[], points: [number, number][]) => list.filter((s) => { const [x, y] = s.split(',').map((v) => Number(v) + 0.5); return !points.some(([px, py]) => Math.abs(px - x) <= 1.5 && Math.abs(py - y) <= 1.5); });
const SECRETS: [number, number][] = [[6, 4.5], [10, 4.5], [4.5, 9], [8.5, 10.5], [14.5, 9.5], [3.5, 3.5], ...[13, 14, 15, 16, 17, 18].map((x): [number, number] => [x, 12])];

for (const style of ['masonry', 'rough', 'wood', 'battlement', 'plain']) {
  test(`players get the picture of a map that never had secrets, to the pixel: ${style} walls`, async ({ page }) => {
    await openApp(page);
    await build(page, { style, secrets: false });
    const without = await make(page, { kind: 'uvtt' });
    await build(page, { style, secrets: true });
    const map = await make(page, { kind: 'uvtt' }), image = await make(page, { kind: 'image' }), gm = await make(page, { kind: 'image', audience: 'gm' });
    expect(squares(map.img, without.img)).toEqual([]);
    expect(squares(image.img, without.img)).toEqual([]);
    expect([map.filename, image.filename, gm.filename]).toEqual(['Test.uvtt', 'Test.png', 'Test (GM only).png']);
    expect(map.text).not.toMatch(/secret|"gm|GM only/i);
    const seen = squares(gm.img, without.img);
    expect(seen).toEqual(expect.arrayContaining(['14,9', '3,3', '5,4', '10,4', '4,9']));
    // Beside the secrets only the last digit of a colour may differ; the planks of a wood wall are laid piece by piece, so theirs may too.
    expect(all(squares(gm.img, without.img, style === 'wood' ? 32 : 1), SECRETS)).toEqual([]);
    // Secret doors as Roll20 doors: the picture is the same, and the file has four doors more.
    const doors = await make(page, { kind: 'uvtt', secretDoors: 'door' });
    expect(squares(doors.img, without.img)).toEqual([]);
    expect([map.u.portals.length, doors.u.portals.length]).toEqual([1, 5]);
  });
}

test("the GM's picture has the map's size, and nothing where there are no secrets", async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  const only = await make(page, { kind: 'uvtt' }, 'secrets'), full = await make(page, { kind: 'image', audience: 'gm' });
  expect([only.filename, only.width, only.height, only.img.width, only.img.height]).toEqual(['Test (GM only).png', 1400, 980, 1400, 980]);
  const drawn = squares(only.img, null);
  expect(drawn).toEqual(expect.arrayContaining(['14,9', '3,3', '5,4', '10,4', '4,9', '15,12']));
  expect(all(drawn, SECRETS)).toEqual([]);
  // In the middle of the trap the two pictures agree.
  const at = (img: Img, x: number, y: number) => [...img.data.subarray((Math.round(y * 70) * img.width + Math.round(x * 70)) * 4, (Math.round(y * 70) * img.width + Math.round(x * 70)) * 4 + 4)];
  expect(at(only.img, 14.5, 9.5)).toEqual(at(full.img, 14.5, 9.5));
  expect(at(only.img, 14.5, 9.5)[3]).toBe(255);
  const webp = await page.evaluate(async () => { const w = window as any, o = { kind: 'image', ppg: 35, format: 'webp' }, p = await w.__export.prepareSecrets(w.__app, (await w.__export.prepareExport(w.__app, o)).secrets, o); return [p.filename, p.width, p.format]; });
  expect(webp).toEqual(['Test (GM only).webp', 700, 'webp']);
});

test('without secrets there is no second picture', async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: false });
  expect((await make(page, { kind: 'uvtt' })).secrets).toBeNull();
  // An empty or a hidden layer of the GM's holds none.
  await page.evaluate(() => { const { doc } = (window as any).__app; doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true }, { id: 'off', kind: 'objects', name: 'Off', gm: true, hidden: true }); doc.objects.push({ ...doc.objects[0], id: 'x', layer: 'off' }); });
  expect((await make(page, { kind: 'uvtt' })).secrets).toBeNull();
});

test('map, picture and secrets are of one state when all of it moves while the file is made', async ({ page }) => {
  await openApp(page);
  await addSolidGrounds(page);
  const MOMENTS = [0, 1, 2, 3, 5, 10, 'encoding'] as const;
  for (const when of MOMENTS) await addSolidAsset(page, `user:late-${when}`, '#ff0000');
  await addSolidAsset(page, 'user:red', '#ff0000');
  for (const size of [false, true]) for (const when of MOMENTS) {
    const r = await page.evaluate(async ([when, size]) => {
      const w = window as any, app = w.__app;
      app.setDoc(w.__mapDoc.createMap({ name: 'Test', width: 8, height: 6, baseTexture: 'user:grass' }));
      app.doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
      // Everything at x = 1.5, or once it has moved at x = 5.5: a crate, a trap, a light and a secret door.
      const put = (d: any, x: number, asset: string) => {
        const o = (id: string, y: number, layer: string) => ({ id, asset, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0, layer });
        d.objects = [o('crate', 1.5, 'objects'), o('trap', 3.5, 'gm')];
        d.lights = [{ id: 'l', pos: { x, y: 1.5 }, radius: 3, color: '#ffcc00', intensity: 0.5 }];
        d.walls = [{ id: 'w', points: [0, x - 0.5, x + 0.5, 8].map((v) => ({ x: v, y: 5 })), kinds: ['wall', 'secret', 'wall'] }];
      };
      put(app.doc, 1.5, 'user:red');
      app.refresh();
      await app.renderer.settled();
      const act = () => {
        if (size) return app.changeMapSize({ width: 12, height: 8, keepX: 2, keepY: 1 });
        app.history.apply({ label: 'Move', do: (d: any) => put(d, 5.5, `user:late-${when}`), undo: () => {} });
        app.refresh();
      };
      const toBlob = HTMLCanvasElement.prototype.toBlob;
      let acted = false;
      if (when === 'encoding') HTMLCanvasElement.prototype.toBlob = function (...a) { if (!acted) { acted = true; act(); } return toBlob.apply(this, a); };
      try {
        const o = { kind: 'uvtt', ppg: 70, format: 'png' }, making = w.__export.prepareExport(app, o);
        if (when !== 'encoding') { for (let i = 0; i < when; i++) await null; act(); }
        const map = await making, gm = await w.__export.prepareSecrets(app, map.secrets, o), u = JSON.parse(new TextDecoder().decode(map.data));
        return { u, gm: btoa(gm.data.reduce((s: string, b: number) => s + String.fromCharCode(b), '')) };
      } finally { HTMLCanvasElement.prototype.toBlob = toBlob; }
    }, [when, size] as const);
    const img = decodePng(Buffer.from(r.u.image, 'base64')), gm = decodePng(Buffer.from(r.gm, 'base64')), at = (i: Img, x: number, y: number) => [...i.data.subarray((y * 70 * i.width + x * 70) * 4, (y * 70 * i.width + x * 70) * 4 + 4)];
    const { x, y } = r.u.lights[0].position, what = `${when}${size ? ', size' : ''}`;
    expect.soft([gm.width, gm.height], what).toEqual([img.width, img.height]);
    expect.soft(at(img, x, y), `the crate, ${what}`).toEqual([255, 0, 0, 255]);
    expect.soft(at(gm, x, y + 2), `the trap, ${what}`).toEqual([255, 0, 0, 255]);
    expect.soft(at(img, x, y + 2)[1], `no trap for players, ${what}`).toBeGreaterThan(0);
    const piece = r.u.line_of_sight.at(-1).map((p: any) => p.x).sort((a: number, b: number) => a - b);
    expect.soft(piece, `the piece of wall, ${what}`).toEqual([x - 0.5, x + 0.5]);
    expect.soft(at(gm, x, y + 3.5)[2], `the door's mark, ${what}`).toBeGreaterThan(150);
  }
});
