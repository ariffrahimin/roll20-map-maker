import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, addSolidGrounds, decodePng, menuAction, openApp } from './helpers';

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

test('a house pasted on a map without floors: the players get nothing of the secrets on the floors that are added', async ({ page }) => {
  await openApp(page);
  /** The files of the added upper floor, after a house with or without secrets there was copied and pasted. */
  const pasted = async (secrets: boolean) => {
    await page.evaluate((secrets) => {
      const w = window as any, app = w.__app, { MapBuilder } = w.__templates, { session } = w.__shell.actions;
      const up = new MapBuilder('H, upper floor', 20, 14, 'solid-rock').room(3, 3, 6, 6).room(7, 3, 9, 6).obj('crate', 4, 4), ground = new MapBuilder('H', 20, 14, 'grass').room(3, 3, 9, 6);
      if (secrets) up.opening('secret', 7, 4.5);
      if (secrets) {
        up.doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
        up.doc.objects.push({ id: 'trap', asset: 'starter:spiked-pit', pos: { x: 5.5, y: 5.5 }, rotation: 0, scale: 1, flipX: false, z: 1, layer: 'gm' });
        up.doc.notes = { items: [{ id: 'n', number: 1, title: 'Ghost', text: 'It hides.', pos: { x: 8.5, y: 4.5 } }] };
      }
      session.addBuilding([up.doc, ground.doc], 1);
      app.selectAll();
      app.copySelection();
      session.addMap(new MapBuilder(secrets ? 'Village' : 'Hamlet', 20, 14, 'grass').doc);
      app.pasteCopy();
      app.tools.select.landAt({ x: 12, y: 7 });
      session.switchTo(session.building()[0].id);
    }, secrets);
    return { map: await make(page, { kind: 'uvtt' }), image: await make(page, { kind: 'image' }) };
  };
  const without = await pasted(false), withThem = await pasted(true);
  expect(await page.evaluate(() => { const { doc } = (window as any).__app; return [doc.name, doc.objects.length, doc.notes.items.length, doc.walls.some((w: any) => w.kinds.includes('secret'))]; })).toEqual(['Village, upper floor', 2, 1, true]);
  expect(withThem.map.secrets).not.toBeNull();
  expect(squares(withThem.map.img, without.map.img)).toEqual([]);
  expect(squares(withThem.image.img, without.image.img)).toEqual([]);
  expect(withThem.map.text).not.toMatch(/secret|"gm|GM only|Ghost|hides/i);
  expect(withThem.map.u.portals).toEqual(without.map.u.portals);
});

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

/** Notes the names of the files that are saved, and cancels the Save windows from the `cancelAt`th on. */
async function watchSaves(page: Page, cancelAt = Infinity): Promise<() => Promise<string[]>> {
  await page.evaluate((cancelAt) => {
    const w = window as any;
    w.__saved = [];
    w.__app.platform.saveFile = async (name: string) => { w.__saved.push(name); return w.__saved.length >= cancelAt ? null : name; };
  }, Math.min(cancelAt, 1e9));
  return () => page.evaluate(() => (window as any).__saved);
}
const inWindow = (page: Page, what: string) => page.locator(`dialog ${what}`);
const exportNow = (page: Page) => page.click('dialog button[data-value="ok"]');
const choose = (page: Page, value: string) => page.click(`dialog .segmented button[data-value="${value}"]`);

test('the export window has no more to say on a map without secrets', async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: false });
  await menuAction(page, 'export');
  await expect(inWindow(page, 'select[name="ppg"]')).toBeVisible();
  await expect(inWindow(page, '[data-secrets]')).toHaveCount(0);
  await expect(page.locator('dialog')).not.toContainText(/secret|GM/i);
});

