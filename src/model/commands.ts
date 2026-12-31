import type { Command } from './history';
import { baseGround, baseLayer, ensureGround, itemLayer, layerById } from './layers';
import { writeGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import { roofCode, roofGroupById, withRoofs, type RoofMaterial } from './roofs';
import { writeCells, type CellRect } from './scatterMask';
import { KIND_NAME } from './openings';
import { type AssetId, type CaveState, type Light, type MapDoc, type MapPath, type PaintLayer, type PathSettings, type ScatterArea, type PlacedObject, type RoomState, type Vec2, type Wall, type WallKind } from './types';

const byId = <T extends { id: string }>(list: T[], id: string): T => {
  const item = list.find((x) => x.id === id);
  if (!item) throw new Error(`No item with id ${id}`);
  return item;
};

/**
 * Move one mask pixel's weights toward `slot` by `amount` (0..1), keeping the sum at 255.
 * Other slots shrink in proportion. Rounding error goes to the largest other slot.
 */
export function paintWeights(px: number[], slot: number, amount: number): number[] {
  const cur = px[slot];
  if (cur >= 255 || amount <= 0) return [...px];
  const t = cur + Math.min(1, amount) * (255 - cur);
  const k = (255 - t) / (255 - cur);
  const out = px.map((w, i) => (i === slot ? Math.round(t) : Math.round(w * k)));
  let total = 0;
  for (const w of out) total += w;
  const diff = 255 - total;
  if (diff !== 0) {
    let target = -1;
    for (let i = 0; i < out.length; i++) if (i !== slot && out[i] > 0 && (target < 0 || out[i] > out[target])) target = i;
    if (target < 0) target = slot;
    out[target] += diff;
  }
  return out;
}

/** The paint layer with this id (the base layer when `layerId` is missing). */
function paintLayerOf(d: MapDoc, layerId?: string): PaintLayer {
  const l = layerId === undefined ? baseLayer(d) : layerById(d, layerId);
  if (!l || l.kind !== 'paint') throw new Error(`No paint layer ${layerId}`);
  return l;
}

/** One stroke's weights before and after, on a paint layer (the base layer when `layerId` is missing). */
/**
 * Paints one mask pixel of an upper paint layer, whose weights sum to its coverage (0..255): the part
 * left over (255 - sum) is a ninth, "empty" weight, and `paintWeights` moves toward `slot`, or toward
 * empty for 'erase'. The sum never passes 255.
 */
export function paintCoverage(px: number[], slot: number | 'erase', amount: number): number[] {
  const empty = 255 - px.reduce((a, b) => a + b, 0);
  return paintWeights([...px, empty], slot === 'erase' ? px.length : slot, amount).slice(0, px.length);
}

export function paintGround(rect: GroundRect, before: GroundPatch, after: GroundPatch, layerId?: string): Command {
  return {
    label: 'Paint ground',
    bytes: before[0].byteLength + before[1].byteLength + after[0].byteLength + after[1].byteLength,
    do: (d) => writeGroundRect(d, rect, after, ensureGround(d, paintLayerOf(d, layerId))),
    undo: (d) => writeGroundRect(d, rect, before, ensureGround(d, paintLayerOf(d, layerId))),
  };
}

export function addObject(o: PlacedObject): Command {
  return {
    label: 'Place object',
    do: (d) => void d.objects.push(o),
    undo: (d) => void d.objects.splice(d.objects.findIndex((x) => x.id === o.id), 1),
  };
}

export function updateObject(id: string, patch: Partial<PlacedObject>): Command {
  let prev: Partial<PlacedObject> = {};
  return {
    label: 'Change object',
    do: (d) => {
      const o = byId(d.objects, id);
      prev = Object.fromEntries(Object.keys(patch).map((k) => [k, o[k as keyof PlacedObject]]));
      Object.assign(o, patch);
    },
    undo: (d) => void Object.assign(byId(d.objects, id), prev),
  };
}

export function deleteObjects(ids: string[]): Command {
  let removed: { index: number; obj: PlacedObject }[] = [];
  return {
    label: 'Delete objects',
    do: (d) => {
      removed = [];
      d.objects.forEach((obj, index) => ids.includes(obj.id) && removed.push({ index, obj }));
      d.objects = d.objects.filter((o) => !ids.includes(o.id));
    },
    undo: (d) => {
      for (const { index, obj } of removed) d.objects.splice(index, 0, obj);
    },
  };
}

/** One place, or all the way, over (`up`, `top`) or under what else there is. */
export type OrderWay = 'up' | 'down' | 'top' | 'bottom';

/**
 * Moves the objects `ids` over or under the others on their own layer, as one step. They keep their order among each
 * other, so one with nothing but picked objects beyond it stays. Null when nothing moves.
 */
export function reorderObjects(doc: MapDoc, ids: Iterable<string>, way: OrderWay): Command | null {
  const picked = new Set(ids), up = way === 'up' || way === 'top', isPicked = (o: PlacedObject) => picked.has(o.id);
  const layers = new Map<string | undefined, PlacedObject[]>();
  for (const o of doc.objects) {
    const id = itemLayer(doc, o)?.id, list = layers.get(id);
    if (list) list.push(o);
    else layers.set(id, [o]);
  }
  const before = new Map<string, number>(), after = new Map<string, number>();
  for (const list of layers.values()) {
    if (!list.some(isPicked)) continue;
    const now = list.sort((a, b) => a.z - b.z), zs = now.map((o) => o.z);
    // Both from the end they move to.
    if (up) now.reverse();
    const next = way === 'top' || way === 'bottom' ? [...now.filter(isPicked), ...now.filter((o) => !isPicked(o))] : [...now];
    if (way === 'up' || way === 'down') for (let i = 1; i < next.length; i++) if (isPicked(next[i]) && !isPicked(next[i - 1])) [next[i - 1], next[i]] = [next[i], next[i - 1]];
    if (next.every((o, i) => o === now[i])) continue;
    if (up) next.reverse();
    // The layer's own numbers, dealt out anew; where two are the same, the upper one gets a larger one.
    let z = -Infinity;
    next.forEach((o, i) => {
      z = Math.max(zs[i], z + 1);
      if (z === o.z) return;
      before.set(o.id, o.z);
      after.set(o.id, z);
    });
  }
  if (!after.size) return null;
  const put = (to: Map<string, number>) => (d: MapDoc) => { for (const o of d.objects) o.z = to.get(o.id) ?? o.z; };
  return { label: 'Reorder objects', do: put(after), undo: put(before) };
}

export function addWall(w: Wall): Command {
  return {
    label: 'Draw wall',
    do: (d) => void d.walls.push(w),
    undo: (d) => void d.walls.splice(d.walls.findIndex((x) => x.id === w.id), 1),
  };
}

// A wall's `points` and `kinds` are never changed in place: another version of the wall, held by an undo step, may share them.
export function setSegmentKind(wallId: string, index: number, kind: WallKind): Command {
  let prev: WallKind[] = [];
  return {
    label: `Make ${KIND_NAME[kind]}`,
    do: (d) => {
      const w = byId(d.walls, wallId);
      prev = w.kinds;
      w.kinds = prev.map((k, i) => (i === index ? kind : k));
    },
    undo: (d) => void (byId(d.walls, wallId).kinds = prev),
  };
}

/** Splits segment `index` of a wall so that start→end (lying on it) becomes `kind`; the rest keeps its kind. */
export function placeOpening(wallId: string, index: number, start: Vec2, end: Vec2, kind: WallKind): Command {
  let prev: { points: Vec2[]; kinds: WallKind[] } | null = null;
  const same = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
  return {
    label: `Make ${KIND_NAME[kind]}`,
    do: (d) => {
      const w = byId(d.walls, wallId);
      prev = { points: w.points, kinds: w.kinds };
      const a = w.points[index], b = w.points[index + 1], old = w.kinds[index];
      // a→start keeps the old kind, start→end becomes `kind`, end→b keeps the old kind.
      const newPoints: Vec2[] = [];
      const newKinds: WallKind[] = [];
      if (!same(a, start)) { newPoints.push(start); newKinds.push(old); }
      newKinds.push(kind);
      if (!same(end, b)) { newPoints.push(end); newKinds.push(old); }
      w.points = [...w.points.slice(0, index + 1), ...newPoints, ...w.points.slice(index + 1)];
      w.kinds = [...w.kinds.slice(0, index), ...newKinds, ...w.kinds.slice(index + 1)];
    },
    undo: (d) => {
      const w = byId(d.walls, wallId);
      w.points = prev!.points;
      w.kinds = prev!.kinds;
    },
  };
}

/** Sets the style and/or thickness of the listed walls, as one step. Undo restores each wall's own values. */
export function setWallLook(ids: string[], patch: Partial<Pick<Wall, 'style' | 'thickness'>>): Command {
  const prev = new Map<string, Pick<Wall, 'style' | 'thickness'>>();
  /** Sets or, for undefined, removes the fields `patch` names. */
  const put = (w: Wall, v: Pick<Wall, 'style' | 'thickness'>) => {
    if ('style' in patch && patch.style !== undefined) { if (v.style === undefined) delete w.style; else w.style = v.style; }
    if ('thickness' in patch && patch.thickness !== undefined) { if (v.thickness === undefined) delete w.thickness; else w.thickness = v.thickness; }
  };
  return {
    label: 'Change wall style',
    do: (d) => {
      for (const w of d.walls) {
        if (!ids.includes(w.id)) continue;
        prev.set(w.id, { style: w.style, thickness: w.thickness });
        put(w, patch);
      }
    },
    undo: (d) => {
      for (const w of d.walls) {
        const p = prev.get(w.id);
        if (p) put(w, p);
      }
    },
  };
}

/** Puts `next` in place of the wall with its id (geometry, kinds and room link). */
export function replaceWall(next: Wall, label: string): Command {
  let prev: Wall | null = null;
  const swap = (d: MapDoc, w: Wall) => {
    const i = d.walls.findIndex((x) => x.id === w.id);
    if (i < 0) throw new Error(`No item with id ${w.id}`);
    const old = d.walls[i];
    d.walls[i] = w;
    return old;
  };
  return {
    label,
    do: (d) => void (prev = swap(d, next)),
    undo: (d) => void swap(d, prev!),
  };
}

export function deleteWall(id: string): Command {
  let removed: { index: number; wall: Wall } | null = null;
  return {
    label: 'Delete wall',
    do: (d) => {
      const index = d.walls.findIndex((w) => w.id === id);
      removed = { index, wall: d.walls[index] };
      d.walls.splice(index, 1);
    },
    undo: (d) => void (removed && d.walls.splice(removed.index, 0, removed.wall)),
  };
}

export function addLight(l: Light): Command {
  return {
    label: 'Add light',
    do: (d) => void d.lights.push(l),
    undo: (d) => void d.lights.splice(d.lights.findIndex((x) => x.id === l.id), 1),
  };
}

export function updateLight(id: string, patch: Partial<Light>): Command {
  let prev: Partial<Light> = {};
  return {
    label: 'Change light',
    do: (d) => {
      const l = byId(d.lights, id);
      prev = Object.fromEntries(Object.keys(patch).map((k) => [k, l[k as keyof Light]]));
      Object.assign(l, patch);
    },
    undo: (d) => void Object.assign(byId(d.lights, id), prev),
  };
}

export function deleteLight(id: string): Command {
  let removed: { index: number; light: Light } | null = null;
  return {
    label: 'Delete light',
    do: (d: MapDoc) => {
      const index = d.lights.findIndex((l) => l.id === id);
      removed = { index, light: d.lights[index] };
      d.lights.splice(index, 1);
    },
    undo: (d: MapDoc) => void (removed && d.lights.splice(removed.index, 0, removed.light)),
  };
}

/** Several commands as one undo step. */
export function batch(label: string, commands: Command[]): Command {
  return {
    label,
    /** Read after `do`: some commands only know their size then. */
    get bytes() { return commands.reduce((n, c) => n + (c.bytes ?? 0), 0); },
    do: (d) => commands.forEach((c) => c.do(d)),
    undo: (d) => [...commands].reverse().forEach((c) => c.undo(d)),
  };
}

/** Puts a texture in (or clears) a slot of a paint layer (the base layer when `layerId` is missing). */
export function setGroundSlot(slot: number, asset: AssetId | null, layerId?: string): Command {
  let prev: AssetId | null = null;
  return {
    label: 'Change ground texture',
    do: (d) => {
      const g = ensureGround(d, paintLayerOf(d, layerId));
      prev = g.slots[slot];
      g.slots[slot] = asset;
    },
    undo: (d) => void (ensureGround(d, paintLayerOf(d, layerId)).slots[slot] = prev),
  };
}

/** Turn texture borders on or off. Undo restores the previous value, including "not set". */
export function setBorders(on: boolean): Command {
  let had = false;
  let prev: boolean | undefined;
  return {
    label: on ? 'Turn texture borders on' : 'Turn texture borders off',
    do: (d) => {
      const g = baseGround(d);
      had = 'borders' in g;
      prev = g.borders;
      g.borders = on;
    },
    undo: (d) => {
      const g = baseGround(d);
      if (had) g.borders = prev;
      else delete g.borders;
    },
  };
}

/** Memory a room state holds. */
export const roomBytes = (r: RoomState | undefined) => (r ? r.ids.byteLength + r.h.byteLength + r.v.byteLength + (r.roofs?.byteLength ?? 0) : 0);

/** One undo step for a room change: the new room state and the reconciled wall list. */
export function setRooms(next: RoomState | undefined, walls: Wall[]): Command {
  let prev: { rooms: RoomState | undefined; had: boolean; walls: Wall[] } | null = null;
  const c: Command = {
    label: 'Change rooms',
    bytes: roomBytes(next) + 64 * walls.length,
    do: (d) => {
      prev = { rooms: d.rooms, had: 'rooms' in d, walls: d.walls };
      // Counts what the step holds: both room states and both wall lists.
      c.bytes = roomBytes(prev.rooms) + roomBytes(next) + 64 * (prev.walls.length + walls.length);
      d.rooms = next;
      d.walls = walls;
    },
    undo: (d) => {
      if (prev!.had) d.rooms = prev!.rooms; else delete d.rooms;
      d.walls = prev!.walls;
    },
  };
  return c;
}

/** Gives whole roofs another material, or removes them (the rooms stay): one step, or null when there is no such roof. */
export function setRoofMaterial(doc: MapDoc, groupIds: string | string[], material: RoofMaterial | null): Command | null {
  const groups = (Array.isArray(groupIds) ? groupIds : [groupIds]).map((id) => roofGroupById(doc, id)).filter((g) => g !== null);
  if (!groups.length || !doc.rooms) return null;
  const c = setRooms(withRoofs(doc.rooms, groups.flatMap((g) => g.squares), roofCode(material)), doc.walls);
  c.label = material ? 'Change roof' : 'Remove roof';
  return c;
}

/** Replaces the map's cave (undefined: none). */
export function setCave(next: CaveState | undefined, label = 'Change cave'): Command {
  let prev: CaveState | undefined;
  const put = (d: MapDoc, c: CaveState | undefined) => {
    if (c) d.cave = c; else delete d.cave;
  };
  return {
    label,
    bytes: next?.mask.length ?? 0,
    do: (d) => {
      prev = d.cave;
      put(d, next);
    },
    undo: (d) => put(d, prev),
  };
}

/** Replaces the area at `id` with a shallow copy so renderers can detect the change by reference. */
function touchArea(d: MapDoc, id: string, patch?: Partial<ScatterArea>): ScatterArea {
  const i = d.scatter?.findIndex((a) => a.id === id) ?? -1;
  if (i < 0) throw new Error(`No scatter area ${id}`);
  const next = { ...d.scatter![i], ...patch };
  d.scatter![i] = next;
  return next;
}

export function addArea(a: ScatterArea): Command {
  let had = false;
  return {
    label: 'Add scatter area',
    bytes: a.mask.length,
    do: (d) => {
      had = 'scatter' in d;
      (d.scatter ??= []).push(a);
    },
    undo: (d) => {
      d.scatter = d.scatter!.filter((x) => x.id !== a.id);
      if (!had && d.scatter.length === 0) delete d.scatter;
    },
  };
}

export function deleteArea(id: string): Command {
  let removed: { index: number; area: ScatterArea; had: boolean } | null = null;
  const c: Command = {
    label: 'Delete scatter area',
    do: (d) => {
      const index = d.scatter?.findIndex((a) => a.id === id) ?? -1;
      if (index < 0) throw new Error(`No scatter area ${id}`);
      removed = { index, area: d.scatter![index], had: 'scatter' in d };
      c.bytes = removed.area.mask.length;
      d.scatter!.splice(index, 1);
      if (d.scatter!.length === 0) delete d.scatter;
    },
    undo: (d) => {
      (d.scatter ??= []).splice(removed!.index, 0, removed!.area);
    },
  };
  return c;
}

/** Puts `after` where `before` is in the list of areas, or takes `before` away when it is null. */
export function replaceArea(before: ScatterArea, after: ScatterArea | null, label = 'Change scatter area'): Command {
  let index = -1;
  return {
    label,
    bytes: before.mask.length,
    do: (d) => {
      index = d.scatter?.findIndex((a) => a.id === before.id) ?? -1;
      if (index < 0) throw new Error(`No scatter area ${before.id}`);
      d.scatter!.splice(index, 1, ...(after ? [after] : []));
      if (d.scatter!.length === 0) delete d.scatter;
    },
    undo: (d) => {
      (d.scatter ??= []).splice(index, after ? 1 : 0, before);
    },
  };
}

export function updateArea(
  id: string,
  patch: Partial<Pick<ScatterArea, 'preset' | 'picks' | 'density' | 'sizeMin' | 'sizeMax' | 'seed'>>,
): Command {
  let prev: Partial<ScatterArea> = {};
  return {
    label: 'Change scatter area',
    do: (d) => {
      const cur = d.scatter?.find((a) => a.id === id);
      if (!cur) throw new Error(`No scatter area ${id}`);
      prev = {};
      for (const k of Object.keys(patch) as (keyof typeof patch)[]) (prev as Record<string, unknown>)[k] = cur[k];
      touchArea(d, id, patch);
    },
    undo: (d) => {
      touchArea(d, id, prev);
    },
  };
}

/** One brush stroke: only the changed cell rectangle is stored (before and after). */
export function paintArea(id: string, r: CellRect, before: Uint8Array, after: Uint8Array): Command {
  return {
    label: 'Paint scatter area',
    bytes: before.length + after.length,
    do: (d) => {
      const a = touchArea(d, id);
      writeCells(d, a.mask, r, after);
    },
    undo: (d) => {
      const a = touchArea(d, id);
      writeCells(d, a.mask, r, before);
    },
  };
}

/** Replaces the path at `id` with a shallow copy so renderers can detect the change by reference. */
function touchPath(d: MapDoc, id: string, patch?: Partial<MapPath>): MapPath {
  const i = d.paths?.findIndex((p) => p.id === id) ?? -1;
  if (i < 0) throw new Error(`No path ${id}`);
  const next = { ...d.paths![i], ...patch };
  d.paths![i] = next;
  return next;
}

const POINT_BYTES = 16;

const copyPoints = (pts: Vec2[]): Vec2[] => pts.map((q) => ({ x: q.x, y: q.y }));

export function addPath(path: MapPath): Command {
  const p: MapPath = { ...path, points: copyPoints(path.points) };
  let had = false;
  return {
    label: 'Add path',
    bytes: POINT_BYTES * p.points.length,
    do: (d) => {
      had = 'paths' in d;
      (d.paths ??= []).push(p);
    },
    undo: (d) => {
      d.paths = d.paths!.filter((x) => x.id !== p.id);
      if (!had && d.paths.length === 0) delete d.paths;
    },
  };
}

export function deletePath(id: string): Command {
  let removed: { index: number; path: MapPath } | null = null;
  const c: Command = {
    label: 'Delete path',
    do: (d) => {
      const index = d.paths?.findIndex((p) => p.id === id) ?? -1;
      if (index < 0) throw new Error(`No path ${id}`);
      removed = { index, path: d.paths![index] };
      c.bytes = POINT_BYTES * removed.path.points.length;
      d.paths!.splice(index, 1);
      if (d.paths!.length === 0) delete d.paths;
    },
    undo: (d) => {
      (d.paths ??= []).splice(removed!.index, 0, removed!.path);
    },
  };
  return c;
}

export function updatePath(id: string, patch: Partial<PathSettings>): Command {
  let prev: Partial<MapPath> = {};
  return {
    label: 'Change path',
    do: (d) => {
      const cur = d.paths?.find((p) => p.id === id);
      if (!cur) throw new Error(`No path ${id}`);
      prev = {};
      for (const k of Object.keys(patch) as (keyof PathSettings)[]) (prev as Record<string, unknown>)[k] = cur[k];
      touchPath(d, id, patch);
    },
    undo: (d) => {
      touchPath(d, id, prev);
    },
  };
}

/** One point edit (drag, insert, remove, whole-path move): the old and new point lists. */
export function setPathPoints(id: string, beforePoints: Vec2[], afterPoints: Vec2[]): Command {
  const before = copyPoints(beforePoints);
  const after = copyPoints(afterPoints);
  return {
    label: 'Edit path points',
    bytes: POINT_BYTES * (before.length + after.length),
    do: (d) => {
      touchPath(d, id, { points: after });
    },
    undo: (d) => {
      touchPath(d, id, { points: before });
    },
  };
}
