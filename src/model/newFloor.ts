import type { FloorWay } from './floors';
import { baseGround } from './layers';
import { createMap } from './mapDoc';
import { originOf, putOrigin } from './origin';
import { planRoomChange } from './rooms';
import { emptyMask } from './scatterMask';
import { fillSquares, type Square } from './squares';
import type { AssetId, MapDoc, Vec2, Wall, WallKind } from './types';
import { DEFAULT_WALL_LOOK } from './wallLook';
import { wholeRooms } from './wholeRooms';

/** What a new floor above the ground is laid with. */
export const FLOORBOARDS: AssetId = 'starter:wood-planks';
/** What versions before floors show around a floor that is open there. */
const AROUND: AssetId = 'starter:solid-rock';

type Look = Pick<Wall, 'style' | 'thickness'>;
/** Part of an outer side, from `from` to `to` along it. */
type Piece = { from: number; to: number; kind: WallKind; look: Look | null; of: string };
/** A straight outer side of a house on the grid line `at`. */
type Side = { dir: 'h' | 'v'; at: number; from: number; to: number };

const EPS = 1e-6;

/** The squares of the map that `on` has a number for, in groups that share a side. */
export function touchingSquares(doc: Pick<MapDoc, 'width' | 'height'>, on: Uint8Array | Uint16Array): Square[][] {
  const { width: w, height: h } = doc, seen = new Uint8Array(w * h), out: Square[][] = [];
  on.forEach((v, i) => {
    if (!v || seen[i]) return;
    const group: Square[] = [{ x: i % w, y: Math.floor(i / w) }];
    seen[i] = 1;
    // Grows while it is walked through.
    for (const { x, y } of group) {
      for (const n of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
        const k = n.y * w + n.x;
        if (n.x < 0 || n.y < 0 || n.x >= w || n.y >= h || !on[k] || seen[k]) continue;
        seen[k] = 1;
        group.push(n);
      }
    }
    out.push(group);
  });
  return out;
}

/** Groups of room squares that share a side. */
const houses = (doc: MapDoc): Square[][] => (doc.rooms ? touchingSquares(doc, doc.rooms.ids) : []);

/** The outer sides of a house, in and around it, each as long as it runs straight on with no other meeting it. */
function outerSides(house: Square[]): Side[] {
  const inside = new Set(house.map((s) => `${s.x},${s.y}`)), edges = new Set<string>();
  for (const { x, y } of house) {
    if (!inside.has(`${x},${y - 1}`)) edges.add(`h,${y},${x}`);
    if (!inside.has(`${x},${y + 1}`)) edges.add(`h,${y + 1},${x}`);
    if (!inside.has(`${x - 1},${y}`)) edges.add(`v,${x},${y}`);
    if (!inside.has(`${x + 1},${y}`)) edges.add(`v,${x + 1},${y}`);
  }
  const out: Side[] = [];
  for (const e of edges) {
    const [dir, a, b] = e.split(','), at = Number(a), other = dir === 'h' ? 'v' : 'h';
    /** Whether the side runs on through the corner before `k`. */
    const on = (k: number) => edges.has(`${dir},${at},${k - 1}`) && edges.has(`${dir},${at},${k}`) && !edges.has(`${other},${k},${at}`) && !edges.has(`${other},${k},${at - 1}`);
    const from = Number(b);
    if (on(from)) continue;
    let to = from + 1;
    while (on(to)) to++;
    out.push({ dir: dir as 'h' | 'v', at, from, to });
  }
  return out;
}

