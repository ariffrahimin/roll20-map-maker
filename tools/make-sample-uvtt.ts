/**
 * Generates samples/roll20-test.uvtt (and an identical .dd2vtt) to check Roll20's
 * Universal VTT import by hand: a 10x8 map with one room, a door, a window and a light.
 * The image has faint grid lines and dark bands under every wall so alignment is easy to judge.
 */
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { buildUvtt, serializeUvtt } from '../src/export/uvtt';
import { createMap } from '../src/model/mapDoc';
import type { Vec2, WallKind } from '../src/model/types';

const PPG = 70;
const doc = createMap({ name: 'Roll20 import test', width: 10, height: 8 });

const room: Vec2[] = [
  { x: 2, y: 2 }, { x: 5, y: 2 }, { x: 6, y: 2 }, { x: 8, y: 2 },
  { x: 8, y: 6 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 2, y: 6 }, { x: 2, y: 2 },
];
const kinds: WallKind[] = ['wall', 'window', 'wall', 'wall', 'wall', 'door', 'wall', 'wall'];
doc.walls.push({ id: 'room', points: room, kinds });
doc.lights.push({ id: 'light', pos: { x: 5, y: 4 }, radius: 4, color: '#ffd9a0', intensity: 1 });

const W = doc.width * PPG;
const H = doc.height * PPG;
const png = new PNG({ width: W, height: H });
type RGB = [number, number, number];
const set = (x: number, y: number, [r, g, b]: RGB) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = 255;
};
const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB) => {
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) set(x, y, c);
};

rect(0, 0, W, H, [222, 214, 196]); // floor
for (let g = 0; g <= doc.width; g++) rect(g * PPG - 1, 0, g * PPG + 1, H, [190, 180, 160]); // faint grid
for (let g = 0; g <= doc.height; g++) rect(0, g * PPG - 1, W, g * PPG + 1, [190, 180, 160]);
rect(0, 0, PPG, PPG, [40, 40, 40]); // top-left square marker

const BAND = 5; // half-width in px of the band drawn under each wall
const colours: Record<WallKind, RGB> = { wall: [30, 30, 30], door: [120, 70, 30], window: [120, 180, 230], opening: [222, 214, 196], secret: [138, 79, 208] };
for (let i = 0; i < kinds.length; i++) {
  const a = room[i], b = room[i + 1];
  rect(Math.min(a.x, b.x) * PPG - BAND, Math.min(a.y, b.y) * PPG - BAND,
       Math.max(a.x, b.x) * PPG + BAND, Math.max(a.y, b.y) * PPG + BAND, colours[kinds[i]]);
}
// Small sun marker where the light is.
for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 64) set(5 * PPG + x, 4 * PPG + y, [240, 190, 60]);

const image = PNG.sync.write(png).toString('base64');
const json = serializeUvtt(buildUvtt(doc, image, PPG));
writeFileSync('samples/roll20-test.uvtt', json);
writeFileSync('samples/roll20-test.dd2vtt', json);
console.log(`wrote samples/roll20-test.uvtt and .dd2vtt (${W}x${H} px, ${(json.length / 1024).toFixed(0)} KB)`);
