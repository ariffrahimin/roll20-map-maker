import { STARTER_RUGS, starterVersions } from '../assets/starterArt';
import { addLight, addObject, addPath, addWall, batch } from './commands';
import { movedBy } from './geometry';
import type { Command } from './history';
import { blockedReason, itemLayer, layerById, lightsLayer, wallsLayer } from './layers';
import { clampPathPoint } from './pathStyles';
import { rugZ, topZ } from './rugs';
import { pruneSelection } from './selection';
import type { Layer, Light, MapDoc, MapPath, PlacedObject, Vec2, Wall } from './types';
import { versionOf } from './variants';

/** What Copy remembers: its own copies of the things, so later changes to the map don't reach it. */
export interface Clip {
  /** The map it was copied from, to tell a paste on the same map. */
  from: MapDoc;
  /** Objects and paths name the layer they were on. */
  objects: PlacedObject[];
  walls: Wall[];
  paths: MapPath[];
  lights: Light[];
}

/** A paste ready to apply, with the ids of the copies, or the reason there is none. */
export type Paste = { command: Command; ids: string[] } | { notice: string };

const copyPoints = (pts: Vec2[]): Vec2[] => pts.map((p) => ({ ...p }));

/** The picture version an object shows, written down: unwritten it follows from the id, and a copy's id is new. */
const versionShown = (o: PlacedObject): Pick<PlacedObject, 'variant'> => (starterVersions(o.asset) > 1 ? { variant: versionOf(o.asset, o.id, o.variant) } : {});

/**
 * Copies of the objects, walls, paths and lights among `ids`, except on hidden or locked layers.
 * `clip` is null when there are none; `leftOut` says that `ids` also had scatter areas or roofs,
 * which can't be copied.
 */
export function copyItems(doc: MapDoc, ids: string[]): { clip: Clip | null; leftOut: boolean } {
  const picked = new Set(pruneSelection(doc, ids));
  const take = <T extends { id: string }>(list: T[]): T[] => list.filter((x) => picked.has(x.id));
  const clip: Clip = {
    from: doc,
    objects: take(doc.objects).map((o) => ({ ...o, ...versionShown(o), pos: { ...o.pos }, layer: itemLayer(doc, o)?.id })),
    walls: take(doc.walls).map(({ room: _room, ...w }) => ({ ...w, points: copyPoints(w.points), kinds: [...w.kinds] })),
    paths: take(doc.paths ?? []).map((p) => ({ ...p, points: copyPoints(p.points), layer: itemLayer(doc, p)?.id })),
    lights: take(doc.lights).map((l) => ({ ...l, pos: { ...l.pos } })),
  };
  const n = clipIds(clip).length;
  return { clip: n ? clip : null, leftOut: picked.size > n };
}

/** Ids of what a clip holds, in the map it was copied from. */
export function clipIds(clip: Clip): string[] {
  return [...clip.objects, ...clip.paths, ...clip.walls, ...clip.lights].map((x) => x.id);
}

/** True when something in the clip can't go back to its own layer, so pasting needs an object layer to use instead. */
export function needsObjectLayer(doc: MapDoc, clip: Clip): boolean {
  return [...clip.objects, ...clip.paths].some((x) => !ownLayer(doc, clip, x));
}

function ownLayer(doc: MapDoc, clip: Clip, x: { layer?: string }): Layer | undefined {
  if (clip.from !== doc) return undefined;
  const l = layerById(doc, x.layer ?? '');
  return l?.kind === 'objects' ? l : undefined;
}

type Bounds = { x0: number; y0: number; x1: number; y1: number };

function boundsOf(points: Vec2[]): Bounds {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x);
    b.y0 = Math.min(b.y0, p.y); b.y1 = Math.max(b.y1, p.y);
  }
  return b;
}

/** What has to stay on the map. Paths don't count: rivers and roads run off it on purpose. */
const anchors = (clip: Clip): Vec2[] => [...clip.objects.map((o) => o.pos), ...clip.lights.map((l) => l.pos), ...clip.walls.flatMap((w) => w.points)];

/** Walls stay on whole squares, anything else on half ones, so nothing changes its place within a square. */
const stepOf = (clip: Clip): number => (clip.walls.length ? 1 : 0.5);

/**
 * The step nearest `want` that keeps `lo + step` and `hi + step` between 0 and `size`: a whole number
 * of `unit`s if one fits. Null when the group is larger than the map.
 */
function fitStep(want: number, lo: number, hi: number, size: number, unit: number): number | null {
  const min = -lo, max = size - hi;
  if (max < min - 1e-9) return null;
  const a = Math.ceil(min / unit - 1e-9) * unit, b = Math.floor(max / unit + 1e-9) * unit;
  return a <= b ? Math.min(b, Math.max(a, Math.round(want / unit) * unit)) : Math.min(max, Math.max(min, want));
}

