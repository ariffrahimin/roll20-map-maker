import { areaBox } from '../model/areas';
import { pasteBy, type Clip } from '../model/clipboard';
import { createMap } from '../model/mapDoc';
import type { AssetId, MapDoc } from '../model/types';

/** How large a picture is on the map, in squares; undefined when it isn't known. */
export type SizeOf = (asset: AssetId) => { w: number; h: number } | undefined;

const MAX_SIDE = 100;

interface Span { lo: number; hi: number }

/** The clip's things with their full size, across and down. */
function spans(clip: Clip, sizeOf: SizeOf): { x: Span; y: Span } {
  const x: Span = { lo: Infinity, hi: -Infinity }, y: Span = { lo: Infinity, hi: -Infinity };
  const add = (s: Span, lo: number, hi = lo) => { s.lo = Math.min(s.lo, lo); s.hi = Math.max(s.hi, hi); };
  for (const o of clip.objects) {
    const { w, h } = sizeOf(o.asset) ?? { w: 1, h: 1 }, a = (o.rotation * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const rx = (o.scale * (w * c + h * s)) / 2, ry = (o.scale * (w * s + h * c)) / 2;
    add(x, o.pos.x - rx, o.pos.x + rx);
    add(y, o.pos.y - ry, o.pos.y + ry);
  }
  for (const p of [...clip.walls.flatMap((w) => w.points), ...[...clip.lights, ...clip.names, ...clip.notes].map((l) => l.pos)]) { add(x, p.x); add(y, p.y); }
  // Roads and rivers may run far off the map: only what is on it counts.
  const on = (v: number, size: number) => Math.max(0, Math.min(size, v)), { width, height } = clip.from;
  for (const p of clip.paths) for (const q of p.points) {
    add(x, on(q.x - p.width / 2, width), on(q.x + p.width / 2, width));
    add(y, on(q.y - p.width / 2, height), on(q.y + p.width / 2, height));
  }
  for (const b of clip.areas.map(areaBox)) { add(x, b.x, b.x + b.w); add(y, b.y, b.y + b.h); }
  const r = clip.rooms;
  if (r) { add(x, r.x, r.x + r.w); add(y, r.y, r.y + r.h); }
  return { x, y };
}

/** The squares a clip covers: its rooms when it has any, else its things with their full size, at least 1 × 1. */
export function clipSize(clip: Clip, sizeOf: SizeOf): { w: number; h: number } {
  if (clip.rooms) return { w: clip.rooms.w, h: clip.rooms.h };
  const { x, y } = spans(clip, sizeOf), side = ({ lo, hi }: Span) => Math.max(1, Math.round(hi - lo));
  return { w: side(x), h: side(y) };
}

/** Where a small map starts and how long its side is: whole squares around `s` and one more, or, where a map can't be that large, what is on the map it is from. */
function sideOf(s: Span, size: number): { from: number; side: number } {
  const lo = Math.floor(s.lo + 1e-9) - 1, hi = Math.ceil(s.hi - 1e-9) + 1;
  if (hi - lo <= MAX_SIDE) return { from: lo, side: hi - lo };
  const from = Math.max(lo, 0);
  return { from, side: Math.min(hi, size) - from };
}

/**
 * The clip as a small map with a margin of one square, as far as a map's largest size allows. It is moved by whole
 * squares, so that everything keeps its place within its square. Never taken from a turned clip.
 */
export function mapOfClip(clip: Clip, name: string, sizeOf: SizeOf): MapDoc {
  const { x, y } = spans(clip, sizeOf), across = sideOf(x, clip.from.width), down = sideOf(y, clip.from.height);
  const doc = createMap({ name, width: across.side, height: down.side });
  // Beside the ground's own texture there may not be a place for all of the floor's.
  if (clip.rooms) doc.layers = [doc.layers[0], { id: 'floor', kind: 'paint', name: 'Floor' }, ...doc.layers.slice(1)];
  let n = 0;
  const done = pasteBy(doc, clip, { x: 0 - across.from, y: 0 - down.from }, { objects: 'objects', paint: clip.rooms ? 'floor' : 'base' }, () => `r${n++}`);
  if ('notice' in done) throw new Error(done.notice);
  done.command.do(doc);
  return doc;
}