test("the export window counts the secrets and saves the players' map and the GM's picture", async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  const saved = await watchSaves(page);
  await menuAction(page, 'export');
  await expect(inWindow(page, '[data-secrets="summary"]')).toHaveText('Hidden from players: 4 secret doors, 3 things on "GM only".');
  await expect(inWindow(page, 'button[data-value="wall"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(inWindow(page, 'input[name="gm-picture"]')).toBeChecked();
  await expect(inWindow(page, '[data-secrets="audience"]')).toBeHidden();
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('Secret doors are solid wall.');
  await expect(page.locator('dialog')).toContainText('GM Info Overlay');
  expect(await saved()).toEqual(['Test.uvtt', 'Test (GM only).png']);
  await exportNow(page);

  // What was chosen is there the next time.
  await menuAction(page, 'export');
  await choose(page, 'door');
  await page.uncheck('dialog input[name="gm-picture"]');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('This map has 4 secret doors, and players can see them for now.');
  expect((await saved()).slice(2)).toEqual(['Test.uvtt']);
  await exportNow(page);
  await menuAction(page, 'export');
  await expect(inWindow(page, 'button[data-value="door"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(inWindow(page, 'input[name="gm-picture"]')).not.toBeChecked();
});

test('an image is for the players or for the GM', async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  const saved = await watchSaves(page);
  await menuAction(page, 'export');
  await page.check('dialog input[value="image"]');
  await expect(inWindow(page, 'button[data-value="players"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(inWindow(page, '[data-secrets="doors"]')).toBeHidden();
  await expect(inWindow(page, 'input[name="gm-picture"]')).toBeHidden();
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('Export complete');
  await exportNow(page);
  await menuAction(page, 'export');
  await choose(page, 'gm');
  await expect(inWindow(page, '[data-secrets="summary"]')).toHaveText('Shows everything, secrets too.');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('It shows the secrets too');
  expect(await saved()).toEqual(['Test.png', 'Test (GM only).png']);
  await exportNow(page);
  // The next map has none, so its picture is for everyone.
  await build(page, { style: 'masonry', secrets: false });
  await menuAction(page, 'export');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('20 × 14 squares');
  expect((await saved()).slice(2)).toEqual(['Test.png']);
});

test('only what is on the map is asked about', async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  await page.evaluate(() => { const { doc } = (window as any).__app; doc.walls.forEach((w: any) => { w.kinds = w.kinds.map((k: string) => (k === 'secret' ? 'wall' : k)); }); });
  await menuAction(page, 'export');
  await expect(inWindow(page, '[data-secrets="summary"]')).toHaveText('Hidden from players: 3 things on "GM only".');
  await expect(inWindow(page, '[data-secrets="doors"]')).toHaveCount(0);
  await expect(inWindow(page, 'input[name="gm-picture"]')).toBeVisible();
});

test("a Save window that is cancelled: the first ends the export, the second leaves the GM's picture out", async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  let saved = await watchSaves(page, 1);
  await menuAction(page, 'export');
  await exportNow(page);
  await expect.poll(saved).toEqual(['Test.uvtt']);
  await expect(page.locator('dialog')).toHaveCount(0);
  saved = await watchSaves(page, 2);
  await menuAction(page, 'export');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText("The map was saved. The GM's picture wasn't.");
  expect(await saved()).toEqual(['Test.uvtt', 'Test (GM only).png']);
});

test("a GM's picture that can't be written: the message says that the map was", async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  await page.evaluate(() => { (window as any).__app.platform.saveFile = async (name: string) => { if (name.includes('GM')) throw new Error('disk full'); return name; }; });
  await menuAction(page, 'export');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText("The map was saved, but the GM's picture could not be: disk full");
});

test('each file is checked for its size, before any is saved, and WebP then holds for both', async ({ page }) => {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: true });
  const saved = await watchSaves(page);
  // Only the picture of the secrets is made large: the second one that is encoded as PNG.
  await page.evaluate(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    let n = 0;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string, q?: number) {
      const large = type === 'image/png' && ++n === 2;
      return toBlob.call(this, (b) => cb(large ? new Blob([b!, new Uint8Array(21 * 1024 * 1024)], { type }) : b), type, q);
    };
  });
  await menuAction(page, 'export');
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText("The GM's picture is large for a Free Roll20 account");
  expect(await saved()).toEqual([]);
  await page.click('dialog button[data-value="webp"]');
  await expect(page.locator('dialog')).toContainText('Export complete');
  expect(await saved()).toEqual(['Test.uvtt', 'Test (GM only).webp']);
});

/** A map whose notes are its only secrets. */
async function withNotes(page: Page): Promise<void> {
  await openApp(page);
  await build(page, { style: 'masonry', secrets: false });
  await page.evaluate(() => {
    const app = (window as any).__app, note = (number: number, x: number, title: string, text: string) => ({ id: `n${number}`, pos: { x, y: 5 }, number, title, text });
    app.doc.notes = { items: [note(10, 9, 'Vault', ''), note(3, 4, "Robbers' <niche>", 'A key.\nA rat.\n\nGold')] };
    app.setDoc(app.doc);
  });
}
const HTML = /<h3[^>]*>3\. Robbers' &lt;niche&gt;<\/h3><p[^>]*>A key\.<br[^>]*>A rat\.<\/p><p[^>]*>Gold<\/p><h3[^>]*>10\. Vault<\/h3>/;
const PLAIN = "3. Robbers' <niche>\nA key.\nA rat.\n\nGold\n\n10. Vault";
async function clipboard(page: Page): Promise<{ html: string; plain: string }> {
  return page.evaluate(async () => {
    const [item] = await navigator.clipboard.read(), read = async (t: string) => (item.types.includes(t) ? (await item.getType(t)).text() : '');
    return { html: await read('text/html'), plain: (await read('text/plain')).replace(/\r/g, '') };
  });
}
const copyButton = (page: Page, where: string) => page.locator(`${where} [data-action="copy-notes"]`);

