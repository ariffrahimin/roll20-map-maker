// Exports samples/app-export.uvtt from the real app (run with the test preview server on :4173).
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => window.__app?.ready);
const b64 = await page.evaluate(async () => {
  const app = window.__app;
  const doc = window.__mapDoc.createMap({ name: 'Roll20 app export test', width: 12, height: 10, baseTexture: 'starter:grass' });
  app.setDoc(doc);
  doc.ground.slots[1] = 'starter:flagstone';
  const mw = doc.width * 16;
  for (let my = 0; my < doc.height * 16; my++) for (let mx = 0; mx < mw; mx++) {
    const x = mx / 16, y = my / 16;
    if (x >= 3 && x < 9 && y >= 2 && y < 7) { const i = (my * mw + mx) * 4; doc.ground.weights[0][i] = 0; doc.ground.weights[0][i + 1] = 255; }
  }
  doc.walls.push({ id: 'room', points: [[3,2],[5,2],[6,2],[9,2],[9,7],[6,7],[5,7],[3,7],[3,2]].map(([x, y]) => ({ x, y })),
    kinds: ['wall', 'window', 'wall', 'wall', 'wall', 'door', 'wall', 'wall'] });
  doc.objects.push({ id: 't', asset: 'starter:table', pos: { x: 6, y: 4.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  doc.objects.push({ id: 'c', asset: 'starter:chest', pos: { x: 8.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
  doc.objects.push({ id: 'tr', asset: 'starter:tree', pos: { x: 10.5, y: 8.5 }, rotation: 0, scale: 1, flipX: false, z: 2 });
  doc.lights.push({ id: 'l', pos: { x: 6, y: 4.5 }, radius: 4, color: '#ffd9a0', intensity: 1 });
  app.refresh();
  const r = await window.__export.prepareExport(app, { kind: 'uvtt', ppg: 70, format: 'png' });
  let s = ''; for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
  return btoa(s);
});
writeFileSync('samples/app-export.uvtt', Buffer.from(b64, 'base64'));
const u = JSON.parse(Buffer.from(b64, 'base64').toString());
writeFileSync(process.argv[2] ?? '/dev/null', Buffer.from(u.image, 'base64'));
console.log('wrote samples/app-export.uvtt', u.resolution, u.line_of_sight.length, 'wall runs', u.portals.length, 'portals', u.lights.length, 'light');
await browser.close();
