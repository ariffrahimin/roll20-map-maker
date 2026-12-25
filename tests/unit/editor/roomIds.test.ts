import { expect, test } from 'vitest';
import { newId } from '../../../src/editor/tools/tool';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { itemsInBox } from '../../../src/model/boxSelect';
import { copyItems, pasteAt, type Clip } from '../../../src/model/clipboard';
import { addWall, deleteWall, placeOpening } from '../../../src/model/commands';
import { deleteItems } from '../../../src/model/deleteItems';
import { createMap } from '../../../src/model/mapDoc';
import { keptAfterSize, resizeMap } from '../../../src/model/mapSize';
import { placeItems } from '../../../src/model/placeItems';
import { moveBy } from '../../../src/model/placement';
import { unitEdges } from '../../../src/model/roomWalls';
import { turnItems } from '../../../src/model/turnItems';
import { clampDelta } from '../../../src/model/wallEdit';
import type { MapDoc, Wall } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { edgeName, roomEdges, snapshot } from '../model/items';
import { fakeCtx, ptr } from './fakeCtx';

const RUNS = 25, STEPS = 30;

/** What stands on every room edge: its kind and look. */
const standing = (doc: MapDoc) => new Map(doc.walls.filter((w) => w.room).flatMap((w) => unitEdges(w) ?? []).map((e) => [edgeName(e), `${e.kind} ${e.look.style} ${e.look.thickness}`]));
/** The grid points an edge named h3,2 ends at. */
const ends = (name: string): string[] => { const [x, y] = name.slice(1).split(',').map(Number); return [`${x},${y}`, name[0] === 'h' ? `${x + 1},${y}` : `${x},${y + 1}`]; };
/** How many room walls stand on the outline of room `id`. */
const sides = ({ width: w, height: h, rooms, walls }: MapDoc, id: number): number => {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rooms!.ids[y * w + x]);
  return walls.filter((wall) => wall.room && (unitEdges(wall) ?? []).some((e) => { const a = at(e.x, e.y), b = e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y); return a !== b && (a === id || b === id); })).length;
};

