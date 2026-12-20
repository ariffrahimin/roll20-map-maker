// Makes the New map window's template pictures: each template built in the test build, exported at 20 px
// per square, scaled to 360 px wide and saved as WebP (quality 80) to src/assets/templates/<id>.webp.
// Run from the repo root with the test preview running:
//   npx vite build --mode test && npx vite preview --mode test --port 4173 &
//   node tools/templates/thumbs.mjs [--full <dir>]
// --full <dir> also saves each template at 70 px per square as <dir>/<id>.png, for looking at closely.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';

const args = process.argv.slice(2);
const full = args.includes('--full') ? args[args.indexOf('--full') + 1] : null;
const outDir = new URL('../../src/assets/templates/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => window.__app?.ready && window.__shell && window.__templates);
await page.evaluate(() => window.__shell.actions.startBlank());

/** The template's map exported at `ppg` pixels per square, as PNG bytes. */
const render = async (id, ppg) => {
  const b64 = await page.evaluate(async ({ id, ppg }) => {
    const app = window.__app;
    app.setDoc(window.__templates.TEMPLATES.find((t) => t.id === id).build());
    app.refresh();
    await app.renderer.settled();
    const r = await window.__export.prepareExport(app, { kind: 'image', ppg, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  }, { id, ppg });
  return Buffer.from(b64, 'base64');
};

const ids = await page.evaluate(() => window.__templates.TEMPLATES.map((t) => t.id));
for (const id of ids) {
  const png = await render(id, 20);
  await sharp(png).resize({ width: 360 }).webp({ quality: 80 }).toFile(new URL(`${id}.webp`, outDir).pathname);
  if (full) writeFileSync(`${full}/${id}.png`, await render(id, 70));
  console.log('template', id);
}
await browser.close();
