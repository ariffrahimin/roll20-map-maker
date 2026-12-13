import type { Command } from './history';
import { writeGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import { GROUND_SLOTS, type AssetId, type Light, type MapDoc, type PlacedObject, type RoomState, type Vec2, type Wall, type WallKind } from './types';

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
    for (let i = 0; i < GROUND_SLOTS; i++) if (i !== slot && out[i] > 0 && (target < 0 || out[i] > out[target])) target = i;
    if (target < 0) target = slot;
    out[target] += diff;
  }
  return out;
}

export function paintGround(rect: GroundRect, before: GroundPatch, after: GroundPatch): Command {
  return {
    label: 'Paint ground',
    bytes: before[0].byteLength + before[1].byteLength + after[0].byteLength + after[1].byteLength,
    do: (d) => writeGroundRect(d, rect, after),
    undo: (d) => writeGroundRect(d, rect, before),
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

export function reorderObject(id: string, dir: 'up' | 'down' | 'top' | 'bottom'): Command {
  let prev: { id: string; z: number }[] = [];
  return {
    label: 'Reorder object',
    do: (d) => {
      const o = byId(d.objects, id);
      prev = d.objects.map((x) => ({ id: x.id, z: x.z }));
      const zs = d.objects.map((x) => x.z);
      if (dir === 'top') o.z = Math.max(...zs) + 1;
      else if (dir === 'bottom') o.z = Math.min(...zs) - 1;
      else {
        const sorted = [...d.objects].sort((a, b) => a.z - b.z);
        const i = sorted.indexOf(o);
        const other = sorted[dir === 'up' ? i + 1 : i - 1];
        if (other && other.z === o.z) o.z += dir === 'up' ? 1 : -1;
        else if (other) [o.z, other.z] = [other.z, o.z];
      }
    },
    undo: (d) => {
      for (const p of prev) byId(d.objects, p.id).z = p.z;
    },
  };
}

export function addWall(w: Wall): Command {
  return {
    label: 'Draw wall',
    do: (d) => void d.walls.push(w),
    undo: (d) => void d.walls.splice(d.walls.findIndex((x) => x.id === w.id), 1),
  };
}

export function setSegmentKind(wallId: string, index: number, kind: WallKind): Command {
  let prev: WallKind = 'wall';
  return {
    label: kind === 'wall' ? 'Make wall' : kind === 'door' ? 'Make door' : 'Make window',
    do: (d) => {
      const w = byId(d.walls, wallId);
      prev = w.kinds[index];
      w.kinds[index] = kind;
    },
    undo: (d) => void (byId(d.walls, wallId).kinds[index] = prev),
  };
}

/** Splits segment `index` of a wall so that start→end (lying on it) becomes `kind`; the rest keeps its kind. */
export function placeOpening(wallId: string, index: number, start: Vec2, end: Vec2, kind: WallKind): Command {
  let prev: { points: Vec2[]; kinds: WallKind[] } | null = null;
  const same = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
  return {
    label: kind === 'door' ? 'Make door' : kind === 'window' ? 'Make window' : 'Make wall',
    do: (d) => {
      const w = byId(d.walls, wallId);
      prev = { points: [...w.points], kinds: [...w.kinds] };
      const a = w.points[index], b = w.points[index + 1], old = w.kinds[index];
      // a→start keeps the old kind, start→end becomes `kind`, end→b keeps the old kind.
      const newPoints: Vec2[] = [];
      const newKinds: WallKind[] = [];
      if (!same(a, start)) { newPoints.push(start); newKinds.push(old); }
      newKinds.push(kind);
      if (!same(end, b)) { newPoints.push(end); newKinds.push(old); }
      w.points.splice(index + 1, 0, ...newPoints);
      w.kinds.splice(index, 1, ...newKinds);
    },
    undo: (d) => {
      const w = byId(d.walls, wallId);
      w.points = prev!.points;
      w.kinds = prev!.kinds;
    },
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

export function setGroundSlot(slot: number, asset: AssetId | null): Command {
  let prev: AssetId | null = null;
  return {
    label: 'Change ground texture',
    do: (d) => {
      prev = d.ground.slots[slot];
      d.ground.slots[slot] = asset;
    },
    undo: (d) => void (d.ground.slots[slot] = prev),
  };
}

/** Turn texture borders on or off. Undo restores the previous value, including "not set". */
export function setBorders(on: boolean): Command {
  let had = false;
  let prev: boolean | undefined;
  return {
    label: on ? 'Turn texture borders on' : 'Turn texture borders off',
    do: (d) => {
      had = 'borders' in d.ground;
      prev = d.ground.borders;
      d.ground.borders = on;
    },
    undo: (d) => {
      if (had) d.ground.borders = prev;
      else delete d.ground.borders;
    },
  };
}

const roomBytes = (r: RoomState | undefined) => (r ? r.ids.byteLength + r.h.byteLength + r.v.byteLength : 0);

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