test('notes are a secret: the window counts them, and the message after it copies them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read']);
  await withNotes(page);
  const saved = await watchSaves(page);
  await menuAction(page, 'export');
  await expect(inWindow(page, '[data-secrets="summary"]')).toHaveText('Hidden from players: 2 notes.');
  await expect(inWindow(page, '[data-secrets="doors"]')).toHaveCount(0);
  await expect(inWindow(page, 'input[name="gm-picture"]')).toBeChecked();
  await page.check('dialog input[value="image"]');
  await expect(inWindow(page, '[data-secrets="audience"]')).toBeVisible();
  await page.check('dialog input[value="uvtt"]');
  await exportNow(page);
  await expect(page.locator('dialog p').last()).toHaveText('Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.');
  expect(await saved()).toEqual(['Test.uvtt', 'Test (GM only).png']);
  await copyButton(page, 'dialog').click();
  await expect(copyButton(page, 'dialog')).toHaveText('Copied');
  const c = await clipboard(page);
  expect(c.html).toMatch(HTML);
  expect(c.plain).toBe(PLAIN);
  await exportNow(page);
  await expect(page.locator('dialog')).toHaveCount(0);

  // Hidden, they are in no file, and the message has none.
  await page.evaluate(() => { const app = (window as any).__app; app.doc.notes = { ...app.doc.notes, hidden: true }; });
  await menuAction(page, 'export');
  await expect(inWindow(page, '[data-secrets]')).toHaveCount(0);
  await exportNow(page);
  await expect(page.locator('dialog')).toContainText('Export complete');
  await expect(copyButton(page, 'dialog')).toHaveCount(0);
});

test('Copy notes under the list: also while a note is typed, and what was copied on the map stays', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read']);
  await withNotes(page);
  await page.evaluate(() => { const app = (window as any).__app; app.select(['crate']); });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('n');
  await expect(copyButton(page, '.props')).toHaveCount(0);
  await page.locator('[data-text-kind="note"]').click();
  await page.locator('[data-note="n10"]').click();
  await page.locator('[data-note-text]').click();
  await page.keyboard.type('Locked');
  await copyButton(page, '.props').click();
  await expect(copyButton(page, '.props')).toHaveText('Copied');
  expect((await clipboard(page)).plain).toBe(`${PLAIN}\nLocked`);
  expect(await page.evaluate(() => (window as any).__app.history.done.map((c: any) => c.label))).toEqual(['Change note']);
  // The list too takes a click that ends the typing.
  await page.locator('[data-note-text]').click();
  await page.keyboard.type('.');
  await page.locator('[data-note="n3"]').click();
  expect(await page.evaluate(() => (window as any).__app.selected())).toEqual(['n3']);
  await page.evaluate(() => (window as any).__app.select([]));
  const before = await page.evaluate(() => (window as any).__app.doc.objects.length);
  await page.keyboard.press('Control+v');
  expect(await page.evaluate(() => (window as any).__app.doc.objects.length)).toBe(before + 1);
  await page.keyboard.press('n');
  await page.evaluate(() => { const app = (window as any).__app; app.doc.notes = undefined; app.tools.text.kind = 'note'; app.select([]); });
  await expect(copyButton(page, '.props')).toHaveCount(0);
});

test("notes that can't be copied say so", async ({ page }) => {
  await withNotes(page);
  await page.evaluate(() => {
    document.execCommand = () => false;
    Object.defineProperty(navigator, 'clipboard', { value: { write: () => Promise.reject(new Error('no')) } });
  });
  await page.locator('[data-layer="text:notes"]').click();
  await copyButton(page, '.props').click();
  await expect(page.locator('.props')).toContainText("The notes couldn't be copied");
  await expect(copyButton(page, '.props')).toHaveText('Copy notes');
});

test('the other way to copy is tried when the first is refused', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await withNotes(page);
  await page.evaluate(() => { document.execCommand = () => false; });
  await page.locator('[data-layer="text:notes"]').click();
  await copyButton(page, '.props').click();
  await expect(copyButton(page, '.props')).toHaveText('Copied');
  const c = await clipboard(page);
  expect(c.html).toMatch(HTML);
  expect(c.plain).toBe(PLAIN);
});

test('an export begun while a note is typed has it as it was typed, and the players get no word of it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read']);
  await withNotes(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__files = [];
    w.__app.platform.saveFile = async (name: string, data: Uint8Array) => { w.__files.push(new TextDecoder('latin1').decode(data)); return name; };
  });
  await page.locator('[data-layer="text:notes"]').click();
  await page.locator('[data-note="n10"]').click();
  await page.locator('[data-note-title]').click();
  await page.keyboard.type(' of ravens');
  await menuAction(page, 'export');
  await exportNow(page);
  await copyButton(page, 'dialog').click();
  await expect(copyButton(page, 'dialog')).toHaveText('Copied');
  expect((await clipboard(page)).plain).toMatch(/10\. .*ravens/);
  const files: string[] = await page.evaluate(() => (window as any).__files);
  expect(files).toHaveLength(2);
  expect(files[0]).not.toMatch(/ravens|Vault|niche|"notes"/);
});
