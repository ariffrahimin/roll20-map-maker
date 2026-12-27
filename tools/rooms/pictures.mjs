// Makes the pictures of the ready-made rooms in the Library: each room built in the test build and drawn as a
// saved room is, a little smaller in bytes, to src/assets/rooms/<id>.webp.
// Run from the repo root with the test preview running:
//   npx vite build --mode test && npx vite preview --mode test --port 4173 &
//   node tools/rooms/pictures.mjs [--url <address>] [--full <dir>]
// --full <dir> also saves each room on grass at 100 px per square as <dir>/<id>.png, for looking at closely.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';

const args = process.argv.slice(2), arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const full = arg('--full'), outDir = new URL('../../src/assets/rooms/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(arg('--url') ?? 'http://localhost:4173/');
await page.waitForFunction(() => window.__app?.ready && window.__shell && window.__rooms?.READY_ROOMS);
await page.evaluate(() => window.__shell.actions.startBlank());

for (const id of await page.evaluate(() => window.__rooms.READY_ROOMS.map((r) => r.id))) {
  const [small, large] = await page.evaluate(async ({ id, full }) => {
    const app = window.__app, { READY_ROOMS, drawRoom } = window.__rooms, doc = READY_ROOMS.find((r) => r.id === id).build();
    const b64 = (data) => { let s = ''; for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000)); return btoa(s); };
    const picture = b64(await drawRoom(app.renderer, doc, app.library));
    if (!full) return [picture, null];
    app.setDoc(doc);
    app.refresh();
    await app.renderer.settled();
    return [picture, b64((await window.__export.prepareExport(app, { kind: 'image', ppg: 100, format: 'png' })).data)];
  }, { id, full });
  const data = await sharp(Buffer.from(small, 'base64')).webp({ quality: 80 }).toBuffer();
  writeFileSync(new URL(`${id}.webp`, outDir), data);
  if (large) writeFileSync(`${full}/${id}.png`, Buffer.from(large, 'base64'));
  console.log('room', id, `${Math.round(data.length / 1024)} KB`);
}
await browser.close();