/** Puts new objects on top of the map in their own order, but its rugs under the furniture that is there. */
function stack(doc: MapDoc, added: PlacedObject[]): void {
  const order = [...added].sort((a, b) => a.z - b.z);
  const rugs = order.filter((o) => STARTER_RUGS.has(o.asset));
  const all = { layers: doc.layers, objects: [...doc.objects] };
  for (const o of rugs) {
    o.z = rugZ(all, o.layer ?? '');
    all.objects.push(o);
  }
  let z = topZ(all);
  for (const o of order) if (!STARTER_RUGS.has(o.asset)) o.z = z++;
}

/** Copies of the clip moved by `d`, on top of everything else. */
function place(doc: MapDoc, clip: Clip, d: Vec2, objectLayer: string, newId: () => string, label: string): Paste {
  const layerFor = (x: { layer?: string }) => ownLayer(doc, clip, x)?.id ?? objectLayer;
  const needed = new Set<Layer | undefined>([...clip.objects, ...clip.paths].map((x) => layerById(doc, layerFor(x))));
  if (clip.walls.length) needed.add(wallsLayer(doc));
  if (clip.lights.length) needed.add(lightsLayer(doc));
  for (const l of needed) {
    const why = l && blockedReason(l);
    if (why) return { notice: why };
  }
  const objects = clip.objects.map((o): PlacedObject => ({ ...o, id: newId(), pos: movedBy(o.pos, d), layer: layerFor(o) }));
  stack(doc, objects);
  const paths = clip.paths.map((p): MapPath => ({ ...p, id: newId(), points: p.points.map((q) => clampPathPoint(movedBy(q, d), doc.width, doc.height)), layer: layerFor(p) }));
  const walls = clip.walls.map((w): Wall => ({ ...w, id: newId(), points: w.points.map((q) => movedBy(q, d)), kinds: [...w.kinds] }));
  const lights = clip.lights.map((l): Light => ({ ...l, id: newId(), pos: movedBy(l.pos, d) }));
  return {
    command: batch(label, [...objects.map(addObject), ...paths.map(addPath), ...walls.map(addWall), ...lights.map(addLight)]),
    ids: [...objects, ...paths, ...walls, ...lights].map((x) => x.id),
  };
}

/**
 * Adds copies with their middle at `at`, shifted back onto the map where they would leave it. Things
 * whose own layer can't be used go on `objectLayer`. A hidden or locked layer among those needed
 * stops all of it.
 */
export function pasteAt(doc: MapDoc, clip: Clip, at: Vec2, objectLayer: string, newId: () => string): Paste {
  const pts = anchors(clip), unit = stepOf(clip);
  const b = boundsOf(pts.length ? pts : clip.paths.flatMap((p) => p.points));
  const want = { x: at.x - (b.x0 + b.x1) / 2, y: at.y - (b.y0 + b.y1) / 2 };
  if (!pts.length) return place(doc, clip, { x: Math.round(want.x / unit) * unit, y: Math.round(want.y / unit) * unit }, objectLayer, newId, 'Paste');
  const x = fitStep(want.x, b.x0, b.x1, doc.width, unit), y = fitStep(want.y, b.y0, b.y1, doc.height, unit);
  if (x === null || y === null) return { notice: 'The copy is bigger than this map' };
  return place(doc, clip, { x, y }, objectLayer, newId, 'Paste');
}

/** Where Duplicate tries to put the copy, best first. */
const NEARBY: [number, number][] = [[1, 1], [-1, -1], [1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]];

/** Adds copies one square right and down of the originals (on their own map), or beside them another way where the map ends. */
export function duplicateItems(doc: MapDoc, clip: Clip, newId: () => string): Paste {
  const pts = anchors(clip), b = boundsOf(pts);
  const fits = ([x, y]: [number, number]) => b.x0 + x >= 0 && b.y0 + y >= 0 && b.x1 + x <= doc.width && b.y1 + y <= doc.height;
  let step = pts.length ? NEARBY.find(fits) : NEARBY[0];
  if (!step) {
    // Something partly off the map comes back onto it; a group as large as the map has nowhere to go.
    const x = fitStep(1, b.x0, b.x1, doc.width, stepOf(clip)), y = fitStep(1, b.y0, b.y1, doc.height, stepOf(clip));
    if (x === null || y === null || (!x && !y)) return { notice: 'There is no room for a copy on this map' };
    step = [x, y];
  }
  return place(doc, clip, { x: step[0], y: step[1] }, '', newId, 'Duplicate');
}
