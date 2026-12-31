import { expect, test } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { BrushTool } from '../../../src/editor/tools/brushTool';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { PathTool } from '../../../src/editor/tools/pathTool';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { ScatterTool } from '../../../src/editor/tools/scatterTool';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import type { Tool, ToolContext } from '../../../src/editor/tools/tool';
import { WallTool } from '../../../src/editor/tools/wallTool';
import { baseGround } from '../../../src/model/layers';
import { getWeight } from '../../../src/model/mapDoc';
import { pickRooms, roomsAt } from '../../../src/model/roomPick';
import { all, inn } from '../model/building';
import { crate, house, light, path, snapshot, wall } from '../model/items';
import { fakeCtx, key, ptr } from './fakeCtx';

type Ctx = Awaited<ReturnType<typeof fakeCtx>>;
const TOOLS: [string, (ctx: ToolContext) => Tool][] = [
  ['Select', (c) => new SelectTool(c)], ['Paint', (c) => new BrushTool(c)], ['Walls', (c) => new WallTool(c)], ['Rooms', (c) => new RoomTool(c)],
  ['Scatter', (c) => new ScatterTool(c)], ['Paths', (c) => new PathTool(c)], ['Lights', (c) => new LightTool(c)],
];
/** A crate and a light, both picked. */
async function both(): Promise<Ctx> {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('c', 3, 3));
  ctx.doc.lights.push(light('l', 6, 3));
  ctx.select(['c', 'l']);
  return ctx;
}
const steps = (ctx: Ctx) => { let n = 0; while (ctx.history.undo()) n++; return n; };
const press = (ctx: Ctx, t: Tool, k: string, mods = {}) => keyOnMap(ctx, t, key(k, mods));

test.each(TOOLS)('%s: Delete, the turns, Mirror and Esc act on what is picked', async (_name, make) => {
  for (const k of ['Delete', 'Backspace']) {
    const ctx = await both(), t = make(ctx);
    expect(press(ctx, t, k)).toBe(true);
    expect([ctx.doc.objects, ctx.doc.lights, ctx.selected()]).toEqual([[], [], []]);
    // One step, and Undo brings the selection back with it.
    ctx.undo();
    expect([ctx.doc.objects.length, ctx.doc.lights.length, ctx.selected(), ctx.history.canUndo()]).toEqual([1, 1, ['c', 'l'], false]);
  }
  const ctx = await both(), t = make(ctx);
  expect(press(ctx, t, 'r')).toBe(true);
  expect(ctx.doc.objects[0].rotation).toBe(15);
  expect(press(ctx, t, 'R', { shiftKey: true })).toBe(true);
  expect(ctx.doc.objects[0].rotation).toBe(0);
  expect(press(ctx, t, 'f')).toBe(true);
  expect(ctx.doc.objects[0].flipX).toBe(true);
  expect(ctx.selected()).toEqual(['c', 'l']);
  expect(press(ctx, t, 'Escape')).toBe(true);
  expect(ctx.selected()).toEqual([]);
  expect(steps(ctx)).toBe(3);
});

test.each(TOOLS.filter(([n]) => n !== 'Paint' && n !== 'Scatter'))('%s: [ and ] size what is picked', async (_name, make) => {
  const ctx = await both(), t = make(ctx);
  expect(press(ctx, t, ']')).toBe(true);
  expect(ctx.doc.objects[0].scale).toBeCloseTo(1.1);
  expect(press(ctx, t, '[')).toBe(true);
  expect(ctx.doc.objects[0].scale).toBeCloseTo(0.99);
});

test('Paint and Scatter keep [ and ] for the brush: the crate stays as it is', async () => {
  for (const make of [(c: ToolContext) => new BrushTool(c), (c: ToolContext) => new ScatterTool(c)]) {
    const ctx = await both(), t = make(ctx);
    expect([press(ctx, t, ']'), press(ctx, t, '[')]).toEqual([true, true]);
    expect(ctx.doc.objects[0].scale).toBe(1);
    expect(ctx.history.canUndo()).toBe(false);
  }
});

test('with a wall half drawn, Delete takes back its points and the crate stays; one more removes nothing', async () => {
  const ctx = await both(), t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onPointerDown(ptr(4, 1));
  expect(press(ctx, t, 'Delete')).toBe(true);
  expect(press(ctx, t, 'Delete')).toBe(true);
  expect(ctx.calls.preview).toBeNull();
  expect(press(ctx, t, 'Delete')).toBe(false);
  expect([ctx.doc.objects.length, ctx.doc.lights.length, ctx.history.canUndo()]).toEqual([1, 1, false]);
});

