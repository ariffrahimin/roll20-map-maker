import { isOpen, itemLayer, layerIndex, lightsLayer, openInOrder, roofsLayer, wallsLayer } from '../model/layers';
import { openingId, segmentsNear } from '../model/openings';
import { buildPathIndex, type PathIndex } from '../model/pathGeometry';
import { roofAt } from '../model/roofs';
import type { ScatterInstance } from '../model/scatterPlace';
import { namesOf, noteBox, notesOf, textRow, type TextRow } from '../model/texts';
import type { Layer, Light, MapDoc, MapName, MapNote, MapPath, PlacedObject, ScatterArea, Vec2, Wall } from '../model/types';
import { cornerAt } from '../model/wallEdit';
import type { ToolContext } from './tools/tool';
import { SEGMENT_HIT } from './tools/wallTool';

/** One thing under the pointer. An opening is a door, window or opening; a corner's `id` is its first wall's. */
export type Hit =
  | { kind: 'note' | 'name' | 'roof' | 'light' | 'object' | 'opening' | 'area' | 'path'; id: string }
  | { kind: 'corner'; id: string; refs: { wallId: string; index: number }[] }
  | { kind: 'wall'; id: string; index: number };

/** Size in squares of an object, from its asset metadata (1 square if unknown). */
function footprint(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale'>): { w: number; h: number } {
  const m = ctx.lib.get(o.asset);
  return m ? { w: (m.width / m.pxPerSquare) * o.scale, h: (m.height / m.pxPerSquare) * o.scale } : { w: o.scale, h: o.scale };
}

/** True when `p` lies inside the object's rotated footprint. */
function covers(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale' | 'pos' | 'rotation'>, p: Vec2): boolean {
  return inBox(p, o.pos, footprint(ctx, o), o.rotation);
}

/** True when `p` lies in a box of this size round `middle`, turned by so many degrees. */
function inBox(p: Vec2, middle: Vec2, { w, h }: { w: number; h: number }, degrees = 0): boolean {
  const a = (-degrees * Math.PI) / 180;
  const dx = p.x - middle.x, dy = p.y - middle.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}

/** The notes (never less than 8 screen pixels from their middle) and then the names under `p`, unless they are hidden or locked, topmost first. */
export function* textsAt(ctx: ToolContext, p: Vec2): Generator<{ kind: 'names'; item: MapName } | { kind: 'notes'; item: MapNote }> {
  const { doc } = ctx, least = 16 / ctx.pxPerSquare();
  if (isOpen(textRow(doc, 'notes'))) for (const item of notesOf(doc).slice().reverse()) {
    const { w, h } = noteBox(item.number);
    if (inBox(p, item.pos, { w: Math.max(w, least), h: Math.max(h, least) })) yield { kind: 'notes', item };
  }
  if (isOpen(textRow(doc, 'names'))) for (const item of namesOf(doc).slice().reverse()) if (inBox(p, item.pos, ctx.nameBox(item), item.rotation)) yield { kind: 'names', item };
}
export const textAt = (ctx: ToolContext, p: Vec2) => textsAt(ctx, p).next().value ?? null;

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

/**
 * What lies under `p` on visible, unlocked layers, topmost first, worked out only as far as it is asked for. Notes and
 * names lie on everything, and roofs cover everything under them; scatter areas and paths draw below everything else. Beside a door it is the wall that
 * lies there: a door counts only where no other piece of wall is nearer.
 */
export function* hitsAt(ctx: ToolContext, p: Vec2): Generator<Hit> {
  for (const { kind, item } of textsAt(ctx, p)) yield { kind: kind === 'notes' ? 'note' : 'name', id: item.id };
  const { doc } = ctx, roof = isOpen(roofsLayer(doc)) ? roofAt(doc, p) : null;
  if (roof) yield { kind: 'roof', id: roof.id };
  for (const l of lightsAt(ctx, p)) yield { kind: 'light', id: l.id };
  for (const o of objectsAt(ctx, p)) yield { kind: 'object', id: o.id };
  const open = isOpen(wallsLayer(doc)), corner = open ? cornerAt(doc.walls, p, Math.max(0.12, 8 / ctx.pxPerSquare())) : null;
  if (corner) yield { kind: 'corner', id: corner.refs[0].wallId, refs: corner.refs };
  const segments = open ? segmentsNear(doc.walls, p, SEGMENT_HIT) : [], walls = new Set<Wall>();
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

/** The locked, visible layer, or row of names or notes, of the topmost thing under `p` that would be hit if nothing were locked; null when that thing is open, or nothing lies there. */
export function lockedAt(ctx: ToolContext, p: Vec2): Layer | TextRow | null {
  const { doc } = ctx, names = textRow(doc, 'names'), notes = textRow(doc, 'notes');
  if (![...doc.layers, names, notes].some((l) => l.locked && !l.hidden)) return null;
  const open: MapDoc = {
    ...doc, layers: doc.layers.map((l) => ({ ...l, locked: false })),
    ...(doc.names && { names: { ...doc.names, locked: false } }), ...(doc.notes && { notes: { ...doc.notes, locked: false } }),
  };
  // The App is the context: its methods stay where they are.
  const hit = hitAt(Object.create(ctx, { doc: { value: open } }) as ToolContext, p);
  if (!hit) return null;
  const on = (list: { id: string; layer?: string }[] = []) => itemLayer(doc, list.find((x) => x.id === hit.id)!);
  const layer = hit.kind === 'note' ? notes : hit.kind === 'name' ? names : hit.kind === 'roof' ? roofsLayer(doc) : hit.kind === 'light' ? lightsLayer(doc)
    : hit.kind === 'object' ? on(doc.objects) : hit.kind === 'area' ? on(doc.scatter) : hit.kind === 'path' ? on(doc.paths) : wallsLayer(doc);
  return layer?.locked ? layer : null;
}
