import { segmentsOf } from '../model/geometry';
import { isOpen, itemLayer, layerIndex, lightsLayer, openInOrder, roofsLayer, wallsLayer } from '../model/layers';
import { openingId } from '../model/openings';
import { buildPathIndex, type PathIndex } from '../model/pathGeometry';
import { roofAt } from '../model/roofs';
import type { ScatterInstance } from '../model/scatterPlace';
import type { Light, MapDoc, MapPath, PlacedObject, ScatterArea, Vec2, Wall } from '../model/types';
import { cornerAt } from '../model/wallEdit';
import { lookOf, wallWidth } from '../model/wallLook';
import type { ToolContext } from './tools/tool';
import { SEGMENT_HIT, distToSegment } from './tools/wallTool';

/** One thing under the pointer. An opening is a door, window or opening; a corner's `id` is its first wall's. */
export type Hit =
  | { kind: 'roof' | 'light' | 'object' | 'opening' | 'area' | 'path'; id: string }
  | { kind: 'corner'; id: string; refs: { wallId: string; index: number }[] }
  | { kind: 'wall'; id: string; index: number };

/** Size in squares of an object, from its asset metadata (1 square if unknown). */
function footprint(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale'>): { w: number; h: number } {
  const m = ctx.lib.get(o.asset);
  return m ? { w: (m.width / m.pxPerSquare) * o.scale, h: (m.height / m.pxPerSquare) * o.scale } : { w: o.scale, h: o.scale };
}

/** True when `p` lies inside the object's rotated footprint. */
function covers(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale' | 'pos' | 'rotation'>, p: Vec2): boolean {
  const { w, h } = footprint(ctx, o);
  const a = (-o.rotation * Math.PI) / 180;
  const dx = p.x - o.pos.x, dy = p.y - o.pos.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}

/** The lights whose dot is under `p` (never less than 8 screen pixels from its middle), the nearest first. */
function lightsAt(ctx: ToolContext, p: Vec2): Light[] {
  if (!isOpen(lightsLayer(ctx.doc))) return [];
  const reach = Math.max(0.16, 8 / ctx.pxPerSquare());
  return ctx.doc.lights.map((l) => ({ l, d: Math.hypot(l.pos.x - p.x, l.pos.y - p.y) })).filter(({ d }) => d <= reach).sort((a, b) => a.d - b.d).map(({ l }) => l);
}

/** The objects under `p` on visible, unlocked layers, topmost first: the higher layer wins, then the higher z, then the later one. */
function objectsAt(ctx: ToolContext, p: Vec2): PlacedObject[] {
  const { doc } = ctx, layer = (o: PlacedObject) => layerIndex(doc, itemLayer(doc, o)!.id);
  return doc.objects.filter((o) => isOpen(itemLayer(doc, o)) && covers(ctx, o, p)).reverse().sort((a, b) => layer(b) - layer(a) || b.z - a.z);
}

/** The topmost object under `p` on a visible, unlocked layer. */
export const hitObject = (ctx: ToolContext, p: Vec2): PlacedObject | null => objectsAt(ctx, p)[0] ?? null;

/** The areas owning a prop under `p`, topmost first: higher layers, then later areas, draw on top. */
function* areasAt(ctx: ToolContext, p: Vec2, instancesOf: (areaId: string) => ScatterInstance[]): Generator<ScatterArea> {
  for (const area of openInOrder(ctx.doc, ctx.doc.scatter ?? []).reverse()) {
    if (instancesOf(area.id).some((inst) => covers(ctx, inst, p))) yield area;
  }
}

/** The topmost area owning a prop under `p`, or null. */
export const hitAreaProp = (ctx: ToolContext, p: Vec2, instancesOf: (areaId: string) => ScatterInstance[]): ScatterArea | null =>
  areasAt(ctx, p, instancesOf).next().value ?? null;

const hitIndexes = new WeakMap<MapDoc, { list: MapPath[]; index: PathIndex }>();