test('Esc drops the drawing first and clears the selection only when nothing is going on', async () => {
  const ctx = await both(), t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  ctx.select(['c']);
  expect(press(ctx, t, 'Escape')).toBe(true);
  expect([ctx.calls.preview, ctx.selected()]).toEqual([null, ['c']]);
  expect(press(ctx, t, 'Escape')).toBe(true);
  expect(ctx.selected()).toEqual([]);
  expect(press(ctx, t, 'Escape')).toBe(false);
});

test('a turn leaves a wall, a road or an outline that is being drawn as it is', async () => {
  const draw: [Tool, Ctx][] = [];
  for (const make of [(c: ToolContext) => new WallTool(c), (c: ToolContext) => new PathTool(c), (c: ToolContext) => Object.assign(new RoomTool(c), { shape: 'shape' as const })]) {
    const ctx = await both(), t = make(ctx);
    for (const [x, y] of [[1, 1], [4, 1], [4, 4]]) { t.onPointerDown(ptr(x, y)); t.onPointerUp(ptr(x, y)); }
    ctx.select(['c']);
    draw.push([t, ctx]);
  }
  for (const [t, ctx] of draw) {
    expect(press(ctx, t, 'r')).toBe(true);
    expect(ctx.doc.objects[0].rotation).toBe(15);
    // All three points are there still.
    expect([t.takeBack!(), t.takeBack!(), t.takeBack!(), t.takeBack!()]).toEqual([true, true, true, false]);
    expect(steps(ctx)).toBe(1);
  }
});

test('a stroke or drag ends first, as its own step', async () => {
  const ctx = await both(), t = new BrushTool(ctx);
  baseGround(ctx.doc).slots[1] = 'starter:dirt';
  t.onPointerDown(ptr(1.5, 1.5));
  expect(press(ctx, t, 'Delete')).toBe(true);
  t.onPointerMove(ptr(8.5, 1.5)); t.onPointerUp(ptr(8.5, 1.5));
  expect(getWeight(ctx.doc, 1, 24, 24)).toBe(255);
  expect(getWeight(ctx.doc, 1, 8 * 16, 24)).toBe(0);
  ctx.history.undo();
  expect([ctx.doc.objects.length, getWeight(ctx.doc, 1, 24, 24)]).toEqual([1, 255]);
  ctx.history.undo();
  expect([getWeight(ctx.doc, 1, 24, 24), ctx.history.canUndo()]).toEqual([0, false]);

  const road = await fakeCtx(), p = new PathTool(road);
  road.doc.paths = [path('p', [1, 5], [5, 5], [9, 5])];
  road.select(['p']);
  p.onPointerDown(ptr(5, 5)); p.onPointerMove(ptr(5, 8));
  expect(press(road, p, 'Delete')).toBe(true);
  expect(road.doc.paths ?? []).toEqual([]);
  road.history.undo();
  expect(road.doc.paths[0].points[1]).toEqual({ x: 5, y: 8 });
  road.history.undo();
  expect(road.doc.paths[0].points[1]).toEqual({ x: 5, y: 5 });
});

test('a held key goes on turning a crate, but turns a house once', async () => {
  const ctx = await both(), t = new WallTool(ctx);
  for (const repeat of [false, true, true]) press(ctx, t, 'r', { repeat });
  expect(ctx.doc.objects[0].rotation).toBe(45);

  const home = await fakeCtx(house()), w = new WallTool(home);
  home.select(pickRooms(home.doc, roomsAt(home.doc, { x: 4.5, y: 4.5 })));
  press(home, w, 'r');
  const once = snapshot(home.doc);
  expect(press(home, w, 'r', { repeat: true })).toBe(true);
  expect(snapshot(home.doc)).toEqual(once);
  expect(steps(home)).toBe(1);
});

test('what lies on a locked or hidden layer stays, in every tool', async () => {
  for (const [, make] of TOOLS) {
    const ctx = await both();
    for (const l of ctx.doc.layers) if (l.kind === 'objects' || l.kind === 'lights') l.locked = true;
    const t = make(ctx);
    for (const k of ['Delete', 'r', 'f']) expect(press(ctx, t, k)).toBe(false);
    expect([ctx.doc.objects.length, ctx.doc.lights.length, ctx.history.canUndo()]).toEqual([1, 1, false]);
  }
});