/** What stands along a side, with a gap (no look) where nothing does. The wall drawn last counts. */
function along(walls: Wall[], { dir, at, from, to }: Side): Piece[] {
  const [run, cross] = dir === 'h' ? (['x', 'y'] as const) : (['y', 'x'] as const), on: Piece[] = [];
  for (const w of walls) {
    w.kinds.forEach((kind, i) => {
      const a = w.points[i], b = w.points[i + 1];
      if (Math.abs(a[cross] - at) > EPS || Math.abs(b[cross] - at) > EPS) return;
      const lo = Math.max(from, Math.min(a[run], b[run])), hi = Math.min(to, Math.max(a[run], b[run]));
      if (hi - lo < EPS) return;
      const look: Look = { ...(w.style !== undefined && { style: w.style }), ...(w.thickness !== undefined && { thickness: w.thickness }) };
      on.push({ from: lo, to: hi, kind: kind === 'window' ? 'window' : 'wall', look, of: kind === 'window' ? `${w.id} ${i}` : '' });
    });
  }
  const cuts = [...new Set([from, to, ...on.flatMap((p) => [p.from, p.to])])].sort((a, b) => a - b);
  return cuts.slice(1).flatMap((end, i): Piece[] => {
    const start = cuts[i], mid = (start + end) / 2, found = on.filter((p) => p.from < mid && p.to > mid).pop();
    return [found ? { ...found, from: start, to: end } : { from: start, to: end, kind: 'wall', look: null, of: '' }];
  });
}

const lookKey = (l: Look) => JSON.stringify([l.style, l.thickness]);

/** The outer walls of a house: what stands there with its windows, and the look most of it has where nothing does. */
function outerWalls(doc: MapDoc, house: Square[], newId: () => string): Wall[] {
  const sides = outerSides(house).map((side) => ({ side, pieces: along(doc.walls, side) }));
  const used = new Map<string, { look: Look; long: number }>();
  for (const { pieces } of sides) {
    for (const p of pieces) {
      if (!p.look) continue;
      const k = lookKey(p.look), u = used.get(k) ?? { look: p.look, long: 0 };
      used.set(k, { ...u, long: u.long + p.to - p.from });
    }
  }
  const most = [...used.values()].reduce((a, b) => (b.long > a.long ? b : a), { look: { ...DEFAULT_WALL_LOOK } as Look, long: 0 }).look;
  return sides.flatMap(({ side, pieces }) => {
    const out: Wall[] = [];
    let before = '';
    const point = (k: number): Vec2 => (side.dir === 'h' ? { x: k, y: side.at } : { x: side.at, y: k });
    for (const p of pieces) {
      const look = p.look ?? most, last = out[out.length - 1];
      if (last && lookKey(last) === lookKey(look)) {
        if (before === p.of) last.points[last.points.length - 1] = point(p.to);
        else {
          last.points.push(point(p.to));
          last.kinds.push(p.kind);
        }
      } else out.push({ id: newId(), points: [point(p.from), point(p.to)], kinds: [p.kind], room: true, ...look });
      before = p.of;
    }
    return out;
  });
}

const blank = (doc: MapDoc, baseTexture: AssetId): MapDoc => {
  const out = createMap({ width: doc.width, height: doc.height, baseTexture });
  putOrigin(out, originOf(doc));
  return out;
};

/**
 * The floor above `doc`: the outer walls of its houses with their windows, each house one room with boards on the floor,
 * and ground slot 0 around them, which is open there once it is a floor. `picked` is what is selected: with whole rooms
 * among it only the houses they are part of go up.
 */
export function floorAbove(doc: MapDoc, picked: string[], newId: () => string): MapDoc {
  const out = blank(doc, AROUND), rooms = wholeRooms(doc, picked)?.rooms;
  baseGround(out).slots[1] = FLOORBOARDS;
  const at = (s: Square) => doc.rooms!.ids[s.y * doc.width + s.x];
  for (const house of houses(doc)) {
    if (rooms && !house.some((s) => rooms.includes(at(s)))) continue;
    out.rooms = planRoomChange(out, house, 'add').next;
    out.walls.push(...outerWalls(doc, house, newId));
    fillSquares(out, house, 1);
  }
  return out;
}

/** The floor below `doc`: solid rock to dig in. */
export function floorBelow(doc: MapDoc): MapDoc {
  const out = blank(doc, 'starter:cave-rock');
  out.cave = { mask: emptyMask(out), fill: true };
  return out;
}

/** An empty floor of the same size and first corner: open above the ground, solid rock below. */
export const emptyFloor = (doc: MapDoc, way: FloorWay): MapDoc => (way === 'above' ? blank(doc, AROUND) : floorBelow(doc));
