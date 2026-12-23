// Checks the committed painted starter set in src/assets/starter/ against the plan's constraints.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { KEY_CLEAR, KEY_RGB, PX_PER_SQUARE, patchScore, seamScore, type Img, type Key } from '../../../tools/art/clean';
import { PIECES, stemFor } from '../../../tools/art/pieces';
import { DUNGEON, DUNGEON_TEXTURES } from './dungeonSet';
import { FURNITURE } from './furnitureSet';
import { OUTDOORS } from './outdoorSet';

const DIR = join(__dirname, '../../../src/assets/starter');
const TEXTURE_PX = 1536;

type Entry = { file: string; id: string; version: number; width: number; height: number; key?: Key };

const manifest = (): Entry[] => (JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as { entries: Entry[] }).entries;

const entryFor = (name: string, version: number): Entry => {
  const e = manifest().find((m) => m.id === `starter:${name}` && m.version === version);
  if (!e) throw new Error(`no manifest entry for ${name} version ${version}`);
  return e;
};

async function load(file: string): Promise<Img> {
  const { data, info } = await sharp(join(DIR, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

const files = (): string[] => PIECES.flatMap((p) => Array.from({ length: p.versions }, (_, i) => `${stemFor(p, i + 1)}.webp`));
const textures = PIECES.filter((p) => p.kind === 'texture');
const props = PIECES.filter((p) => p.kind === 'prop');
const propJobs = props.flatMap((p) => Array.from({ length: p.versions }, (_, i) => ({ piece: p, version: i + 1 })));

test('every starter piece has its files', () => {
  // 12 ground and 4 roof textures, 23 prop images (tree, bush, rock 3 each; crate, barrel 2 each; 10 props with 1),
  // 9 building pieces, 30 dungeon images, 25 pieces of furniture and 22 outdoor images
  expect(textures).toHaveLength(16);
  expect(propJobs).toHaveLength(109);
  expect(manifest().filter((e) => e.key !== undefined)).toHaveLength(109);
  for (const f of files()) expect(existsSync(join(DIR, f)), f).toBe(true);
  expect(existsSync(join(DIR, 'manifest.json'))).toBe(true);
  // no extra versions beyond the plan's counts
  const webps = readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort();
  expect(webps).toEqual([...files()].sort());
});

test('the outdoor pictures add at most 3 MB', () => {
  const outdoors = propJobs.filter((j) => j.piece.name in OUTDOORS);
  expect(outdoors).toHaveLength(22);
  expect(outdoors.reduce((sum, j) => sum + statSync(join(DIR, `${stemFor(j.piece, j.version)}.webp`)).size, 0)).toBeLessThan(3 * 1024 * 1024);
});

test('manifest sizes match the files', async () => {
  const entries = manifest();
  expect(entries).toHaveLength(files().length);
  for (const e of entries) {
    const meta = await sharp(join(DIR, e.file)).metadata();
    expect([meta.width, meta.height], e.file).toEqual([e.width, e.height]);
  }
});

test('props fit their footprint', async () => {
  for (const { piece, version } of propJobs) {
    const meta = await sharp(join(DIR, `${stemFor(piece, version)}.webp`)).metadata();
    const { w, h } = piece.footprint;
    expect((meta.width ?? 0) * h, piece.name).toBe((meta.height ?? 0) * w);
    expect((meta.width ?? 0) / w, piece.name).toBeGreaterThanOrEqual(piece.pxPerSquare ?? PX_PER_SQUARE);
  }
});

describe('textures are 1536 square and tile', () => {
  test.each(textures.map((t) => t.name))('%s', async (name) => {
    const img = await load(`${name}.webp`);
    expect([img.width, img.height]).toEqual([TEXTURE_PX, TEXTURE_PX]);
    const seam = seamScore(img);
    expect(seam.edge).toBeLessThanOrEqual(1.5 * seam.interior);
    expect(patchScore(img)).toBeLessThanOrEqual(0.12);
  });
});

describe('props are clean cut-outs', () => {
  test.each(propJobs.map((j) => [stemFor(j.piece, j.version), j] as const))('%s', async (stem, { piece, version }) => {
    const img = await load(`${stem}.webp`);
    const { width: w, height: h, data } = img;
    const sidesExempt = piece.edgeToEdge === true;
    let borderVisible = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const onTopBottom = y === 0 || y === h - 1;
        const onSides = x === 0 || x === w - 1;
        if ((onTopBottom || (onSides && !sidesExempt)) && data[(y * w + x) * 4 + 3] > 0) borderVisible++;
      }
    }
    expect(borderVisible, 'visible pixels on the border').toBe(0);
    const key = entryFor(piece.name, version).key;
    expect(key).toBeDefined();
    const [kr, kg, kb] = KEY_RGB[key as Key];
    let near = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && Math.hypot(data[i] - kr, data[i + 1] - kg, data[i + 2] - kb) <= KEY_CLEAR) near++;
    }
    expect(near, 'visible pixels near the key colour').toBe(0);
  });
});

test('the set stays under 30 MB', () => {
  const total = readdirSync(DIR).reduce((n, f) => n + statSync(join(DIR, f)).size, 0);
  expect(total).toBeLessThanOrEqual(30 * 1024 * 1024);
});

test('the dungeon pack adds at most 3 MB', () => {
  const names = [...Object.keys(DUNGEON), ...DUNGEON_TEXTURES];
  const sizes = PIECES.filter((p) => names.includes(p.name))
    .flatMap((p) => Array.from({ length: p.versions }, (_, i) => statSync(join(DIR, `${stemFor(p, i + 1)}.webp`)).size));
  expect(sizes).toHaveLength(32);
  expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(3 * 1024 * 1024);
});

test('the furniture adds at most 3 MB', () => {
  const total = Object.keys(FURNITURE).reduce((n, name) => n + statSync(join(DIR, `${name}.webp`)).size, 0);
  expect(total).toBeLessThanOrEqual(3 * 1024 * 1024);
});
