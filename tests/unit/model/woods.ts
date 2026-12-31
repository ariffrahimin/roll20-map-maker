import { AssetLibrary } from '../../../src/assets/library';
import { CELLS_PER_SQUARE, emptyMask, stamp, writeCells } from '../../../src/model/scatterMask';
import { placeArea } from '../../../src/model/scatterPlace';
import { DEFAULT_SETTINGS, PRESETS } from '../../../src/model/scatterPresets';
import type { MapDoc, ScatterArea, Vec2 } from '../../../src/model/types';
import { versionOf } from '../../../src/model/variants';
import type { Platform } from '../../../src/platform/types';

export async function starterLibrary(): Promise<AssetLibrary> {
  const lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
  return lib;
}

/** A lopsided wood around `x`, `y`, some `2.5 * r` squares across: no turn and no mirror of it looks like another. */
export function wood(doc: MapDoc, id: string, x: number, y: number, r = 1, more: Partial<ScatterArea> = {}): ScatterArea {
  const mask = emptyMask(doc);
  stamp(doc, mask, { x, y }, 2 * r, 1);
  stamp(doc, mask, { x: x + r, y: y + r / 4 }, r, 1);
  stamp(doc, mask, { x: x - r / 2, y: y - r }, r / 2, 1);
  return { id, ...DEFAULT_SETTINGS, picks: PRESETS.forest.map((p) => ({ ...p })), density: 1, seed: 7, mask, ...more };
}

/** Trees all over the squares from `x0`, `y0` up to `x1`, `y1`, which need not be whole ones. */
export function grove(doc: MapDoc, id: string, x0: number, y0: number, x1: number, y1: number, more: Partial<ScatterArea> = {}): ScatterArea {
  const mask = emptyMask(doc), [x, y, right, bottom] = [x0, y0, x1, y1].map((v) => v * CELLS_PER_SQUARE), r = { x, y, w: right - x, h: bottom - y };
  writeCells(doc, mask, r, new Uint8Array(r.w * r.h).fill(1));
  return { ...wood(doc, id, 0, 0, 1, more), mask };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6 + 0;

/** An area's props as seen from `from`, as text: picture and which drawing of it, place, turn, size and flip. */
export function props(doc: MapDoc, a: ScatterArea, lib: AssetLibrary, from: Vec2 = { x: 0, y: 0 }, inside: (p: Vec2) => boolean = () => true): string[] {
  const seen = placeArea(doc, a, lib).map((i) => ({ ...i, pos: { x: i.pos.x - from.x, y: i.pos.y - from.y } })).filter((i) => inside(i.pos));
  return seen.map((i) => [i.asset, versionOf(i.asset, `${a.look ?? a.id}:${i.key}`), round(i.pos.x), round(i.pos.y), round(i.rotation), round(i.scale), i.flipX].join(' ')).sort();
}