test('Send back on the lowest and Bring forward on the highest make no step; a group stops at the end in its own order', async () => {
  for (const [, make] of TOOLS) {
    const ctx = await fakeCtx(), t = make(ctx), order = () => [...ctx.doc.objects].sort((a, b) => a.z - b.z).map((o) => o.id).join('');
    ctx.doc.objects.push(...['a', 'b', 'c'].map((id, z) => crate(id, z + 1, 1, { z })));
    const mod = { ctrlKey: true };
    ctx.select(['a']);
    expect(press(ctx, t, '[', mod)).toBe(true);
    ctx.select(['c']);
    expect(press(ctx, t, ']', mod)).toBe(true);
    expect([order(), ctx.history.canUndo()]).toEqual(['abc', false]);
    ctx.select(['a', 'b']);
    expect(press(ctx, t, '[', mod)).toBe(true);
    expect([order(), ctx.history.canUndo()]).toEqual(['abc', false]);
    // Two neighbours go up together, past what is above them, and then no further.
    for (let i = 0; i < 3; i++) expect(press(ctx, t, ']', mod)).toBe(true);
    expect(order()).toBe('cab');
    expect(steps(ctx)).toBe(1);
  }
});

test('nothing picked: the keys do nothing, and neither do letters that mean nothing', async () => {
  for (const [name, make] of TOOLS) {
    const ctx = await fakeCtx(), t = make(ctx);
    ctx.doc.walls.push(wall('w', [1, 1], [4, 1]));
    for (const k of ['Delete', 'r', 'f', 'q']) expect(press(ctx, t, k), `${name} ${k}`).toBe(false);
    expect(ctx.history.canUndo()).toBe(false);
  }
});

/** Each tool in the middle of a stroke or drag, with a crate `c` on the map, how it goes on, and what the map shows of it. */
const STROKES: [string, (ctx: Ctx) => { t: Tool; more: () => void; seen: () => unknown }][] = [
  ['a cave', (ctx) => {
    const t = Object.assign(new RoomTool(ctx), { shape: 'cave' as const });
    t.onPointerDown(ptr(3, 5)); t.onPointerMove(ptr(5, 5));
    return { t, more: () => { t.onPointerMove(ptr(8, 5)); t.onPointerUp(ptr(8, 5)); }, seen: () => ctx.doc.cave?.mask.reduce((n, v) => n + v, 0) ?? 0 };
  }],
  ['a room', (ctx) => {
    const t = new RoomTool(ctx);
    t.onPointerDown(ptr(2, 4)); t.onPointerMove(ptr(5, 7));
    return { t, more: () => { t.onPointerMove(ptr(8, 7)); t.onPointerUp(ptr(8, 7)); }, seen: () => ctx.doc.rooms?.ids.reduce((n, v) => n + (v ? 1 : 0), 0) ?? 0 };
  }],
  ...(['pencil', 'rect'] as const).map((shape): (typeof STROKES)[number] => [`paint, ${shape}`, (ctx) => {
    const t = Object.assign(new BrushTool(ctx), { shape });
    baseGround(ctx.doc).slots[1] = 'starter:dirt';
    t.onPointerDown(ptr(2.5, 5.5)); t.onPointerMove(ptr(4.5, 5.5));
    return { t, more: () => { t.onPointerMove(ptr(8.5, 5.5)); t.onPointerUp(ptr(8.5, 5.5)); }, seen: () => [2, 3, 4, 5, 6, 7, 8].filter((x) => getWeight(ctx.doc, 1, x * 16 + 8, 88)).length };
  }]),
  ['scatter', (ctx) => {
    const t = new ScatterTool(ctx);
    t.onPointerDown(ptr(3, 5)); t.onPointerMove(ptr(5, 5));
    return { t, more: () => { t.onPointerMove(ptr(8, 5)); t.onPointerUp(ptr(8, 5)); }, seen: () => ctx.doc.scatter?.[0]?.mask.reduce((n, v) => n + v, 0) ?? 0 };
  }],
];

