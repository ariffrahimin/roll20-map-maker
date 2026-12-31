import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { STARTER_PROPS } from '../../../src/assets/starterArt';
import { clipOfMap } from '../../../src/model/clipboard';
import type { AssetId } from '../../../src/model/types';
import { readPack } from '../../../src/packs/packFile';
import { clipSize } from '../../../src/rooms/roomMap';
import { HAUNTED_VALLEY_INFO } from '../../../tools/art/packs/hauntedValleyInfo';
import { buildPack } from '../../../tools/packs/buildPack';
import { ADVENTURE_NAMES } from '../art/adventureNames';

const DIR = join(__dirname, '../../../packs/haunted-valley'), SMALL = join(__dirname, '../../fixtures/small-pack.zip');
const read = (file: string) => (existsSync(join(DIR, file)) ? new Uint8Array(readFileSync(join(DIR, file))) : null);

describe('Haunted Valley', () => {
  const { zip, listing } = buildPack('haunted-valley', read), pack = readPack(zip, '0.10.0');
  const metas = new Map(pack.art.map(([id, a]) => [id, a.meta]));
  const piece = (id: string) => metas.get(`pack:haunted-valley:${id}`)!;

  test('is whole, and as its listing says', () => {
    expect(pack.info).toMatchObject({ id: 'haunted-valley', name: 'Haunted Valley', version: 1, needs: '0.10.0' });
    expect(listing).toMatchObject({ ...pack.info, pieces: 100, maps: 2, rooms: 5, size: zip.length, file: 'haunted-valley-1.zip', picture: 'haunted-valley-1.webp' });
    expect([pack.art.length, pack.maps.length, pack.rooms.length]).toEqual([100, 2, 5]);
    expect(pack.art.reduce((n, [, a]) => n + 1 + (a.more?.length ?? 0), 0)).toBe(112);
    expect(listing.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(zip.length).toBeLessThan(15_000_000);
  });

  test('shows a picture of itself, every map and every room', async () => {
    const size = async (b: Uint8Array | null) => { const { width, height, format } = await sharp(b!).metadata(); return { width, height, format }; };
    expect(await size(pack.cover)).toEqual({ width: 720, height: 450, format: 'webp' });
    for (const m of pack.maps) expect(await size(m.picture), m.name).toMatchObject({ width: 360, format: 'webp' });
    for (const r of pack.rooms) expect((await size(r.picture)).width, r.name).toBeGreaterThanOrEqual(300);
  });

  test('comes out the same every time', () => {
    expect(Buffer.from(buildPack('haunted-valley', read).zip).equals(Buffer.from(zip))).toBe(true);
  });

  test('its pictures are as large as it says', () => {
    const { entries } = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as { entries: { id: string; width: number; height: number }[] };
    for (const e of entries) expect([metas.get(e.id)!.width, metas.get(e.id)!.height], e.id).toEqual([e.width, e.height]);
  });

  test('its rooms are as large as their labels say', () => {
    const sizeOf = (id: AssetId) => {
      const m = metas.get(id), p = STARTER_PROPS[id.replace('starter:', '')];
      return m ? { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare } : p && { w: p.w, h: p.h };
    };
    for (const r of pack.rooms) expect(clipSize(clipOfMap(r.build())!, sizeOf), r.name).toEqual({ w: r.w, h: r.h });
  });

  test('has a name to read and words to find it by for every piece, and none from published adventures', () => {
    for (const m of metas.values()) {
      expect(m.name, m.id).toMatch(/^[A-Z][A-Za-z' -]+$/);
      expect(m.words?.length, m.id).toBeGreaterThan(0);
    }
    expect([piece('lords-throne').name, piece('twisted-tree').name, piece('burnt-cottage').name]).toEqual(["Lord's throne", 'Twisted tree', 'Burnt-out cottage']);
    expect(piece('crystal-ball-table').words).toEqual(expect.arrayContaining(['ritual', 'fortune', 'teller']));
    expect(strFromU8(unzipSync(zip)['pack.json'])).not.toMatch(ADVENTURE_NAMES);
  });

  test('gives rules only to pieces it has', () => {
    expect(Object.keys(HAUNTED_VALLEY_INFO).filter((k) => !piece(k))).toEqual([]);
    const having = (key: 'flat' | 'under' | 'outline') => [...metas.values()].filter((m) => m[key]).map((m) => m.id.split(':')[2]).sort();
    expect(having('flat')).toEqual(['bog-pool', 'chalk-circle', 'creeping-vines', 'crest-rug', 'fresh-grave', 'giant-web', 'open-grave', 'stepping-stones', 'summoning-circle', 'wolf-rug']);
    expect(having('under')).toEqual(['bog-pool', 'broken-footbridge', 'chalk-circle', 'crest-rug', 'open-grave', 'stepping-stones', 'summoning-circle', 'wolf-rug']);
    expect(having('outline')).toEqual(['burnt-cottage', 'mausoleum', 'old-house', 'pointed-tower', 'village-church']);
  });

  test('a cottage without a roof blocks sight at its walls only, and one can walk in by the door', () => {
    const [loop] = piece('burnt-cottage').outline!;
    const inside = (x: number, y: number) => {
      let c = false;
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const a = loop[i], b = loop[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
      }
      return c;
    };
    expect([inside(0, 0), inside(0, 2.8), inside(0, 2.9)]).toEqual([false, false, false]);
    expect([inside(-1.6, -2), inside(1.65, 0), inside(0, -2.85), inside(-1.2, 2.85), inside(1, 2.85)]).toEqual([true, true, true, true, true]);
  });
});

test("the small pack for the tests is up to date (make it with 'npm run pack -- --small')", () => {
  const zip = new Uint8Array(readFileSync(SMALL)), files = unzipSync(zip);
  const { zip: anew } = buildPack('small-pack', (f) => files[f] ?? files[`art/${f}`] ?? files[`art/${f.replace('-1.webp', '.webp')}`] ?? null);
  expect(Buffer.from(anew).equals(Buffer.from(zip))).toBe(true);
  expect(zip.length).toBeLessThan(500_000);
  const pack = readPack(zip, '0.10.0');
  expect([pack.art.length, pack.maps.length, pack.rooms.length, pack.art.filter(([, a]) => a.more?.length === 2).length]).toEqual([4, 2, 1, 1]);
  expect(pack.maps.map((m) => m.floors)).toEqual([1, 3]);
});
