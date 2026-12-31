// Checks the pictures of the art packs, in packs/<id>/ or a private pack's own folder, against their lists of pieces.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { KEY_CLEAR, KEY_RGB, PX_PER_SQUARE, patchScore, seamScore } from '../../../tools/art/clean';
import { PACKS } from '../../../tools/art/packs';
import { stemFor } from '../../../tools/art/pieces';
import { allJobs } from '../../../tools/art/plan';
import { picturesOf } from '../../../tools/packs/folder';
import { PRIVATE_PIECES, SOURCES } from '../../../tools/packs/sources';

type Entry = { file: string; id: string; version: number; width: number; height: number };

/** In MB. */
const most = (id: string) => (id in PRIVATE_PIECES ? 12 : 15);

describe.each(Object.entries({ ...PACKS, ...PRIVATE_PIECES }))('the pictures of %s', (id, pieces) => {
  const dir = picturesOf(id, join(__dirname, '../../..'));
  const jobs = allJobs(pieces).map((j) => ({ ...j, file: `${stemFor(j.piece, j.version)}.webp` }));
  const entries = (JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { entries: Entry[] }).entries;

  it('are all there, with those of its maps, its rooms and itself and nothing else, and not too large to download', () => {
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.includes('.') && f !== 'manifest.json').sort();
    const { maps, rooms } = SOURCES[id];
    const shown = ['cover.webp', ...maps.map((m) => `maps/${m.id}.webp`), ...rooms.map((r) => `rooms/${r.id}.webp`)];
    expect(files.map((f) => f.replaceAll('\\', '/'))).toEqual([...jobs.map((j) => j.file), ...shown].sort());
    expect(files.reduce((n, f) => n + statSync(join(dir, f)).size, 0)).toBeLessThanOrEqual(most(id) * 1024 * 1024);
  });

  it('are all in the list', () => {
    const wanted = jobs.map((j) => `${j.file} pack:${id}:${j.piece.name} ${j.version}`);
    expect(entries.map((e) => `${e.file} ${e.id} ${e.version}`).sort()).toEqual(wanted.sort());
  });

  it.each(jobs.map((j) => [j.file, j] as const))('%s has its size and is clean', async (file, { piece }) => {
    const { data, info } = await sharp(join(dir, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = info;
    const entry = entries.find((e) => e.file === file)!;
    expect([entry.width, entry.height]).toEqual([w, h]);
    if (piece.kind === 'texture') {
      const img = { width: w, height: h, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
      const seam = seamScore(img);
      expect([w, h]).toEqual([1536, 1536]);
      expect(seam.edge).toBeLessThanOrEqual(1.5 * seam.interior);
      expect(patchScore(img)).toBeLessThanOrEqual(0.12);
      return;
    }
    const px = piece.pxPerSquare ?? PX_PER_SQUARE;
    expect([w, h]).toEqual([piece.footprint.w * px, piece.footprint.h * px]);
    const [kr, kg, kb] = KEY_RGB[piece.key ?? 'magenta'];
    let onBorder = 0;
    let backdrop = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      if (data[i + 3] === 0) continue;
      const x = p % w;
      const y = (p - x) / w;
      if (y === 0 || y === h - 1 || (!piece.edgeToEdge && (x === 0 || x === w - 1))) onBorder++;
      if (Math.hypot(data[i] - kr, data[i + 1] - kg, data[i + 2] - kb) <= KEY_CLEAR) backdrop++;
    }
    expect({ onBorder, backdrop }).toEqual({ onBorder: 0, backdrop: 0 });
  });
});