test.each(STROKES)('%s being drawn goes on when a key has nothing to act on', async (_name, start) => {
  const plain = await fakeCtx();
  const as = start(plain);
  as.more();
  const whole = as.seen();
  for (const [k, mods] of [['r'], ['f'], ['Delete'], ['[', { ctrlKey: true }], [']', { ctrlKey: true }]] as [string, object?][]) {
    const ctx = await fakeCtx();
    ctx.doc.objects.push(crate('c', 1, 1));
    // A light can't be turned, a crate alone on its layer can't change its order; without anything picked Delete has nothing.
    if (k === 'r' || k === 'f') ctx.doc.lights.push(light('l', 9, 9));
    ctx.select(k === 'Delete' ? [] : k === 'r' || k === 'f' ? ['l'] : ['c']);
    const { t, more, seen } = start(ctx);
    press(ctx, t, k, mods);
    expect(ctx.history.canUndo(), k).toBe(false);
    more();
    expect(seen(), k).toBe(whole);
    expect(steps(ctx), k).toBe(1);
  }
});

/** Nothing of these two is on the map until the button is let go. */
const BOXES = ['a room', 'paint, rect'];
test.each(STROKES.filter(([n]) => !BOXES.includes(n)))('%s being drawn lands as its own step when a key acts, and what was picked is what it acts on', async (_name, start) => {
  for (const k of ['Delete', 'r', 'f']) {
    const ctx = await fakeCtx();
    ctx.doc.objects.push(crate('c', 1, 1));
    ctx.select(['c']);
    const { t, seen } = start(ctx);
    expect(press(ctx, t, k)).toBe(true);
    const c = ctx.doc.objects[0], landed = seen();
    expect(k === 'Delete' ? !c : k === 'r' ? c.rotation === 15 : c.flipX, k).toBe(true);
    // The rest of the drag does nothing.
    t.onPointerMove(ptr(8, 8)); t.onPointerMove(ptr(9, 8));
    expect(seen(), k).toBe(landed);
    ctx.undo();
    expect([ctx.doc.objects.length, ctx.doc.objects[0].rotation, ctx.doc.objects[0].flipX, ctx.selected(), seen()], k).toEqual([1, 0, false, ['c'], landed]);
    expect(landed, k).not.toBe(0);
    ctx.undo();
    expect([seen(), ctx.history.canUndo()], k).toEqual([0, false]);
  }
});

// A room being dragged out keeps the keys from what is picked: see roomTool.test.ts.
test.each(STROKES.filter(([n]) => n === 'paint, rect'))('%s: a box being dragged goes on when a key acts, and stays a step of its own', async (_name, start) => {
  const plain = await fakeCtx(), as = start(plain);
  as.more();
  const whole = as.seen();
  for (const k of ['Delete', 'r', 'f']) {
    const ctx = await fakeCtx();
    ctx.doc.objects.push(crate('c', 1, 1));
    ctx.select(['c']);
    const { t, more, seen } = start(ctx), box = ctx.calls.previewRect;
    expect(press(ctx, t, k)).toBe(true);
    expect([ctx.calls.previewRect, seen()], k).toEqual([box, 0]);
    const now = () => ctx.doc.objects.map((o) => [o.rotation, o.flipX]), after = now();
    expect(after, k).not.toEqual([[0, false]]);
    more();
    expect([seen(), now()], k).toEqual([whole, after]);
    ctx.undo();
    expect([seen(), now()], k).toEqual([0, after]);
    ctx.undo();
    expect([now(), ctx.history.canUndo()], k).toEqual([[[0, false]], false]);
  }
});

test('a rectangle dragged while a house turns undoes to the floor the turn left', async () => {
  const ctx = await fakeCtx(house()), t = Object.assign(new BrushTool(ctx), { shape: 'rect' as const });
  baseGround(ctx.doc).slots[1] ??= 'starter:dirt';
  ctx.select(pickRooms(ctx.doc, roomsAt(ctx.doc, { x: 4.5, y: 4.5 })));
  const before = snapshot(ctx.doc);
  t.onPointerDown(ptr(0.5, 0.5)); t.onPointerMove(ptr(9.5, 9.5));
  expect(press(ctx, t, 'r')).toBe(true);
  const turned = snapshot(ctx.doc);
  t.onPointerMove(ptr(12.5, 12.5)); t.onPointerUp(ptr(12.5, 12.5));
  expect(snapshot(ctx.doc)).not.toEqual(turned);
  ctx.undo();
  expect(snapshot(ctx.doc)).toEqual(turned);
  ctx.undo();
  expect(snapshot(ctx.doc)).toEqual(before);
});