/** The paths under `p` on visible, unlocked layers, topmost first: anywhere on the drawn path (ragged edge included), and never less than 4 screen pixels. */
function pathsAt(ctx: ToolContext, p: Vec2): Generator<MapPath> {
  const list = openInOrder(ctx.doc, ctx.doc.paths ?? []);
  let c = hitIndexes.get(ctx.doc);
  if (!c || c.list.length !== list.length || !c.list.every((x, i) => x === list[i])) {
    c = { list, index: buildPathIndex(list) };
    hitIndexes.set(ctx.doc, c);
  }
  return c.index.hits(p, 4 / ctx.pxPerSquare());
}

/** The topmost path under `p` on a visible, unlocked layer, or null. */
export const hitPath = (ctx: ToolContext, p: Vec2): MapPath | null => pathsAt(ctx, p).next().value ?? null;

/** The wall segments within reach of `p`, nearest first, a door or window winning a tie (at its end dots). */
function segmentsAt(ctx: ToolContext, p: Vec2): { wall: Wall; index: number; d: number }[] {
  if (!isOpen(wallsLayer(ctx.doc))) return [];
  const near: { wall: Wall; index: number; d: number }[] = [];
  for (const wall of ctx.doc.walls) {
    // Anywhere on the drawn wall counts, however thick it is.
    const reach = Math.max(SEGMENT_HIT, wallWidth(lookOf(wall)) / 2 + 0.04);
    segmentsOf(wall).forEach((s, index) => {
      const d = distToSegment(p, s.a, s.b);
      if (d <= reach) near.push({ wall, index, d: Math.round(d * 1e9) });
    });
  }
  const plain = (s: { wall: Wall; index: number }) => (s.wall.kinds[s.index] === 'wall' ? 1 : 0);
  return near.sort((a, b) => a.d - b.d || plain(a) - plain(b));
}

/** The wall segment under `p`: the nearest within reach, a door or window winning a tie. */
export const hitSegment = (ctx: ToolContext, p: Vec2): { wall: Wall; index: number } | null => segmentsAt(ctx, p)[0] ?? null;

/**
 * What lies under `p` on visible, unlocked layers, topmost first, worked out only as far as it is asked for. Roofs
 * cover everything under them; scatter areas and paths draw below everything else. Beside a door it is the wall that
 * lies there: a door counts only where no other piece of wall is nearer.
 */
export function* hitsAt(ctx: ToolContext, p: Vec2): Generator<Hit> {
  const { doc } = ctx, roof = isOpen(roofsLayer(doc)) ? roofAt(doc, p) : null;
  if (roof) yield { kind: 'roof', id: roof.id };
  for (const l of lightsAt(ctx, p)) yield { kind: 'light', id: l.id };
  for (const o of objectsAt(ctx, p)) yield { kind: 'object', id: o.id };
  const corner = isOpen(wallsLayer(doc)) ? cornerAt(doc.walls, p, Math.max(0.12, 8 / ctx.pxPerSquare())) : null;
  if (corner) yield { kind: 'corner', id: corner.refs[0].wallId, refs: corner.refs };
  const segments = segmentsAt(ctx, p), walls = new Set<Wall>();
  for (const { wall, index, d } of segments) if (d === segments[0].d && wall.kinds[index] !== 'wall') yield { kind: 'opening', id: openingId(wall, index) };
  for (const { wall, index } of segments) {
    if (walls.has(wall)) continue;
    walls.add(wall);
    yield { kind: 'wall', id: wall.id, index };
  }
  for (const a of areasAt(ctx, p, (id) => ctx.instancesOf(id))) yield { kind: 'area', id: a.id };
  for (const x of pathsAt(ctx, p)) yield { kind: 'path', id: x.id };
}

export const hitAt = (ctx: ToolContext, p: Vec2): Hit | null => hitsAt(ctx, p).next().value ?? null;
