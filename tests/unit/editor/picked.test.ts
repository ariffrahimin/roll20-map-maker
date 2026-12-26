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

test('Send back on the lowest and Bring forward on the highest make no step; the others of several still move', async () => {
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
    press(ctx, t, '[', mod);
    expect(order()).toBe('bac');
    expect(steps(ctx)).toBe(1);
    // Two neighbours go up together, past what is above them.
    press(ctx, t, ']', mod);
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
