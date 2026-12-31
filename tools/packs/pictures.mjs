// Makes the pictures of an art pack: its maps for New map, its rooms for the Library's Saved tab, and the cover for the
// Art packs window. They go beside the art, to maps, rooms and cover.webp in the folder of its pictures; build the pack again afterwards.
// Run from the repo root with the pack built and the test preview running:
//   npm run pack -- haunted-valley && npx vite build --mode test
//   npx vite preview --mode test &
//   npx tsx tools/packs/pictures.mjs haunted-valley castle-nightfall 17,3,24 [--full <dir>]
// The cover is a part of the map named second: its left and upper edge and its width, in squares.
// --full <dir> also saves every map and room, on grass, at 70 px per square as <dir>/<id>.png, for looking at closely, and
// a map's other floors, over what lies beneath them, as <dir>/<id>-<floor>.png.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { picturesOf } from './folder.ts';

const args = process.argv.slice(2), [pack, coverMap, part] = args, full = args.includes('--full') ? args[args.indexOf('--full') + 1] : null;
if (!part) throw new Error('Which pack, and which part of which map is the cover? See the top of this file.');
const root = new URL('../../', import.meta.url).pathname, dir = picturesOf(pack, root);
const listing = JSON.parse(readFileSync(`${root}packs/out/packs.json`, 'utf8')).packs.find((p) => p.id === pack);
for (const d of ['maps', 'rooms']) mkdirSync(dir + d, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
// The pack comes as it would from the website.
await page.route('https://map-maker-site.pages.dev/packs/**', (r) => {
  const headers = { 'access-control-allow-origin': '*' };
  return r.request().url().endsWith('.json') ? r.fulfill({ headers, json: { format: 1, packs: [listing] } }) : r.fulfill({ headers, path: `${root}packs/out/${listing.file}` });
});
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => window.__app?.ready && window.__shell && window.__rooms);
await page.evaluate(() => window.__shell.actions.startBlank());
const end = await page.evaluate(async (id) => { const { packs } = window.__app; await packs.look(); return [await packs.download(id), packs.rows()]; }, pack);
if (end[0] !== 'done') throw new Error(`The pack didn't come: ${JSON.stringify(end[1])}`);

/** A map or a room of the pack, drawn for a map (`ppg` pixels a square) or as a saved room is. */
const draw = async (id, ppg) => Buffer.from(await page.evaluate(async ({ id, ppg }) => {
  const app = window.__app, { packs } = app, one = packs.maps().find((m) => m.id === id) ?? packs.rooms().flatMap((p) => p.rooms).find((r) => r.id === id), doc = one.build();
  const b64 = (data) => { let s = ''; for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000)); return btoa(s); };
  if (!ppg) return b64(await window.__rooms.drawRoom(app.renderer, doc, app.library));
  app.setDoc(doc);
  app.refresh();
  await app.renderer.settled();
  return b64((await window.__export.prepareExport(app, { kind: 'image', ppg, format: 'png' })).data);
}, { id, ppg }), 'base64');

const save = async (file, picture) => {
  const data = await picture.toBuffer();
  writeFileSync(dir + file, data);
  console.log(file, `${Math.round(data.length / 1024)} KB`);
};
const [maps, rooms] = await page.evaluate(() => { const { packs } = window.__app; return [packs.maps().map((m) => m.id), packs.rooms().flatMap((p) => p.rooms.map((r) => r.id))]; });
const nameOf = (id) => id.split(':')[2];
for (const id of maps) await save(`maps/${nameOf(id)}.webp`, sharp(await draw(id, 20)).resize({ width: 360 }).webp({ quality: 80 }));
for (const id of rooms) await save(`rooms/${nameOf(id)}.webp`, sharp(await draw(id, 0)).webp({ quality: 80 }));
if (full) {
  for (const id of [...maps, ...rooms]) writeFileSync(`${full}/${nameOf(id)}.png`, await draw(id, 70));
  for (const id of maps) {
    const floors = await page.evaluate((id) => {
      const one = window.__app.packs.maps().find((m) => m.id === id), { above = [], below = [] } = one.others?.() ?? {}, { session } = window.__shell.actions;
      if (!above.length && !below.length) return [];
      session.addBuilding([...above, one.build(), ...below], above.length);
      return session.building().filter((m) => m.floor.level).map((m) => ({ id: m.id, name: m.name.split(', ').pop().toLowerCase().replaceAll(' ', '-') }));
    }, id);
    for (const f of floors) writeFileSync(`${full}/${nameOf(id)}-${f.name}.png`, Buffer.from(await page.evaluate(async (id) => {
      const app = window.__app;
      window.__shell.actions.session.switchTo(id);
      await app.renderer.settled();
      const { data } = await window.__export.prepareExport(app, { kind: 'image', ppg: 70, format: 'png' });
      let s = '';
      for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return btoa(s);
    }, f.id), 'base64'));
  }
}

const PX = 60, [x, y, w] = part.split(',').map(Number), h = w / 1.6;
await save('cover.webp', sharp(await draw(maps.find((m) => nameOf(m) === coverMap), PX)).extract({ left: Math.round(x * PX), top: Math.round(y * PX), width: Math.round(w * PX), height: Math.round(h * PX) }).resize(720, 450).webp({ quality: 82 }));
await browser.close();