test('a light or a road handle being dragged goes on when a key has nothing to act on', async () => {
  for (const k of ['r', 'f', '[', ']']) {
    const ctx = await fakeCtx(), t = new LightTool(ctx);
    ctx.doc.lights.push(light('l', 3, 3));
    t.onPointerDown(ptr(3, 3)); t.onPointerMove(ptr(4, 4));
    expect(press(ctx, t, k)).toBe(false);
    t.onPointerMove(ptr(7, 7)); t.onPointerUp(ptr(7, 7));
    expect(ctx.doc.lights[0].pos, k).toEqual({ x: 7, y: 7 });
    expect(steps(ctx)).toBe(1);
    expect(ctx.doc.lights[0].pos).toEqual({ x: 3, y: 3 });
  }
  const ctx = await fakeCtx(), t = new PathTool(ctx);
  ctx.doc.paths = [path('p', [1, 5], [5, 5], [9, 5])];
  ctx.select(['p']);
  t.onPointerDown(ptr(5, 5)); t.onPointerMove(ptr(5, 7));
  for (const k of ['[', ']']) expect(press(ctx, t, k)).toBe(false);
  t.onPointerMove(ptr(5, 8)); t.onPointerUp(ptr(5, 8));
  expect([ctx.doc.paths[0].points[1], steps(ctx)]).toEqual([{ x: 5, y: 8 }, 1]);
});

test('Undo and Redo still drop a cave stroke that is not finished', async () => {
  for (const redo of [false, true]) {
    const ctx = await fakeCtx(), t = Object.assign(new RoomTool(ctx), { shape: 'cave' as const });
    t.onPointerDown(ptr(3, 5)); t.onPointerMove(ptr(5, 5));
    expect(t.commitPending(redo)).toBe(true);
    t.onPointerUp(ptr(5, 5));
    expect([ctx.doc.cave, ctx.history.canUndo(), ctx.calls.previewCells]).toEqual([undefined, false, null]);
  }
});

test('Select: Delete with nothing picked leaves the selection box being dragged', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.objects.push(crate('c', 3, 3));
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(2, 2));
  expect(press(ctx, t, 'Delete')).toBe(false);
  t.onPointerMove(ptr(5, 5)); t.onPointerUp(ptr(5, 5));
  expect(ctx.selected()).toEqual(['c']);
});

test('[ and ] on a crate that can get no smaller or bigger make no step', async () => {
  for (const [k, scale] of [['[', 0.1], [']', 20]] as const) {
    const ctx = await fakeCtx(), t = new WallTool(ctx);
    ctx.doc.objects.push(crate('c', 3, 3, { scale }));
    ctx.select(['c']);
    expect([press(ctx, t, k), ctx.history.canUndo()]).toEqual([true, false]);
  }
});

test('a key that only says why nothing can change leaves the stroke going on', async () => {
  const ctx = await fakeCtx(house()), t = Object.assign(new RoomTool(ctx), { shape: 'cave' as const });
  ctx.select(pickRooms(ctx.doc, roomsAt(ctx.doc, { x: 4.5, y: 4.5 })));
  ctx.doc.layers.find((l) => l.kind === 'roofs')!.locked = true;
  t.onPointerDown(ptr(3, 15)); t.onPointerMove(ptr(5, 15));
  expect(press(ctx, t, 'Delete')).toBe(true);
  expect([ctx.calls.notices, ctx.history.canUndo()]).toEqual([['Roofs is locked'], false]);
  t.onPointerMove(ptr(8, 15)); t.onPointerUp(ptr(8, 15));
  expect(steps(ctx)).toBe(1);
});

test.each(TOOLS)('%s: a house with floors is turned with all of them, and deleted on the open one', async (_name, make) => {
  const floors = inn(), doc = floors.find((f) => f.level === 0)!.doc!, ctx = await fakeCtx(doc, floors), t = make(ctx);
  ctx.select(all(doc));
  expect(press(ctx, t, 'r')).toBe(true);
  expect(ctx.calls.others.map((o) => o.length)).toEqual([2]);
  const others = () => floors.filter((f) => f.doc !== doc).map((f) => snapshot(f.doc!)), was = others();
  expect(press(ctx, t, 'Delete')).toBe(true);
  expect(doc.rooms!.ids.some((id) => id)).toBe(false);
  expect(others()).toEqual(was);
  expect(ctx.calls.deleted).toBe(1);
});