/** One random map: rooms made, rubbed out, roofed, moved, turned, pasted, deleted, the map made larger and smaller, with doors and hand-drawn walls, undone and redone. */
async function run(seed: number): Promise<void> {
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const int = (n: number) => Math.floor(rnd() * n), pick = <T>(list: readonly T[]): T => list[int(list.length)];
  const ctx = await fakeCtx(createMap({ width: 14, height: 14 })), { doc } = ctx, t = new RoomTool(ctx);
  t.floor = null;
  let clip: Clip | null = null;
  const past = [snapshot(doc)];
  let now = 0;

  const room = (alt: boolean) => {
    const a = [int(doc.width), int(doc.height)], b = [Math.min(doc.width - 1, a[0] + int(5)), Math.min(doc.height - 1, a[1] + int(5))], box = [...a, ...b].map((v) => v + 0.5);
    t.look = { style: pick(['masonry', 'wood'] as const), thickness: 'standard' };
    t.roof = rnd() < 0.3 ? 'slate' : null;
    const walls: Wall[] = [...doc.walls], before = standing(doc), held = wholeRooms(doc, ctx.selected()), idsBefore = doc.rooms?.ids;
    t.onPointerDown(ptr(box[0], box[1], { alt }));
    t.onPointerUp(ptr(box[2], box[3], { alt }));
    const after = standing(doc), touched = new Set([...new Set([...before.keys(), ...after.keys()])].filter((e) => before.get(e) !== after.get(e)).flatMap(ends));
    // A wall that nothing happened to is the very same wall.
    for (const w of walls) {
      const edges = w.room ? unitEdges(w) : null;
      if (edges && !edges.some((e) => ends(edgeName(e)).some((p) => touched.has(p)))) expect(doc.walls, `${JSON.stringify(w)}`).toContain(w);
    }
    // Rooms that were picked whole still are, and no others. Nothing stays picked when one is joined to a room that
    // wasn't, or has a single wall left, with which it never counts as whole.
    const then = new Set(held?.squares.map((s) => doc.rooms!.ids[s.y * doc.width + s.x]).filter((x) => x)), was = new Set([0, ...(held?.rooms ?? [])]);
    const joined = doc.rooms?.ids.some((id, i) => then.has(id) && !was.has(idsBefore?.[i] ?? 0)), still = wholeRooms(doc, ctx.selected())?.rooms ?? [];
    if (joined || [...then].some((id) => sides(doc, id) < 2)) expect(ctx.selected()).toEqual([]);
    else if (then.size || ctx.selected().length) expect(new Set(still)).toEqual(then);
  };
  const place = (p: ReturnType<typeof placeItems>) => { if (p) ctx.applyPlaced(p); };
  const steps = {
    make: () => room(false),
    erase: () => room(true),
    pick: () => ctx.select(itemsInBox(doc, { x: int(doc.width) - 0.5, y: int(doc.height) - 0.5, w: 3 + int(10), h: 3 + int(10) })),
    all: () => ctx.select(doc.walls.map((w) => w.id)),
    door: () => {
      const w = pick(doc.walls.filter((x) => x.room)), e = w && pick(unitEdges(w) ?? []);
      if (!e) return;
      const a = { x: e.x, y: e.y }, b = e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 };
      const i = w.points.findIndex((p, j) => { const q = w.points[j + 1]; return q && [a, b].every((r) => r.x >= Math.min(p.x, q.x) && r.x <= Math.max(p.x, q.x) && r.y >= Math.min(p.y, q.y) && r.y <= Math.max(p.y, q.y)); });
      const back = w.points[i].x > w.points[i + 1].x || w.points[i].y > w.points[i + 1].y;
      ctx.history.apply(placeOpening(w.id, i, back ? b : a, back ? a : b, pick(['door', 'window', 'wall'] as const)));
    },
    hand: () => { const x = int(doc.width - 4), y = int(doc.height); ctx.history.apply(addWall({ id: newId(), points: [{ x, y }, { x: x + 1 + int(4), y }], kinds: ['wall'] })); },
    open: () => { if (rnd() < 0.3 && doc.walls.length) ctx.history.apply(deleteWall(pick(doc.walls).id)); },
    move: () => {
      // On the map, as the Select tool keeps them.
      const picked = ctx.selected(), corners = wholeRooms(doc, picked)?.squares.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }]) ?? [];
      const d = clampDelta([...corners, ...doc.walls.filter((w) => picked.includes(w.id)).flatMap((w) => w.points)], { x: int(5) - 2, y: int(5) - 2 }, doc.width, doc.height);
      place(placeItems(doc, picked, moveBy(d), newId));
    },
    turn: () => place(turnItems(doc, ctx.selected(), pick(['left', 'right', 'mirror'] as const), newId)),
    copy: () => { clip = copyItems(doc, ctx.selected()).clip; },
    paste: () => {
      if (!clip) return;
      const p = pasteAt(doc, clip, { x: int(doc.width), y: int(doc.height) }, { objects: '', paint: 'base' }, newId);
      if (!('notice' in p)) ctx.applyPlaced({ ...p, ground: [] });
    },
    size: () => {
      const change = resizeMap(doc, { width: 7 + int(12), height: 7 + int(12), keepX: pick([0, 1, 2] as const), keepY: pick([0, 1, 2] as const) }, newId), picked = ctx.selected(), held = wholeRooms(doc, picked), { walls } = doc;
      if (!change) return;
      ctx.history.apply(change);
      ctx.select(keptAfterSize(doc, walls, picked));
      // A picked house stays picked whole, or not at all.
      if (held && ctx.selected().length) for (const id of held.rooms) if (sides(doc, id) > 1) expect(wholeRooms(doc, ctx.selected())?.rooms ?? []).toContain(id);
    },
    delete: () => {
      const c = rnd() < 0.3 ? deleteItems(doc, ctx.selected(), newId) : null;
      if (c && !('notice' in c)) { ctx.history.apply(c); ctx.select([]); }
    },
  };
  const names = Object.keys(steps) as (keyof typeof steps)[];
  for (let i = 0; i < STEPS; i++) {
    if (rnd() < 0.2) {
      const way = rnd() < 0.6 ? 'undo' : 'redo';
      if (way === 'undo' ? now > 0 : now < past.length - 1) { ctx[way](); now += way === 'undo' ? -1 : 1; }
      expect(snapshot(doc)).toEqual(past[now]);
    } else {
      const { top } = ctx.history;
      steps[rnd() < 0.3 ? 'make' : pick(names)]();
      if (ctx.history.top !== top) { past.length = ++now; past.push(snapshot(doc)); }
    }
    const ids = doc.walls.map((w) => w.id);
    expect(ids.every((id) => id), 'every wall has an id').toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    const edges = roomEdges(doc).map(edgeName);
    expect(new Set(edges).size, 'one room wall on an edge').toBe(edges.length);
  }
  while (now > 0) { ctx.undo(); expect(snapshot(doc)).toEqual(past[--now]); }
  while (now < past.length - 1) { ctx.redo(); expect(snapshot(doc)).toEqual(past[++now]); }
}

test('whatever is done to rooms, wall ids are unique, walls left alone stay the same, picked houses stay whole, and Undo and Redo are exact', async () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    try { await run(seed * 7919); } catch (e) { throw new Error(`map ${seed}: ${e instanceof Error ? e.message : e}`, { cause: e }); }
  }
});
