import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { addSolidAsset, decodePng, openApp, pushForest, pushPath } from './helpers';

/**
 * Maps made before layers must look exactly as they did. With UPDATE_GOLDEN=1 this records a map and
 * its export as update 1 drew them; normally it opens that map and checks the export still matches.
 * Seven pixels of that export were corrected by hand in 0.5.0: specks of ground in the road (see OVERLAP in pathRibbon.ts).
 */
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const MAP_FILE = join(FIXTURES, 'v1-map.battlemap');
const PNG_FILE = join(FIXTURES, 'v1-map-export.png');
const OBJECT = { id: 'user:red', color: '#c03030' };

async function exportPng(page: Page): Promise<Buffer> {
  const b64: string = await page.evaluate(async () => {
    const r = await (window as any).__export.prepareExport((window as any).__app, { kind: 'image', ppg: 70, format: 'png' });
    let s = '';
    for (let i = 0; i < r.data.length; i += 0x8000) s += String.fromCharCode(...r.data.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}

async function buildMap(page: Page): Promise<void> {
  await addSolidAsset(page, OBJECT.id, OBJECT.color);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const doc = (window as any).__mapDoc.createMap({ name: 'Golden', width: 12, height: 8 });
    const g = doc.ground;
    g.slots[1] = 'starter:dirt';
    g.slots[2] = 'starter:cobblestone';
    const mw = doc.width * 16;
    const setSquare = (x: number, y: number, slot: number) => {
      for (let my = y * 16; my < y * 16 + 16; my++) {
        for (let mx = x * 16; mx < x * 16 + 16; mx++) {
          const i = (my * mw + mx) * 4;
          for (let c = 0; c < 4; c++) { g.weights[0][i + c] = 0; g.weights[1][i + c] = 0; }
          g.weights[slot >> 2][i + (slot & 3)] = 255;
        }
      }
    };
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) setSquare(x, y, 1);
    for (let y = 5; y < 8; y++) for (let x = 0; x < 12; x++) setSquare(x, y, 2);
    doc.objects.push(
      { id: 'o1', asset: 'user:red', pos: { x: 6.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 },
      { id: 'o2', asset: 'user:red', pos: { x: 9, y: 3 }, rotation: 45, scale: 1.5, flipX: false, z: 1 },
    );
    doc.walls.push({
      id: 'w1', points: [{ x: 5, y: 1 }, { x: 11, y: 1 }, { x: 11, y: 4 }], kinds: ['wall', 'door'], style: 'masonry', thickness: 'thick',
    });
    doc.walls.push({ id: 'w2', points: [{ x: 5, y: 4 }, { x: 8, y: 4 }], kinds: ['window'], style: 'wood', thickness: 'thin' });
    doc.lights.push({ id: 'l1', pos: { x: 8, y: 2.5 }, radius: 4, color: '#ffd9a0', intensity: 0.8 });
    app.setDoc(doc);
  });
  await pushPath(page, { id: 'p1', points: [{ x: 0.5, y: 3 }, { x: 4, y: 3.5 }, { x: 7, y: 6.5 }], ...(await page.evaluate(() => (window as any).__pathDefaults())) });
  await pushForest(page, 'f1', 8, 5, 12, 8);
  await page.evaluate(() => (window as any).__app.renderer.settled());
}

test('a converted update-1 map exports pixel-identical', async ({ page }) => {
  await openApp(page);
  if (process.env.UPDATE_GOLDEN) {
    await buildMap(page);
    const bytes: number[] = await page.evaluate(() => {
      const app = (window as any).__app;
      return Array.from((window as any).__project.saveProject(app.doc, app.library.userAssets()) as Uint8Array);
    });
    mkdirSync(FIXTURES, { recursive: true });
    writeFileSync(MAP_FILE, Buffer.from(bytes));
    writeFileSync(PNG_FILE, await exportPng(page));
    return;
  }
  await addSolidAsset(page, OBJECT.id, OBJECT.color);
  await page.evaluate(async (b) => {
    const app = (window as any).__app;
    const { doc } = (window as any).__project.loadProject(Uint8Array.from(b));
    app.setDoc(doc);
    await app.renderer.settled();
  }, Array.from(readFileSync(MAP_FILE)));
  const got = decodePng(await exportPng(page));
  const want = decodePng(readFileSync(PNG_FILE));
  expect([got.width, got.height]).toEqual([want.width, want.height]);
  let maxDiff = 0, differing = 0;
  for (let i = 0; i < want.data.length; i += 4) {
    let px = 0;
    for (let c = 0; c < 4; c++) px = Math.max(px, Math.abs(got.data[i + c] - want.data[i + c]));
    if (px) differing++;
    maxDiff = Math.max(maxDiff, px);
  }
  console.log(`layersCompat: ${differing} of ${want.data.length / 4} pixels differ, by at most ${maxDiff}`);
  // A different CPU may round the software renderer's maths differently by one level; nothing more.
  expect(maxDiff).toBeLessThanOrEqual(1);
});
