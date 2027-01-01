import { describe, expect, test } from 'vitest';
import { hitAreaProp, hitPath } from '../../../src/editor/hit';
import { keyOnMap } from '../../../src/editor/picked';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import { defaultPathSettings } from '../../../src/model/pathStyles';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { PRESETS } from '../../../src/model/scatterPresets';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { placedNotice } from '../../../src/editor/tools/tool';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { fakeCtx, key, ptr } from './fakeCtx';
import { grove } from '../model/woods';
import { areaBoxes } from '../../../src/model/areas';
import { crate as crateAt, house, light, name, note, path, snapshot, wall } from '../model/items';
import { itemsInBox } from '../../../src/model/boxSelect';
import { copyItems, landing, outlineOf, turnClip, type Clip } from '../../../src/model/clipboard';
import { andThen, moveBy, putOutline, turnBox, type Placement, type TurnWay } from '../../../src/model/placement';
import { objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { placeItems } from '../../../src/model/placeItems';
import { addArea, deleteArea, placeOpening, setRooms, updateArea } from '../../../src/model/commands';
import { breakApart, propsApart } from '../../../src/editor/tools/scatterTool';
import { applyEdgeChanges } from '../../../src/model/roomWalls';
import { planRoomChange } from '../../../src/model/rooms';
import { turnItems } from '../../../src/model/turnItems';
import { roomOutline, roomShape } from '../../../src/model/roomClip';
import type { MapDoc, Vec2 } from '../../../src/model/types';
import { pickRooms } from '../../../src/model/roomPick';
import { floorSquares, type Floor } from '../../../src/model/house';
import { alongWith, cornersOf } from '../../../src/model/placeHouse';
import { all, building, inn, map as plot, pick, roomsAt as floorWith } from '../model/building';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';

test('place mode adds an object centred on a half-square', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  t.onPointerDown(ptr(3.6, 4.2));
  expect(ctx.doc.objects).toHaveLength(1);
  expect(ctx.doc.objects[0]).toMatchObject({ asset: 'starter:crate', pos: { x: 3.5, y: 4 }, rotation: 0, scale: 1, flipX: false });
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[0].id]);
});

test('placing an object ends place mode, so the next press drags it', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  t.onPointerDown(ptr(3.5, 3.5)); t.onPointerUp(ptr(3.5, 3.5));
  expect(t.placeAsset).toBe(null);
  t.onPointerDown(ptr(3.5, 3.5));
  t.onPointerMove(ptr(6.5, 3.5));
  t.onPointerUp(ptr(6.5, 3.5));
  expect(ctx.doc.objects).toHaveLength(1);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 6.5, y: 3.5 });
});

test('shift-click keeps placing the same asset', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  t.onPointerDown(ptr(2.5, 2.5, { shift: true })); t.onPointerUp(ptr(2.5, 2.5));
  t.onPointerDown(ptr(4.5, 2.5, { shift: true })); t.onPointerUp(ptr(4.5, 2.5));
  expect(t.placeAsset).toBe('starter:crate');
  t.onPointerDown(ptr(6.5, 2.5)); t.onPointerUp(ptr(6.5, 2.5));
  expect(ctx.doc.objects.map((o) => o.pos.x)).toEqual([2.5, 4.5, 6.5]);
  expect(t.placeAsset).toBe(null);
});

test('leaving place mode notifies, by placing or by Escape', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  let n = 0;
  t.onPlacingChange = () => void n++;
  t.placeAsset = 'starter:crate';
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  expect(n).toBe(1);
  t.placeAsset = 'starter:crate';
  t.onKey(key('Escape'));
  expect(n).toBe(2);
});

test('click selects the topmost object, shift adds, empty click clears', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.objects.push({ id: 'b', asset: 'starter:crate', pos: { x: 2.7, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 3 });
  ctx.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 6.5, y: 6.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(2.6, 2.5)); t.onPointerUp(ptr(2.6, 2.5));
  expect(ctx.calls.selected).toEqual(['b']);
  t.onPointerDown(ptr(6.5, 6.5, { shift: true })); t.onPointerUp(ptr(6.5, 6.5));
  expect(ctx.calls.selected).toEqual(['b', 'c']);
  t.onPointerDown(ptr(9, 9)); t.onPointerUp(ptr(9, 9));
  expect(ctx.calls.selected).toEqual([]);
});

test('drag moves selection in one undo step, snapped to half squares', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(3.8, 2.6));
  t.onPointerMove(ptr(4.6, 3.4));
  t.onPointerUp(ptr(4.6, 3.4));
  expect(ctx.doc.objects[0].pos).toEqual({ x: 4.5, y: 3.5 });
  ctx.history.undo();
  expect(ctx.doc.objects[0].pos).toEqual({ x: 2.5, y: 2.5 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('keys rotate, scale, flip, reorder and delete the selection', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.objects.push({ id: 'b', asset: 'starter:crate', pos: { x: 5.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
  const t = new SelectTool(ctx);
  ctx.select(['a']);
  expect(t.onKey(key('r'))).toBe(true);
  expect(ctx.doc.objects[0].rotation).toBe(15);
  t.onKey(key('R', { shiftKey: true }));
  t.onKey(key('R', { shiftKey: true }));
  expect(ctx.doc.objects[0].rotation).toBe(345);
  t.onKey(key(']'));
  expect(ctx.doc.objects[0].scale).toBeCloseTo(1.1);
  t.onKey(key('['));
  expect(ctx.doc.objects[0].scale).toBeCloseTo(0.99);
  t.onKey(key('f'));
  expect(ctx.doc.objects[0].flipX).toBe(true);
  t.onKey(key(']', { ctrlKey: true }));
  expect(ctx.doc.objects[0].z).toBeGreaterThan(ctx.doc.objects[1].z);
  t.onKey(key('Delete'));
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['b']);
  expect(ctx.calls.selected).toEqual([]);
});

test('Escape leaves place mode', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(t.placeAsset).toBe(null);
});

test('select tool selects and deletes walls', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1.08)); t.onPointerUp(ptr(3, 1.08));
  expect(ctx.calls.selected).toEqual(['w']);
  t.onKey(key('Backspace'));
  expect(ctx.doc.walls).toEqual([]);
});

test('light tool adds, selects, drags and deletes lights', async () => {
  const ctx = await fakeCtx();
  const t = new LightTool(ctx);
  t.onPointerDown(ptr(3, 3)); t.onPointerUp(ptr(3, 3));
  expect(ctx.doc.lights).toHaveLength(1);
  expect(ctx.doc.lights[0]).toMatchObject({ pos: { x: 3, y: 3 }, radius: 4, color: '#ffc27a', intensity: 0.5 });
  const id = ctx.doc.lights[0].id;
  expect(ctx.calls.selected).toEqual([id]);
  t.onPointerDown(ptr(3.1, 3.1));
  t.onPointerMove(ptr(5.1, 4.1));
  t.onPointerUp(ptr(5.1, 4.1));
  expect(ctx.doc.lights).toHaveLength(1);
  expect(ctx.doc.lights[0].pos.x).toBeCloseTo(5, 5);
  expect(ctx.doc.lights[0].pos.y).toBeCloseTo(4, 5);
  keyOnMap(ctx, t, key('Delete'));
  expect(ctx.doc.lights).toEqual([]);
});

/** A forest area over squares 2..7 x 2..7 at density 1. */
function forestArea(doc: import('../../../src/model/types').MapDoc): import('../../../src/model/types').ScatterArea {
  const cols = doc.width * CELLS_PER_SQUARE;
  const mask = emptyMask(doc);
  for (let cy = 2 * CELLS_PER_SQUARE; cy < 8 * CELLS_PER_SQUARE; cy++) for (let cx = 2 * CELLS_PER_SQUARE; cx < 8 * CELLS_PER_SQUARE; cx++) mask[cy * cols + cx] = 1;
  return { id: 'area', preset: 'forest', picks: PRESETS.forest.map((p) => ({ ...p })), density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask };
}

test('clicking an area prop selects the area', async () => {
  const ctx = await fakeCtx();
  const area = forestArea(ctx.doc);
  ctx.doc.scatter = [area];
  const inst = ctx.instancesOf('area');
  expect(inst.length).toBeGreaterThan(0);
  const p = inst[0].pos;
  expect(hitAreaProp(ctx, p, (id) => ctx.instancesOf(id))?.id).toBe('area');
  expect(hitAreaProp(ctx, { x: 9.5, y: 9.5 }, (id) => ctx.instancesOf(id))).toBe(null);
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(p.x, p.y)); t.onPointerUp(ptr(p.x, p.y));
  expect(ctx.calls.selected).toEqual(['area']);
  expect(ctx.doc.scatter![0]).toBe(area);
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(9.5, 9.5)); t.onPointerUp(ptr(9.5, 9.5));
  expect(ctx.calls.selected).toEqual([]);
});

test('delete removes a selected area', async () => {
  const ctx = await fakeCtx();
  ctx.doc.scatter = [forestArea(ctx.doc)];
  const t = new SelectTool(ctx);
  ctx.select(['area']);
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.doc.scatter ?? []).toEqual([]);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(ctx.doc.scatter!.map((a) => a.id)).toEqual(['area']);
});

const crate = (id: string, x: number, y: number, z = 0) => ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z });
const road = (id: string, points: { x: number; y: number }[]) => ({ id, points, ...defaultPathSettings() });

test('clicking a path selects it, but a prop on top wins', async () => {
  const ctx = await fakeCtx();
  ctx.doc.paths = [road('p', [{ x: 1, y: 5 }, { x: 9, y: 5 }])];
  ctx.doc.objects.push(crate('o', 5, 5));
  const t = new SelectTool(ctx);
  expect(hitPath(ctx, { x: 2, y: 5.9 })?.id).toBe('p');
  expect(hitPath(ctx, { x: 2, y: 6.3 })?.id).toBe('p');
  expect(hitPath(ctx, { x: 2, y: 6.5 })).toBe(null);
  t.onPointerDown(ptr(2, 5.5)); t.onPointerUp(ptr(2, 5.5));
  expect(ctx.calls.selected).toEqual(['p']);
  t.onPointerDown(ptr(5, 5)); t.onPointerUp(ptr(5, 5));
  expect(ctx.calls.selected).toEqual(['o']);
  t.onPointerDown(ptr(2, 5, { shift: true })); t.onPointerUp(ptr(2, 5));
  expect(ctx.calls.selected).toEqual(['o', 'p']);
  t.onPointerDown(ptr(2, 5, { shift: true })); t.onPointerUp(ptr(2, 5));
  expect(ctx.calls.selected).toEqual(['o']);
  // A thin path is still hit within 4 screen px (70 px per square in the fake).
  ctx.doc.paths = [{ ...road('thin', [{ x: 1, y: 8 }, { x: 9, y: 8 }]), width: 0.04 }];
  expect(hitPath(ctx, { x: 3, y: 8 + 3.5 / 70 })?.id).toBe('thin');
  expect(hitPath(ctx, { x: 3, y: 8 + 4.5 / 70 })).toBe(null);
});

test('dragging moves selected paths and props together as one step', async () => {
  const ctx = await fakeCtx();
  const path = road('p', [{ x: 1, y: 5 }, { x: 5, y: 5 }]);
  ctx.doc.paths = [path];
  ctx.doc.objects.push(crate('o', 2.5, 2.5));
  ctx.select(['o', 'p']);
  const t = new SelectTool(ctx);
  // Pressing on the selected path drags both; the delta (2.1, 1.2) snaps to (2, 1).
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(4, 5.5));
  expect(ctx.doc.paths![0]).not.toBe(path);
  expect(path.points).toEqual([{ x: 1, y: 5 }, { x: 5, y: 5 }]);
  t.onPointerMove(ptr(5.1, 6.2));
  t.onPointerUp(ptr(5.1, 6.2));
  expect(ctx.calls.selected).toEqual(['o', 'p']);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 4.5, y: 3.5 });
  expect(ctx.doc.paths![0].points).toEqual([{ x: 3, y: 6 }, { x: 7, y: 6 }]);
  ctx.history.undo();
  expect(ctx.doc.objects[0].pos).toEqual({ x: 2.5, y: 2.5 });
  expect(ctx.doc.paths![0].points).toEqual([{ x: 1, y: 5 }, { x: 5, y: 5 }]);
  expect(ctx.history.canUndo()).toBe(false);
  // With Alt the delta is free; a drag that snaps back to the start records nothing.
  t.onPointerDown(ptr(3, 5, { alt: true }));
  t.onPointerMove(ptr(3.3, 5.1, { alt: true }));
  t.onPointerUp(ptr(3.3, 5.1));
  expect(ctx.doc.paths![0].points[0].x).toBeCloseTo(1.3, 9);
  ctx.history.undo();
  const stored = ctx.doc.paths![0];
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(3.2, 5.1));
  t.onPointerUp(ptr(3.2, 5.1));
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(6, 7));
  t.onPointerMove(ptr(3.1, 5));
  t.onPointerUp(ptr(3.1, 5));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.doc.paths![0]).toBe(stored);
  expect(ctx.doc.paths![0].points).toEqual([{ x: 1, y: 5 }, { x: 5, y: 5 }]);
});

test('Delete removes selected paths and objects', async () => {
  const ctx = await fakeCtx();
  ctx.doc.paths = [road('p', [{ x: 1, y: 5 }, { x: 5, y: 5 }]), road('q', [{ x: 1, y: 8 }, { x: 5, y: 8 }])];
  ctx.doc.objects.push(crate('o', 2.5, 2.5));
  ctx.select(['o', 'p']);
  const t = new SelectTool(ctx);
  // The size keys only touch objects.
  t.onKey(key(']'));
  expect(ctx.doc.paths.map((p) => p.points)).toEqual([[{ x: 1, y: 5 }, { x: 5, y: 5 }], [{ x: 1, y: 8 }, { x: 5, y: 8 }]]);
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.doc.objects).toEqual([]);
  expect(ctx.doc.paths!.map((p) => p.id)).toEqual(['q']);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['o']);
  expect(ctx.doc.paths!.map((p) => p.id)).toEqual(['p', 'q']);
});

test('a press after a lost release commits the move first', async () => {
  const ctx = await fakeCtx();
  ctx.doc.paths = [road('p', [{ x: 1, y: 5 }, { x: 5, y: 5 }])];
  ctx.doc.objects.push(crate('o', 8.5, 8.5));
  const t = new SelectTool(ctx);
  ctx.select(['p']);
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(4, 6));
  // The release never arrives; the next press grabs a prop.
  t.onPointerDown(ptr(8.5, 8.5)); t.onPointerUp(ptr(8.5, 8.5));
  expect(ctx.calls.selected).toEqual(['o']);
  expect(ctx.doc.paths[0].points).toEqual([{ x: 2, y: 6 }, { x: 6, y: 6 }]);
  ctx.history.undo();
  expect(ctx.doc.paths[0].points).toEqual([{ x: 1, y: 5 }, { x: 5, y: 5 }]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('moving a path far off the map is clamped so the map still saves and reopens', async () => {
  const ctx = await fakeCtx();
  ctx.doc.paths = [road('p', [{ x: 1, y: 5 }, { x: 9, y: 5 }])];
  ctx.calls.selected = ['p'];
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(5, 5));
  t.onPointerMove(ptr(5000, 5000));
  t.onPointerUp(ptr(5000, 5000));
  const xs = ctx.doc.paths![0].points.map((q) => q.x);
  expect(Math.max(...xs)).toBeLessThanOrEqual(1010);
  expect(() => loadProject(saveProject(ctx.doc, new Map()))).not.toThrow();
});

test('dragging a wall line moves the whole wall by whole squares, in one undo step', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1.05));
  t.onPointerMove(ptr(3.8, 1.6));
  t.onPointerMove(ptr(4.4, 2.2));
  t.onPointerUp(ptr(4.4, 2.2));
  expect(ctx.calls.selected).toEqual(['w']);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 2, y: 2 }, { x: 6, y: 2 }]);
  ctx.history.undo();
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('a moved room wall loses its room link; a drag back to the start records nothing', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'], room: true });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1)); t.onPointerMove(ptr(3, 1.4)); t.onPointerUp(ptr(3, 1.4));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.doc.walls[0].room).toBe(true);
  t.onPointerDown(ptr(3, 1)); t.onPointerMove(ptr(3, 3)); t.onPointerUp(ptr(3, 3));
  expect(ctx.doc.walls[0]).toEqual({ id: 'w', points: [{ x: 1, y: 3 }, { x: 5, y: 3 }], kinds: ['wall'] });
});

test('a wall cannot be dragged off the map', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1)); t.onPointerMove(ptr(12, -4)); t.onPointerUp(ptr(12, -4));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 6, y: 0 }, { x: 10, y: 0 }]);
});

test('a selected object and wall move together', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 7.5, y: 7.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  ctx.select(['o', 'w']);
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1)); t.onPointerMove(ptr(2, 2)); t.onPointerUp(ptr(2, 2));
  expect(ctx.calls.selected).toEqual(['o', 'w']);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 0, y: 2 }, { x: 4, y: 2 }]);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 6.5, y: 8.5 });
  ctx.history.undo();
  expect(ctx.doc.objects[0].pos).toEqual({ x: 7.5, y: 7.5 });
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }]);
});

test('dragging a corner reshapes its wall and the wall joined there', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'a', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  ctx.doc.walls.push({ id: 'b', points: [{ x: 5, y: 1 }, { x: 5, y: 5 }], kinds: ['wall'], room: true });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(5.03, 1.02));
  t.onPointerMove(ptr(6.1, 1.9));
  t.onPointerUp(ptr(6.1, 1.9));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 6, y: 2 }]);
  expect(ctx.doc.walls[1]).toEqual({ id: 'b', points: [{ x: 6, y: 2 }, { x: 5, y: 5 }], kinds: ['wall'] });
  ctx.history.undo();
  expect(ctx.doc.walls[0].points[1]).toEqual({ x: 5, y: 1 });
  expect(ctx.doc.walls[1].points[0]).toEqual({ x: 5, y: 1 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('dragging a door slides it along its wall; its end dots slide it too', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 0, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 6, y: 2 }], kinds: ['wall', 'door', 'wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(2.5, 2.02));
  t.onPointerMove(ptr(4.6, 3));
  t.onPointerUp(ptr(4.6, 3));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 0, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }, { x: 6, y: 2 }]);
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
  t.onPointerDown(ptr(4, 2));
  t.onPointerMove(ptr(2, 2));
  t.onPointerUp(ptr(2, 2));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 0, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 6, y: 2 }]);
  ctx.history.undo();
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('cancelling mid-drag (tool switch) puts a dragged corner back', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(2, 3));
  expect(ctx.doc.walls[0].points[0]).toEqual({ x: 2, y: 3 });
  t.cancel();
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('a click anywhere on a thick wall selects it', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 3 }, { x: 6, y: 3 }], kinds: ['wall'], style: 'masonry', thickness: 'thick' });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3.5, 3.26)); t.onPointerUp(ptr(3.5, 3.26));
  expect(ctx.calls.selected).toEqual(['w']);
});

const drag = (t: SelectTool, from: [number, number], to: [number, number], mods = {}) => {
  t.onPointerDown(ptr(...from, mods)); t.onPointerMove(ptr(...to, mods)); t.onPointerUp(ptr(...to, mods));
};
const lamp = (id: string, x: number, y: number) => ({ id, pos: { x, y }, radius: 4, color: '#ffffff', intensity: 1 });

test('a dragged group keeps its arrangement and brings its lights', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 2.5, 2.5), crate('b', 3.1, 3.45));
  ctx.doc.lights.push(lamp('l', 2.2, 2.9), lamp('other', 8, 8));
  const t = new SelectTool(ctx);
  ctx.select(['a', 'b', 'l']);
  drag(t, [2.5, 2.5], [4.6, 3.4]);
  expect(ctx.doc.objects.map((o) => o.pos)).toEqual([{ x: 4.5, y: 3.5 }, { x: 5.1, y: 4.45 }]);
  expect(ctx.doc.lights[0].pos.x).toBeCloseTo(4.2);
  expect(ctx.doc.lights[0].pos.y).toBeCloseTo(3.9);
  expect(ctx.doc.lights[1].pos).toEqual({ x: 8, y: 8 });
  ctx.history.undo();
  expect(ctx.doc.objects[1].pos).toEqual({ x: 3.1, y: 3.45 });
  expect(ctx.doc.lights[0].pos).toEqual({ x: 2.2, y: 2.9 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('a group with a wall moves by whole squares and stops where the wall does', async () => {
  const ctx = await fakeCtx(); // 10 x 10
  ctx.doc.walls.push({ id: 'w', points: [{ x: 6, y: 1 }, { x: 8, y: 1 }], kinds: ['wall'] });
  ctx.doc.objects.push(crate('a', 6.5, 2.5));
  ctx.doc.lights.push(lamp('l', 7, 3));
  ctx.doc.paths = [road('p', [{ x: 1, y: 6 }, { x: 5, y: 6 }])];
  const t = new SelectTool(ctx);
  ctx.select(['w', 'a', 'l', 'p']);
  drag(t, [6.5, 2.5], [12, 2.8]);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 8, y: 1 }, { x: 10, y: 1 }]);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 8.5, y: 2.5 });
  expect(ctx.doc.lights[0].pos).toEqual({ x: 9, y: 3 });
  expect(ctx.doc.paths[0].points[0]).toEqual({ x: 3, y: 6 });
});

test('Alt moves a group freely, and an object alone still lands on the grid', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 2.7, 2.6), crate('b', 6, 6));
  const t = new SelectTool(ctx);
  drag(t, [2.7, 2.6], [4.7, 2.6]);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 4.5, y: 2.5 });
  ctx.select(['a', 'b']);
  drag(t, [6, 6], [6.3, 6.2], { alt: true });
  expect(ctx.doc.objects[0].pos.x).toBeCloseTo(4.8);
  expect(ctx.doc.objects[1].pos.y).toBeCloseTo(6.2);
});

test('cancelling a drag puts objects and lights back', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 2.5, 2.5));
  ctx.doc.lights.push(lamp('l', 3, 3));
  const t = new SelectTool(ctx);
  ctx.select(['a', 'l']);
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerMove(ptr(5, 5));
  expect(ctx.doc.lights[0].pos).toEqual({ x: 5.5, y: 5.5 });
  t.cancel();
  expect(ctx.doc.lights[0].pos).toEqual({ x: 3, y: 3 });
  expect(ctx.doc.objects[0].pos).toEqual({ x: 2.5, y: 2.5 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('an off-grid object lands exactly on the grid wherever it starts', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  for (let i = 1; i < 60; i++) {
    ctx.doc.objects = [crate('a', 1 + i * 0.037, 2 + i * 0.041)];
    const { x, y } = ctx.doc.objects[0].pos;
    drag(t, [x, y], [x + 3.3, y + 2.2]);
    const p = ctx.doc.objects[0].pos;
    expect([(p.x * 2) % 1, (p.y * 2) % 1]).toEqual([0, 0]);
  }
});

test.each([
  ['down right', [1, 1], [5, 5]], ['up left', [5, 5], [1, 1]], ['down left', [5, 1], [1, 5]], ['up right', [1, 5], [5, 1]],
] as [string, [number, number], [number, number]][])('a drag on empty ground selects what is inside (%s)', async (_n, from, to) => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 8, 8));
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(...from)); t.onPointerMove(ptr(3, 3)); t.onPointerMove(ptr(...to));
  expect(ctx.calls.previewRect).toEqual({ x: 1, y: 1, w: 4, h: 4 });
  expect(ctx.calls.previewLook).toBe('select');
  t.onPointerUp(ptr(...to));
  expect(ctx.calls.selected).toEqual(['a']);
  expect(ctx.calls.previewRect).toBe(null);
  expect(ctx.history.canUndo()).toBe(false);
});

test('Shift adds a box to the selection', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 8, 8), crate('c', 3, 4));
  const t = new SelectTool(ctx);
  ctx.select(['b', 'a']);
  drag(t, [1, 1], [5, 5], { shift: true });
  expect(ctx.calls.selected).toEqual(['b', 'a', 'c']);
});

test('Escape drops the box and keeps the selection from before it', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 8, 8));
  const t = new SelectTool(ctx);
  ctx.select(['b']);
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(5, 5));
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.calls.previewRect).toBe(null);
  expect(ctx.calls.selected).toEqual(['b']);
  t.onPointerMove(ptr(6, 6)); t.onPointerUp(ptr(6, 6));
  expect(ctx.calls.previewRect).toBe(null);
  expect(ctx.calls.selected).toEqual(['b']);
});

test('Undo while a box is dragged takes back the box, and nothing else', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 8, 8));
  const t = new SelectTool(ctx);
  ctx.select(['b']);
  expect(t.takeBack()).toBe(false);
  t.onPointerDown(ptr(1, 1));
  expect(t.takeBack()).toBe(false);
  t.onPointerMove(ptr(5, 5));
  expect(t.takeBack()).toBe(true);
  expect(ctx.calls.previewRect).toBe(null);
  t.onPointerMove(ptr(6, 6)); t.onPointerUp(ptr(6, 6));
  expect(ctx.calls.selected).toEqual(['b']);
  expect(t.takeBack()).toBe(false);
});

test('taking an object in the hand lets go of what was picked, so that Delete finds nothing until one is placed', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3));
  const t = new SelectTool(ctx);
  ctx.select(['a']);
  t.startPlacing('starter:barrel');
  expect(ctx.calls.selected).toEqual([]);
  t.onKey(key('Delete'));
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['a']);
  expect(t.placeAsset).toBe('starter:barrel');
  t.onPointerDown(ptr(6, 6, { shift: true }));
  expect(ctx.doc.objects).toHaveLength(2);
  t.onKey(key('Delete'));
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['a']);
});

test('a press that barely moves is a click, and leaving the tool drops the box', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3));
  const t = new SelectTool(ctx);
  ctx.select(['a']);
  drag(t, [1, 1], [1.03, 1.03]); // about 3 screen pixels
  expect(ctx.calls.selected).toEqual([]);
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(5, 5));
  t.cancel();
  expect(ctx.calls.previewRect).toBe(null);
  t.onPointerUp(ptr(5, 5));
  expect(ctx.calls.selected).toEqual([]);
});

test('a press on an object, or while placing, never starts a box', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 5, 5));
  const t = new SelectTool(ctx);
  drag(t, [3, 3], [4, 4]);
  expect(ctx.calls.selected).toEqual(['a']);
  expect(ctx.calls.previewRect).toBe(null);
  t.placeAsset = 'starter:crate';
  drag(t, [8, 1], [2, 8]);
  expect(ctx.calls.selected).toHaveLength(1);
  expect(ctx.doc.objects).toHaveLength(3);
});

test('a rug goes under the furniture already on its layer, and a later rug on top of it', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  const put = (asset: string, x = 5) => { t.placeAsset = `starter:${asset}`; t.onPointerDown(ptr(x, 5)); t.onPointerUp(ptr(x, 5)); };
  for (const a of ['table', 'chair', 'large-rug', 'round-rug', 'crate']) put(a);
  const order = [...ctx.doc.objects].sort((a, b) => a.z - b.z).map((o) => o.asset.slice('starter:'.length));
  expect(order).toEqual(['large-rug', 'round-rug', 'table', 'chair', 'crate']);
});

test('a bridge goes under the cart that already stands there', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  for (const a of ['cart', 'stone-bridge', 'jetty']) { t.placeAsset = `starter:${a}`; t.onPointerDown(ptr(5, 5)); t.onPointerUp(ptr(5, 5)); }
  const order = [...ctx.doc.objects].sort((a, b) => a.z - b.z).map((o) => o.asset.slice('starter:'.length));
  expect(order).toEqual(['stone-bridge', 'jetty', 'cart']);
});

test('Delete takes a whole house with its roof, or says that the roof is locked and keeps the selection', async () => {
  const ctx = await fakeCtx(house());
  const t = new SelectTool(ctx), all = ctx.doc.walls.map((w) => w.id), roofs = ctx.doc.layers.find((l) => l.kind === 'roofs')!;
  ctx.select(all);
  roofs.locked = true;
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.calls.notices).toEqual(['Roofs is locked']);
  expect(ctx.calls.selected).toEqual(all);
  expect(ctx.history.canUndo()).toBe(false);
  roofs.locked = false;
  t.onKey(key('Delete'));
  expect(ctx.doc.walls).toEqual([]);
  expect(ctx.doc.rooms!.roofs).toBeUndefined();
  expect(ctx.calls.selected).toEqual([]);
});

/** A Select tool with a copy of the whole house waiting to be set down at (12, 10). */
async function setting(lands = true) {
  const ctx = await fakeCtx(house()), t = new SelectTool(ctx), at: Vec2[] = [], landed: Clip[] = [];
  const clip = copyItems(ctx.doc, ctx.doc.walls.map((w) => w.id)).clip!;
  let changes = 0;
  t.onPlacingChange = () => void changes++;
  t.startSetDown(clip, { x: 12, y: 10 }, (c, p) => { landed.push(c); at.push(p); return lands; });
  return { ctx, t, at, landed, clip, changes: () => changes };
}

test('a copied room shows its outline and follows the pointer in whole squares, inside the map', async () => {
  const { ctx, t, at, clip, changes } = await setting(), before = structuredClone(ctx.doc);
  expect(ctx.calls.previewCopy).toEqual(outlineOf(clip));
  expect(ctx.calls.copyAt).toEqual(landing(ctx.doc, clip, { x: 12, y: 10 }));
  expect(changes()).toBe(1);
  t.onPointerMove(ptr(15.2, 11.9));
  expect(ctx.calls.copyAt).toEqual({ x: 9, y: 7 });
  t.onPointerMove(ptr(-30, 500));
  expect(ctx.calls.copyAt).toEqual({ x: -2, y: 13 });
  expect(at).toEqual([]);
  expect(ctx.doc).toEqual(before);
});

test('a press sets the room down there, once, and grabs nothing', async () => {
  const { ctx, t, at, changes } = await setting();
  ctx.doc.objects.push(crate('c', 6.5, 4.5));
  t.onPointerDown(ptr(6.5, 4.5, { button: 2 }));
  expect(at).toEqual([]);
  t.onPointerDown(ptr(6.5, 4.5)); t.onPointerMove(ptr(9, 9)); t.onPointerUp(ptr(9, 9));
  expect(at).toEqual([{ x: 6.5, y: 4.5 }]);
  expect(ctx.calls.previewCopy).toBeNull();
  expect(t.setDown).toBeNull();
  expect(changes()).toBe(2);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 6.5, y: 4.5 });
  expect(ctx.calls.selected).toEqual([]);
});

test('when the room cannot land there, the outline stays', async () => {
  const { ctx, t, at } = await setting(false);
  t.onPointerDown(ptr(6.5, 4.5)); t.onPointerUp(ptr(6.5, 4.5));
  expect(at).toHaveLength(1);
  expect(ctx.calls.previewCopy).not.toBeNull();
  t.onPointerDown(ptr(8.5, 4.5));
  expect(at).toHaveLength(2);
});

test.each([
  ['Escape', (t: SelectTool) => expect(t.onKey(key('Escape'))).toBe(true)],
  ['another tool', (t: SelectTool) => t.cancel()],
  ['undo', (t: SelectTool) => expect(t.stopSetDown()).toBe(true)],
])('%s drops the outline and changes nothing', async (_n, drop) => {
  const { ctx, t, at } = await setting(), before = structuredClone(ctx.doc), walls = ctx.doc.walls.map((w) => w.id);
  ctx.select(walls);
  drop(t);
  expect([ctx.calls.previewCopy, t.setDown]).toEqual([null, null]);
  expect(t.stopSetDown()).toBe(false);
  expect(at).toEqual([]);
  expect(ctx.doc).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.selected).toEqual(walls);
});

test('a save leaves the outline up, and keys change nothing while it is', async () => {
  const { ctx, t } = await setting(), before = structuredClone(ctx.doc);
  ctx.select(ctx.doc.walls.map((w) => w.id));
  expect(t.commitPending()).toBe(false);
  expect(t.onKey(key('Delete'))).toBe(false);
  expect(t.setDown).not.toBeNull();
  expect(ctx.calls.previewCopy).not.toBeNull();
  expect(ctx.doc).toEqual(before);
});

/** A Select tool on the two-room house at (2, 2) to (10, 6), without a roof, with a crate and a lamp in it; everything in it is picked. */
async function picked(change: (doc: MapDoc) => void = () => {}) {
  const doc = house();
  doc.rooms!.roofs = undefined;
  doc.objects.push(crate('c', 3.5, 3.5), crate('far', 20.5, 15.5));
  doc.lights.push(lamp('l', 8.5, 4));
  change(doc);
  const ctx = await fakeCtx(doc), t = new SelectTool(ctx), ids = itemsInBox(doc, { x: 1.5, y: 1.5, w: 13, h: 6 });
  ctx.select(ids);
  return { ctx, t, ids, doc, before: snapshot(doc), outline: roomOutline(roomShape(doc, wholeRooms(doc, ids)!).clip) };
}
/** The top-left square that has a room. */
const corner = (doc: MapDoc) => { const i = doc.rooms!.ids.findIndex((n) => n > 0); return [i % doc.width, Math.floor(i / doc.width)]; };

test('dragging a whole room moves it whole, without a word', async () => {
  const labels: string[] = [];
  const { ctx, t, ids, doc, before, outline } = await picked();
  const apply = ctx.history.apply.bind(ctx.history);
  ctx.history.apply = (c) => { labels.push(c.label); apply(c); };
  t.onPointerDown(ptr(2, 3.5));
  expect(t.carry).toBeNull();
  t.onPointerMove(ptr(5.2, 5.4));
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.calls.previewCopy).toEqual(outline);
  expect([ctx.calls.copyAt, ctx.calls.marksMove]).toEqual([{ x: 3, y: 2 }, true]);
  expect(t.carry).toMatchObject({ ids, outline, d: { x: 3, y: 2 } });
  t.onPointerUp(ptr(5.2, 5.4));
  expect([t.carry, ctx.calls.previewCopy, ctx.calls.marksMove]).toEqual([null, null, false]);
  expect(corner(doc)).toEqual([5, 4]);
  expect(doc.objects.map((o) => o.pos)).toEqual([{ x: 6.5, y: 5.5 }, { x: 20.5, y: 15.5 }]);
  expect(doc.lights[0].pos).toEqual({ x: 11.5, y: 6 });
  expect(ctx.calls.groundDirty).toBeGreaterThan(0);
  expect(ctx.calls.notices).toEqual([]);
  expect([...ctx.calls.selected].sort()).toEqual([...ids].sort());
  expect(labels).toEqual(['Move']);

  // Again at once, without picking anything anew.
  drag(t, [5, 5.5], [9, 5.5]);
  expect(corner(doc)).toEqual([9, 4]);
  ctx.history.undo(); ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
  expect(snapshot(doc)).toEqual(before);
});

test('a house goes by whole squares also with Alt and with snapping off', async () => {
  for (const [snap, alt] of [[true, true], [false, false], [false, true]] as const) {
    const { ctx, t, doc } = await picked();
    ctx.calls.snap = snap;
    drag(t, [2, 3.5], [4.8, 4.3], { alt });
    expect(corner(doc)).toEqual([5, 3]);
    expect(doc.objects[0].pos).toEqual({ x: 6.5, y: 4.5 });
  }
});

test('a house can be held anywhere: floor, roof, eaves, door, corner or furniture', async () => {
  const holds: [string, number, number, boolean][] = [['floor', 5.5, 5.5, false], ['roof', 5.5, 5.5, true], ['eaves', 1.8, 4, true], ['door', 4.5, 7, false], ['corner', 2, 2, false], ['crate', 3.5, 3.5, false]];
  for (const [what, x, y, roofed] of holds) {
    const { ctx, t, ids, doc } = await picked((d) => { if (roofed) d.rooms!.roofs = house().rooms!.roofs; });
    drag(t, [x, y], [x + 4, y + 3]);
    expect(corner(doc), what).toEqual([6, 5]);
    expect([...ctx.calls.selected].sort(), what).toEqual([...ids].sort());
  }
});

test('a click on a picked house picks what is under it', async () => {
  const { ctx, t, ids, doc, before } = await picked();
  const click = (x: number, y: number) => { ctx.select(ids); t.onPointerDown(ptr(x, y)); t.onPointerMove(ptr(x + 0.02, y)); t.onPointerUp(ptr(x + 0.02, y)); return ctx.calls.selected; };
  expect(click(5.5, 5.5)).toEqual([]);
  expect(click(3.5, 3.5)).toEqual(ids);
  const door = doc.walls.find((w) => w.points.some((p) => p.y === 7) && w.kinds.includes('door'))!;
  expect(click(4.5, 7)).toEqual([`opening:${door.id}@4.5,7`]);
  doc.rooms!.roofs = house().rooms!.roofs;
  expect(click(5.5, 5.5)).toEqual([expect.stringMatching(/^roof:/)]);
  doc.rooms!.roofs = undefined;
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
});

test('an object or a wall in a picked house that is not picked itself still drags alone', async () => {
  const { ctx, t, ids, doc } = await picked((d) => void d.walls.push({ id: 'bench', points: [{ x: 3, y: 5.5 }, { x: 5, y: 5.5 }], kinds: ['wall'] }));
  const some = ids.filter((id) => id !== 'c' && id !== 'bench');
  ctx.select(some);
  drag(t, [3.5, 3.5], [5.5, 4.5]);
  expect(doc.objects[0].pos).toEqual({ x: 5.5, y: 4.5 });
  ctx.select(some);
  drag(t, [4.5, 5.5], [5.5, 5.5]);
  expect(doc.walls.find((w) => w.id === 'bench')!.points).toEqual([{ x: 4, y: 5.5 }, { x: 6, y: 5.5 }]);
  expect(corner(doc)).toEqual([2, 2]);
});

test('a house that ends where it began adds no step', async () => {
  const { ctx, t, doc, before } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6)); t.onPointerMove(ptr(2.2, 3.3)); t.onPointerUp(ptr(2.2, 3.3));
  expect(ctx.calls.previewCopy).toBeNull();
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
});

test('Escape puts back a house, objects or one wall, and keeps the selection', async () => {
  const drags: [string, [number, number], (doc: MapDoc) => string[] | null][] = [
    ['house', [2, 3.5], () => null], ['objects', [3.5, 3.5], () => ['c', 'l']], ['wall', [2, 3.5], (d) => [d.walls.find((w) => w.points.every((p) => p.x === 2))!.id]],
  ];
  for (const [what, at, pick] of drags) {
    const { ctx, t, doc, ids, before } = await picked(), chosen = pick(doc) ?? ids;
    ctx.select(chosen);
    t.onPointerDown(ptr(...at)); t.onPointerMove(ptr(at[0] + 4, at[1] + 2));
    expect(t.onKey(key('Escape')), what).toBe(true);
    t.onPointerMove(ptr(at[0] + 5, at[1] + 2)); t.onPointerUp(ptr(at[0] + 5, at[1] + 2));
    expect(snapshot(doc), what).toEqual(before);
    expect(ctx.calls.selected, what).toEqual(chosen);
    expect([t.carry, ctx.calls.previewCopy, ctx.history.canUndo()], what).toEqual([null, null, false]);
  }
});

test('Escape puts back a reshaped corner and a slid door', async () => {
  for (const at of [[2, 2], [4.5, 7]] as [number, number][]) {
    const { ctx, t, doc, before } = await picked();
    ctx.select([]);
    t.onPointerDown(ptr(...at)); t.onPointerMove(ptr(at[0] - 1, at[1]));
    expect(snapshot(doc)).not.toEqual(before);
    t.onKey(key('Escape'));
    t.onPointerUp(ptr(at[0] - 1, at[1]));
    expect(snapshot(doc)).toEqual(before);
    expect(ctx.calls.selected).toHaveLength(1);
    expect(ctx.history.canUndo()).toBe(false);
  }
});

test('one wall of a room with Alt, or all but one, drag alone', async () => {
  const doc = new MapBuilder('R', 24, 20, 'grass').room(2, 2, 6, 6, { floor: 'wood-planks' }).doc;
  expect(doc.walls).toHaveLength(4);
  for (const n of [1, 3]) {
    const ctx = await fakeCtx(structuredClone(doc)), t = new SelectTool(ctx), left = ctx.doc.walls.findIndex((w) => w.points.every((p) => p.x === 2));
    const ids = [left, ...[0, 1, 2, 3].filter((i) => i !== left)].slice(0, n).map((i) => ctx.doc.walls[i].id);
    ctx.select(ids);
    const mods = { alt: n === 1 };
    t.onPointerDown(ptr(2, 4.5, mods)); t.onPointerMove(ptr(5, 5.5, mods));
    expect([t.carry, ctx.calls.previewCopy]).toEqual([null, null]);
    t.onPointerUp(ptr(5, 5.5, mods));
    const moved = ctx.doc.walls.filter((w, i) => JSON.stringify(w.points) !== JSON.stringify(doc.walls[i].points));
    expect(moved.map((w) => w.id).sort()).toEqual([...ids].sort());
    expect(ctx.doc.rooms).toEqual(doc.rooms);
    expect(ctx.doc.layers).toEqual(doc.layers);
  }
});

test('a house stops at the edge of the map, and so does a wall that goes along', async () => {
  const { ctx, t, doc } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(-30, 500));
  expect(ctx.calls.copyAt).toEqual({ x: -2, y: 13 });
  t.onPointerUp(ptr(-30, 500));
  expect(corner(doc)).toEqual([0, 15]);

  const more = await picked((d) => void d.walls.push({ id: 'loose', points: [{ x: 12, y: 3 }, { x: 13.5, y: 3 }], kinds: ['wall'] }));
  drag(more.t, [2, 3.5], [40, 3.5]);
  expect(corner(more.doc)).toEqual([12, 2]);
  expect(more.doc.walls.find((w) => w.id === 'loose')!.points).toEqual([{ x: 22, y: 3 }, { x: 23.5, y: 3 }]);
});

test('a picked wall that lies partly off the map counts only as far as the map goes', async () => {
  const loose = (...ps: [number, number][]) => (d: MapDoc) => void d.walls.push({ id: 'loose', points: ps.map(([x, y]) => ({ x, y })), kinds: ps.slice(1).map(() => 'wall' as const) });
  const carry = async (change: (d: MapDoc) => void, to: [number, number]) => {
    const { ctx, t, ids, doc } = await picked(change);
    ctx.select([...new Set([...ids, 'loose'])]);
    t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(2.1, 3.5));
    expect(t.carry!.d).toEqual({ x: 0, y: 0 });
    t.onPointerMove(ptr(...to)); t.onPointerUp(ptr(...to));
    expect([...doc.rooms!.ids].filter((n) => n)).toHaveLength(45);
    return corner(doc);
  };
  expect(await carry(loose([-1, 9], [3, 9]), [5, 3.5])).toEqual([5, 2]);
  expect(await carry(loose([-1, 9], [3, 9]), [-9, 3.5])).toEqual([2, 2]);
  expect(await carry(loose([5, 9], [40, 9]), [1, 3.5])).toEqual([1, 2]);
  expect(await carry(loose([5, 9], [40, 9]), [30, 3.5])).toEqual([2, 2]);
  // Wholly outside, or leaving over a corner's side: only what is on the map stops the house.
  expect(await carry(loose([26, 9], [40, 9]), [50, 3.5])).toEqual([15, 2]);
  expect(await carry(loose([14, 4], [30, -12]), [50, 3.5])).toEqual([8, 2]);
});

test.each(['locked', 'hidden'] as const)('Walls %s while a house is carried puts it back and says why', async (how) => {
  const { ctx, t, doc } = await picked(), walls = doc.layers.find((l) => l.kind === 'walls')!;
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6.5));
  walls[how] = true;
  const before = snapshot(doc);
  expect(t.commitPending()).toBe(true);
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.calls.notices).toEqual([`Walls is ${how}`]);
  expect([t.carry, ctx.calls.previewCopy, ctx.calls.marksMove, ctx.history.canUndo()]).toEqual([null, null, false, false]);
});

test('a house whose rooms changed while it was carried is put back, with a word', async () => {
  const { ctx, t, doc } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6.5));
  doc.walls = doc.walls.filter((w) => !w.room);
  const before = snapshot(doc);
  expect(t.commitPending()).toBe(true);
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.calls.notices).toEqual(['The rooms changed while you dragged them, so nothing moved']);
  expect(ctx.history.canUndo()).toBe(false);
});

test('zoomed out, a press just outside a corner carries a picked house and reshapes one that is not picked', async () => {
  for (const whole of [true, false]) {
    const { ctx, t, doc } = await picked();
    ctx.pxPerSquare = () => 15;
    if (!whole) ctx.select([]);
    t.onPointerDown(ptr(1.6, 1.8)); t.onPointerMove(ptr(5, 5));
    expect(!!t.carry).toBe(whole);
    t.onPointerUp(ptr(5, 5));
    expect(corner(doc)).toEqual(whole ? [5, 5] : [2, 2]);
    expect(doc.walls.some((w) => w.points.some((p) => p.x === 5 && p.y === 5))).toBe(true);
    expect(ctx.history.canUndo()).toBe(true);
  }
});

test('a locked paint layer stops the house, says so, and leaves the map and the selection alone', async () => {
  const { ctx, t, ids, doc, before } = await picked((d) => { d.layers[0].locked = true; });
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6.5));
  // Undo right now must drop the house only, not take back the step before it as well.
  expect(t.commitPending()).toBe(true);
  expect(ctx.calls.notices).toEqual([`${doc.layers[0].name} is locked`]);
  expect(ctx.calls.previewCopy).toBeNull();
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.calls.selected).toEqual(ids);
  expect(ctx.history.canUndo()).toBe(false);
});

test('a dragged house says which locked or hidden layers kept their things', async () => {
  const { ctx, t, doc } = await picked((d) => { d.layers.find((l) => l.kind === 'lights')!.locked = true; });
  drag(t, [2, 3.5], [6, 6.5]);
  expect(corner(doc)).toEqual([6, 5]);
  expect(doc.lights[0].pos).toEqual({ x: 8.5, y: 4 });
  expect(ctx.calls.notices).toEqual(['What is on Lights stayed where it was']);
});

test('a save ends a carried house where it is, another tool puts it back, and keys change nothing meanwhile', async () => {
  const { ctx, t, doc, before } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6.5));
  for (const k of ['Delete', '[', ']']) expect(t.onKey(key(k))).toBe(false);
  t.cancel();
  expect([t.carry, ctx.calls.previewCopy]).toEqual([null, null]);
  t.onPointerUp(ptr(6, 6.5));
  expect(snapshot(doc)).toEqual(before);
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(6, 6.5));
  expect(t.commitPending()).toBe(false);
  expect(corner(doc)).toEqual([6, 5]);
  t.onPointerMove(ptr(9, 9)); t.onPointerUp(ptr(9, 9));
  expect(corner(doc)).toEqual([6, 5]);
});

test('with snapping off a placed object lands where it was clicked, and Alt snaps it', async () => {
  const ctx = await fakeCtx();
  ctx.calls.snap = false;
  const t = new SelectTool(ctx);
  for (const alt of [false, true]) {
    t.placeAsset = 'starter:crate';
    t.onPointerDown(ptr(3.6, 4.2, { alt })); t.onPointerUp(ptr(3.6, 4.2, { alt }));
  }
  expect(ctx.doc.objects.map((o) => o.pos)).toEqual([{ x: 3.6, y: 4.2 }, { x: 3.5, y: 4 }]);
});

test('with snapping off a drag is free, and Alt snaps it, also when only held at the start', async () => {
  const ctx = await fakeCtx();
  ctx.calls.snap = false;
  ctx.doc.objects.push(crate('a', 2.5, 2.5));
  const t = new SelectTool(ctx);
  drag(t, [2.5, 2.5], [3.8, 2.7]);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 3.8, y: 2.7 });
  drag(t, [3.8, 2.7], [5.7, 2.7], { alt: true });
  expect(ctx.doc.objects[0].pos).toEqual({ x: 5.5, y: 2.5 });
  t.onPointerDown(ptr(5.5, 2.5, { alt: true }));
  t.onPointerMove(ptr(7.7, 2.6));
  t.onPointerUp(ptr(7.7, 2.6));
  expect(ctx.doc.objects[0].pos).toEqual({ x: 7.5, y: 2.5 });
});

test('with snapping off a wall corner and a door move freely, and Alt snaps them', async () => {
  const ctx = await fakeCtx();
  ctx.calls.snap = false;
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 9, y: 2 }], kinds: ['wall', 'door', 'wall'], style: 'plain', thickness: 'standard' } as never);
  const t = new SelectTool(ctx);
  const at = (i: number) => ctx.doc.walls[0].points[i];
  drag(t, [9, 2], [8.3, 4.4]);
  expect(at(3)).toEqual({ x: 8.3, y: 4.4 });
  drag(t, [8.3, 4.4], [9.04, 2.05], { alt: true });
  expect(at(3)).toEqual({ x: 9, y: 2 });
  drag(t, [3.5, 2], [4.8, 2]);
  expect(at(1).x).toBeCloseTo(4.3, 9);
  drag(t, [4.8, 2], [6.7, 2], { alt: true });
  expect(at(1).x).toBeCloseTo(6.3, 9);
});

test('what is said after a placement: a hidden roof, and what stayed on closed layers', () => {
  const doc = house(), done = { command: { label: 'Move', do: () => {}, undo: () => {} }, ids: [], ground: [] };
  expect(placedNotice(doc, done)).toBeNull();
  expect(placedNotice(doc, { ...done, stayed: [] })).toBeNull();
  expect(placedNotice(doc, { ...done, roofsHidden: true })).toBe('Roofs is hidden');
  expect(placedNotice(doc, { ...done, stayed: ['Lights'] })).toBe('What is on Lights stayed where it was');
  expect(placedNotice(doc, { ...done, stayed: ['Lights', 'Upstairs'] })).toBe('What is on Lights and Upstairs stayed where it was');
  expect(placedNotice(doc, { ...done, stayed: ['Lights', 'Upstairs', 'Yard'] })).toBe('What is on Lights, Upstairs and Yard stayed where it was');
  expect(placedNotice(doc, { ...done, roofsHidden: true, stayed: ['Lights'] })).toBe('Roofs is hidden. What is on Lights stayed where it was.');
});

const TURN_KEYS: Record<TurnWay, KeyboardEvent> = { right: key('r'), left: key('R', { shiftKey: true }), mirror: key('f') };
/** The map as text with a number for each id: walls made on the way get random ones. */
function named(doc: MapDoc): unknown {
  const names = new Map<string, string>();
  return JSON.parse(JSON.stringify(snapshot({ ...doc, walls: doc.walls.map((w) => ({ ...w, id: '' })) })).replace(/[0-9a-f-]{36}/g, (id) => names.get(id) ?? (names.set(id, `#${names.size}`), `#${names.size - 1}`)));
}

test('R, Shift+R and F turn and mirror a whole house, one step each, and it stays picked', async () => {
  for (const way of ['right', 'left', 'mirror'] as const) {
    const { ctx, t, doc, ids, before } = await picked(), twin = structuredClone(doc);
    expect(t.onKey(TURN_KEYS[way])).toBe(true);
    const plan = turnItems(twin, ids, way, () => crypto.randomUUID())!;
    if ('notice' in plan) throw new Error(plan.notice);
    plan.command.do(twin);
    expect(named(doc), way).toEqual(named(twin));
    expect(snapshot(doc), way).not.toEqual(before);
    expect(ctx.calls.selected.length, way).toBe(plan.ids.length);
    expect(wholeRooms(doc, ctx.calls.selected)?.rooms, way).toEqual(wholeRooms(twin, plan.ids)!.rooms);
    expect(ctx.calls.selected, way).toEqual(expect.arrayContaining(['c', 'l']));
    expect(ctx.calls.groundDirty, way).toBeGreaterThan(0);
    ctx.history.undo();
    expect(ctx.history.canUndo(), way).toBe(false);
    expect(snapshot(doc), way).toEqual(before);
  }
});

test('R four times, or F twice, brings a house back exactly', async () => {
  for (const [way, times] of [['right', 4], ['left', 4], ['mirror', 2]] as const) {
    const { ctx, t, doc, ids } = await picked(), before = named(doc);
    for (let i = 0; i < times; i++) t.onKey(TURN_KEYS[way]);
    expect(named(doc), way).toEqual(before);
    expect([...ctx.calls.selected]).toHaveLength(ids.length);
  }
});

test('several objects turn as one block, 15 degrees at a time; one light alone has nothing to turn', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 4, 5), crate('b', 6, 5));
  ctx.doc.lights.push(lamp('l', 5, 2));
  const t = new SelectTool(ctx);
  ctx.select(['a', 'b']);
  expect(t.onKey(key('r'))).toBe(true);
  expect(ctx.doc.objects.map((o) => o.rotation)).toEqual([15, 15]);
  expect(ctx.doc.objects[0].pos.x).toBeCloseTo(5 - Math.cos(Math.PI / 12));
  expect(ctx.doc.objects[0].pos.y).toBeCloseTo(5 - Math.sin(Math.PI / 12));
  expect(ctx.calls.selected).toEqual(['a', 'b']);
  ctx.history.undo();
  ctx.select(['l']);
  expect(t.onKey(key('r'))).toBe(false);
  expect(ctx.history.canUndo()).toBe(false);
});

test('while a copied house is set down, R, Shift+R and F turn its outline under the pointer, and it lands turned', async () => {
  for (const way of ['right', 'left', 'mirror'] as const) {
    const { ctx, t, at, landed, clip } = await setting(), before = structuredClone(ctx.doc), copy = structuredClone(clip);
    ctx.select(ctx.doc.walls.map((w) => w.id));
    t.onPointerMove(ptr(14, 11));
    expect(t.onKey(TURN_KEYS[way])).toBe(true);
    const turned = turnClip(clip, way);
    expect(ctx.calls.previewCopy, way).toEqual(outlineOf(turned));
    expect(ctx.calls.copyAt, way).toEqual(landing(ctx.doc, turned, { x: 14, y: 11 }));
    expect(ctx.doc).toEqual(before);
    t.onPointerMove(ptr(12, 9));
    expect(ctx.calls.copyAt, way).toEqual(landing(ctx.doc, turned, { x: 12, y: 9 }));
    t.onPointerDown(ptr(12, 9));
    expect([at, landed], way).toEqual([[{ x: 12, y: 9 }], [turned]]);
    // What Paste remembers is this very clip: the next paste starts unturned.
    expect(clip).toEqual(copy);
  }
});

test('four turns while setting down bring the outline back to where it was', async () => {
  const { ctx, t, clip } = await setting(), at = ctx.calls.copyAt!, first = outlineOf(clip)!;
  for (let i = 0; i < 4; i++) t.turn('right');
  const place = (o: object, d: Vec2) => putOutline(moveBy(d), o as typeof first);
  const texts = (o: typeof first) => [...o.boxes, ...o.lines].map((x) => JSON.stringify(x)).sort();
  expect(texts(place(ctx.calls.previewCopy!, ctx.calls.copyAt!))).toEqual(texts(place(first, at)));
});

test('turning while a house is dragged, then letting go, is moving it and turning it, in one step', async () => {
  const L = 'left', R = 'right', M = 'mirror';
  const series: TurnWay[][] = [[R], [L], [M], [R, R], [R, M], [M, L], [R, R, R], [R, R, R, R]];
  // The house alone, with an uneven side, with a wall that leaves the map, and pushed back from the edge once turned.
  const odd = (d: MapDoc) => void d.walls.push({ id: 'bench', points: [{ x: 9, y: 9 }, { x: 14, y: 9 }], kinds: ['wall'] });
  const off = (d: MapDoc) => void d.walls.push({ id: 'bench', points: [{ x: -1, y: 5 }, { x: 5, y: 5 }], kinds: ['wall'] });
  const cases: [string, [number, number], (d: MapDoc) => void][] = [['alone', [5, 4], () => {}], ['odd', [4, 5], odd], ['off the map', [3, 5], off], ['by the edge', [3, 13], () => {}]];
  for (const [what, [dx, dy], change] of cases) for (const ways of series) {
    const name = `${what}: ${ways.join(', ')}`;
    const one = await picked(change), two = await picked(change), pick = [...new Set([...one.ids, 'bench'])];
    one.ctx.select(pick); two.ctx.select(pick);
    one.t.onPointerDown(ptr(2, 3.5)); one.t.onPointerMove(ptr(2 + dx, 3.5 + dy));
    for (const way of ways) expect(one.t.onKey(TURN_KEYS[way]), name).toBe(true);
    expect(snapshot(one.doc), name).toEqual(one.before);
    // A hand that shakes a little when it lets go changes nothing.
    one.t.onPointerMove(ptr(2.1 + dx, 3.4 + dy));
    one.t.onPointerUp(ptr(2.1 + dx, 3.4 + dy));
    drag(two.t, [2, 3.5], [2 + dx, 3.5 + dy]);
    for (const way of ways) two.t.onKey(TURN_KEYS[way]);
    expect(named(one.doc), name).toEqual(named(two.doc));
    one.ctx.history.undo();
    expect(one.ctx.history.canUndo(), name).toBe(false);
    expect(snapshot(one.doc), name).toEqual(one.before);
  }
});

test('a house turned while it is dragged follows the pointer on, up to the edge, with its marks turned too', async () => {
  const { ctx, t, doc, outline } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(7, 7.5));
  expect(ctx.calls.marks).toEqual(moveBy({ x: 0, y: 0 }));
  t.onKey(key('r'));
  // 9 wide and 5 tall at (2, 2), so 5 wide and 9 tall at (4, 0).
  const turn = turnBox({ x: 2, y: 2, w: 9, h: 5 }, 'right');
  expect(ctx.calls.previewCopy).toEqual(putOutline(turn, outline));
  expect([ctx.calls.marks, ctx.calls.copyAt]).toEqual([turn, { x: 5, y: 4 }]);
  t.onPointerMove(ptr(8, 6.5));
  expect(ctx.calls.copyAt).toEqual({ x: 6, y: 3 });
  t.onPointerMove(ptr(-40, 60));
  expect(ctx.calls.copyAt).toEqual({ x: -4, y: 11 });
  t.onPointerUp(ptr(-40, 60));
  expect(corner(doc)).toEqual([0, 11]);
  expect(ctx.calls.marks).toBeNull();
  const xs = doc.walls.flatMap((w) => w.points.map((p) => p.x)), ys = doc.walls.flatMap((w) => w.points.map((p) => p.y));
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 5, 11, 20]);
});

test('Escape puts a house turned while it was dragged back as it was', async () => {
  const { ctx, t, doc, before } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(7, 7.5));
  t.onKey(key('r'));
  t.onKey(key('Escape'));
  t.onPointerUp(ptr(7, 7.5));
  expect(snapshot(doc)).toEqual(before);
  expect([t.carry, ctx.calls.previewCopy, ctx.history.canUndo()]).toEqual([null, null, false]);
});

test('Delete and the size keys still do nothing while an outline waits or a house is dragged, turned or not', async () => {
  const waiting = await setting(), carried = await picked();
  waiting.ctx.select(waiting.ctx.doc.walls.map((w) => w.id));
  carried.t.onPointerDown(ptr(2, 3.5)); carried.t.onPointerMove(ptr(7, 7.5));
  for (const { ctx, t } of [waiting, carried]) {
    t.onKey(key('r'));
    const before = structuredClone(ctx.doc), shown = ctx.calls.previewCopy;
    for (const k of ['Delete', ']', '[']) expect(t.onKey(key(k))).toBe(false);
    expect(ctx.doc).toEqual(before);
    expect(ctx.calls.previewCopy).toBe(shown);
  }
});

test('a house wider than the map is tall cannot turn: a notice says so and nothing changes', async () => {
  const wide = async () => {
    const doc = new MapBuilder('W', 14, 10, 'grass').room(1, 2, 12, 5, { floor: 'wood-planks' }).doc, ctx = await fakeCtx(doc);
    const ids = doc.walls.map((w) => w.id);
    ctx.select(ids);
    return { ctx, doc, ids, t: new SelectTool(ctx), before: snapshot(doc) };
  };
  const NOTICE = 'There is no room to turn this on the map';
  const still = await wide();
  expect(still.t.onKey(key('r'))).toBe(true);
  expect([still.ctx.calls.notices, still.ctx.calls.selected, still.ctx.history.canUndo()]).toEqual([[NOTICE], still.ids, false]);
  expect(snapshot(still.doc)).toEqual(still.before);

  const pasted = await wide(), clip = copyItems(pasted.doc, pasted.ids).clip!, landed: Clip[] = [];
  pasted.t.startSetDown(clip, { x: 7, y: 5 }, (c) => { landed.push(c); return true; });
  const at = pasted.ctx.calls.copyAt;
  expect(pasted.t.onKey(key('r'))).toBe(true);
  expect([pasted.ctx.calls.notices, pasted.ctx.calls.copyAt]).toEqual([[NOTICE], at]);
  expect(pasted.ctx.calls.previewCopy).toEqual(outlineOf(clip));
  pasted.t.onPointerDown(ptr(7, 5));
  expect(landed).toEqual([clip]);

  const carried = await wide();
  carried.t.onPointerDown(ptr(1, 4.5)); carried.t.onPointerMove(ptr(2, 6.5));
  const outline = carried.ctx.calls.previewCopy;
  expect(carried.t.onKey(key('R', { shiftKey: true }))).toBe(true);
  expect([carried.ctx.calls.notices, carried.ctx.calls.copyAt]).toEqual([[NOTICE], { x: 1, y: 2 }]);
  expect(carried.ctx.calls.previewCopy).toBe(outline);
  carried.t.onKey(key('f'));
  expect(carried.ctx.calls.previewCopy).not.toBe(outline);
  carried.t.onPointerUp(ptr(2, 6.5));
  expect(corner(carried.doc)).toEqual([2, 4]);
});

test('R after dragging a house past the edge: it lands where it shows, and else goes on under the pointer', async () => {
  // Past the left edge first, then turned.
  const { ctx, t } = await picked();
  t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(-8, 3.5));
  expect(ctx.calls.copyAt).toEqual({ x: -2, y: 0 });
  t.onKey(key('r'));
  const shown = ctx.calls.copyAt;
  t.onPointerMove(ptr(-8.1, 3.6));
  expect(ctx.calls.copyAt).toEqual(shown);
  t.onPointerMove(ptr(2, 3.5));
  expect(ctx.calls.copyAt).toEqual({ x: 0, y: 0 });
  t.onPointerMove(ptr(6, 5.5));
  expect(ctx.calls.copyAt).toEqual({ x: 4, y: 2 });

  // Turned first, then past the bottom edge and back; and pushed back from it by the turn.
  const more = await picked();
  more.t.onPointerDown(ptr(2, 3.5)); more.t.onPointerMove(ptr(3, 3.5));
  more.t.onKey(key('r'));
  more.t.onPointerMove(ptr(3, 60));
  expect(more.ctx.calls.copyAt).toEqual({ x: 1, y: 11 });
  more.t.onKey(key('r')); more.t.onKey(key('r'));
  more.t.onPointerMove(ptr(3, 3.5));
  expect(more.ctx.calls.copyAt).toEqual({ x: 1, y: 0 });

  // Let go right after R: moved as far as it goes and then turned.
  const one = await picked(), two = await picked();
  one.t.onPointerDown(ptr(2, 3.5)); one.t.onPointerMove(ptr(-8, 3.5));
  one.t.onKey(key('r'));
  one.t.onPointerUp(ptr(-8, 3.5));
  drag(two.t, [2, 3.5], [-8, 3.5]);
  two.t.onKey(key('r'));
  expect(named(one.doc)).toEqual(named(two.doc));
});

test('R, Shift+R and F while an object is dragged turn it, and the drag goes on, in one step', async () => {
  for (const [way, rotation, flipX] of [['right', 15, false], ['left', 345, false], ['mirror', 0, true]] as const) {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.objects.push(crate('a', 3, 3));
    t.onPointerDown(ptr(3.2, 3.2)); t.onPointerMove(ptr(4.4, 4.4));
    expect(ctx.doc.objects[0].pos).toEqual({ x: 4, y: 4 });
    expect(t.onKey(TURN_KEYS[way])).toBe(true);
    expect(ctx.doc.objects[0], way).toMatchObject({ pos: { x: 4, y: 4 }, rotation, flipX });
    t.onPointerMove(ptr(7.2, 7.2)); t.onPointerUp(ptr(7.2, 7.2));
    expect(ctx.doc.objects[0], way).toMatchObject({ pos: { x: 7, y: 7 }, rotation, flipX });
    ctx.history.undo();
    expect(ctx.doc.objects[0], way).toMatchObject({ pos: { x: 3, y: 3 }, rotation: 0, flipX: false });
    expect(ctx.history.canUndo()).toBe(false);
    ctx.history.redo();
    expect(ctx.doc.objects[0], way).toMatchObject({ pos: { x: 7, y: 7 }, rotation, flipX });
  }
});

test('a dragged group, with a road and a lamp or with a wall, turns as one block and goes on under the pointer', async () => {
  const things = (d: MapDoc) => { d.objects.push(crate('a', 6, 6), crate('b', 9, 7)); d.lights.push(lamp('l', 8, 9)); d.paths = [road('p', [{ x: 5, y: 8 }, { x: 9, y: 10 }])]; };
  const withWall = (d: MapDoc) => { d.objects.push(crate('a', 6, 6)); d.walls.push({ id: 'w', points: [{ x: 5, y: 8 }, { x: 10, y: 8 }], kinds: ['wall'] }); };
  const wall = (d: MapDoc) => void d.walls.push({ id: 'w', points: [{ x: 5, y: 8 }, { x: 10, y: 8 }], kinds: ['wall'] });
  const cases: [string, (d: MapDoc) => void, string[], [number, number]][] = [['things', things, ['a', 'b', 'l', 'p'], [6, 6]], ['with a wall', withWall, ['a', 'w'], [6, 6]], ['one wall', wall, ['w'], [6.5, 8]]];
  const where = (d: MapDoc) => [...d.objects.map((o) => [o.pos.x, o.pos.y, o.rotation, Number(o.flipX)]), ...d.lights.map((l) => [l.pos.x, l.pos.y]), ...[...d.walls, ...(d.paths ?? [])].flatMap((x) => x.points.map((p) => [p.x, p.y]))].flat().map((v) => Math.round(v * 1e6) / 1e6 + 0);
  for (const [name, add, ids, [x, y]] of cases) for (const ways of [['right'], ['left'], ['mirror'], ['right', 'mirror', 'right']] as TurnWay[][]) {
    const make = async () => {
      const doc = createMap({ width: 24, height: 20 });
      add(doc);
      const ctx = await fakeCtx(doc);
      ctx.select(ids);
      return { ctx, doc, t: new SelectTool(ctx), before: snapshot(doc) };
    };
    const one = await make(), two = await make();
    one.t.onPointerDown(ptr(x, y)); one.t.onPointerMove(ptr(x + 2.2, y + 1.1));
    for (const way of ways) one.t.onKey(TURN_KEYS[way]);
    one.t.onPointerMove(ptr(x + 5.1, y + 2.9)); one.t.onPointerUp(ptr(x + 5.1, y + 2.9));
    for (const way of ways) two.t.onKey(TURN_KEYS[way]);
    // Turned where it was, then moved by the whole way of the pointer.
    const by = { x: 5, y: 3 }, twin = placeItems(two.doc, ids, moveBy(by), () => 'new');
    if (!twin || 'notice' in twin) throw new Error('no move');
    two.ctx.applyPlaced(twin);
    expect(where(one.doc), `${name}: ${ways.join(', ')}`).toEqual(where(two.doc));
    one.ctx.history.undo();
    expect(one.ctx.history.canUndo(), name).toBe(false);
    expect(snapshot(one.doc), name).toEqual(one.before);
  }
});

test('a group that R pushes back from the edge stays there when let go, and goes on under the pointer', async () => {
  for (const goOn of [false, true]) {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    // Mirrored about its mean at 2.5, the crate at 9 would be at -4.
    ctx.doc.objects.push(crate('a', 0, 2), crate('b', 0, 4), crate('c', 1, 5), crate('d', 9, 6));
    ctx.select(['a', 'b', 'c', 'd']);
    t.onPointerDown(ptr(0, 2)); t.onPointerMove(ptr(0, 3));
    t.onKey(key('f'));
    const xs = () => ctx.doc.objects.map((o) => o.pos.x);
    expect(xs()).toEqual([9, 9, 8, 0]);
    t.onPointerMove(ptr(0.1, 3.1));
    expect(xs()).toEqual([9, 9, 8, 0]);
    if (goOn) {
      t.onPointerMove(ptr(4, 3));
      expect(xs()).toEqual([9, 9, 8, 0]);
      t.onPointerMove(ptr(3, 3));
      expect(xs()).toEqual([8, 8, 7, -1]);
    }
    t.onPointerUp(ptr(3, 3));
    expect(ctx.doc.objects[0].pos.y).toBe(3);
  }
});

test('Escape puts back what was turned while it was dragged', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.objects.push(crate('a', 3, 3), crate('b', 5, 3));
  ctx.doc.walls.push({ id: 'w', points: [{ x: 2, y: 5 }, { x: 6, y: 5 }], kinds: ['wall'] });
  const before = snapshot(ctx.doc);
  for (const ids of [['a'], ['a', 'b'], ['a', 'w']]) {
    ctx.select(ids);
    t.onPointerDown(ptr(3, 3)); t.onPointerMove(ptr(4, 4));
    t.onKey(key('r')); t.onKey(key('f'));
    t.onPointerMove(ptr(5, 4));
    expect(t.onKey(key('Escape'))).toBe(true);
    t.onPointerUp(ptr(5, 4));
    expect(snapshot(ctx.doc)).toEqual(before);
    expect(ctx.history.canUndo()).toBe(false);
  }
});

test('a turn key with nothing to turn, or no room, leaves a drag and a selection box alone', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.lights.push(lamp('l', 3, 3));
  ctx.doc.paths = [road('p', [{ x: 1, y: 8 }, { x: 5, y: 8 }])];
  ctx.select(['p']);
  t.onPointerDown(ptr(3, 8)); t.onPointerMove(ptr(3, 7));
  expect(t.onKey(key('r'))).toBe(false);
  t.onPointerMove(ptr(4, 6)); t.onPointerUp(ptr(4, 6));
  expect(ctx.doc.paths[0].points).toEqual([{ x: 2, y: 6 }, { x: 6, y: 6 }]);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);

  ctx.doc.objects.push(crate('a', 3, 5));
  ctx.select([]);
  t.onPointerDown(ptr(1, 4)); t.onPointerMove(ptr(3, 5.2));
  expect(t.onKey(key('r'))).toBe(false);
  t.onPointerMove(ptr(4, 6)); t.onPointerUp(ptr(4, 6));
  expect(ctx.calls.selected).toEqual(['a']);
  // With Shift the box adds to what is picked: that turns, and the box goes on.
  ctx.doc.objects.push(crate('b', 8, 5));
  t.onPointerDown(ptr(7, 4, { shift: true })); t.onPointerMove(ptr(8, 5.2, { shift: true }));
  expect(t.onKey(key('r'))).toBe(true);
  expect(ctx.calls.previewRect).not.toBeNull();
  t.onPointerMove(ptr(9, 6)); t.onPointerUp(ptr(9, 6));
  expect(ctx.calls.selected).toEqual(['a', 'b']);
  expect(ctx.doc.objects.map((o) => o.rotation)).toEqual([15, 0]);

  const tall = await fakeCtx(createMap({ width: 12, height: 5 })), s = new SelectTool(tall);
  tall.doc.walls.push({ id: 'w', points: [{ x: 1, y: 2 }, { x: 9, y: 2 }], kinds: ['wall'] });
  s.onPointerDown(ptr(4, 2)); s.onPointerMove(ptr(5, 2));
  expect(s.onKey(key('r'))).toBe(true);
  expect(tall.calls.notices).toEqual(['There is no room to turn this on the map']);
  s.onPointerMove(ptr(6, 3)); s.onPointerUp(ptr(6, 3));
  expect(tall.doc.walls[0].points).toEqual([{ x: 3, y: 3 }, { x: 11, y: 3 }]);
  tall.history.undo();
  expect(tall.history.canUndo()).toBe(false);
});

test('a light dragged alone goes on through a turn key', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.lights.push(lamp('l', 3, 3));
  ctx.doc.objects.push(crate('a', 3, 5));
  ctx.select(['a', 'l']);
  // Held with a crate whose layer is then hidden, so that only the light is left to turn.
  t.onPointerDown(ptr(3, 5)); t.onPointerMove(ptr(4, 5));
  ctx.doc.layers.find((l) => l.kind === 'objects')!.hidden = true;
  expect(t.onKey(key('r'))).toBe(false);
  t.onPointerMove(ptr(5, 6)); t.onPointerUp(ptr(5, 6));
  expect(ctx.doc.lights[0].pos).toEqual({ x: 5, y: 4 });
});

test('R while a press is held on a picked house, or on an object, keeps the hold: moving on drags it', async () => {
  const { ctx, t, doc, ids, before } = await picked();
  t.onPointerDown(ptr(5.5, 5.5));
  expect(t.onKey(key('r'))).toBe(true);
  expect(corner(doc)).toEqual([4, 0]);
  const turned = named(doc);
  t.onPointerMove(ptr(9.5, 7.5));
  expect(t.carry).not.toBeNull();
  t.onPointerUp(ptr(9.5, 7.5));
  expect(corner(doc)).toEqual([8, 2]);
  expect(ctx.calls.selected).toHaveLength(ids.length);
  ctx.history.undo();
  expect(named(doc)).toEqual(turned);
  ctx.history.undo();
  expect(snapshot(doc)).toEqual(before);

  // Letting go without moving is no click on what lies there after the turn.
  ctx.select(ids);
  t.onPointerDown(ptr(5.5, 5.5)); t.onKey(key('r'));
  t.onPointerMove(ptr(5.51, 5.5)); t.onPointerUp(ptr(5.51, 5.5));
  expect(ctx.calls.selected).toHaveLength(ids.length);
  expect(corner(doc)).toEqual([4, 0]);

  const alone = await fakeCtx(), s = new SelectTool(alone);
  alone.doc.objects.push(crate('a', 3, 3));
  s.onPointerDown(ptr(3, 3)); s.onKey(key('r'));
  s.onPointerMove(ptr(6, 5)); s.onPointerUp(ptr(6, 5));
  expect(alone.doc.objects[0]).toMatchObject({ pos: { x: 6, y: 5 }, rotation: 15 });
});

test('a house that cannot turn for a locked roof stays, picked as it was, with the reason', async () => {
  const ctx = await fakeCtx(house()), t = new SelectTool(ctx), ids = ctx.doc.walls.map((w) => w.id);
  ctx.select(ids);
  ctx.doc.layers.find((l) => l.kind === 'roofs')!.locked = true;
  const before = snapshot(ctx.doc);
  expect(t.onKey(key('r'))).toBe(true);
  expect([ctx.calls.notices, ctx.calls.selected]).toEqual([['Roofs is locked'], ids]);
  expect(snapshot(ctx.doc)).toEqual(before);
});

test('a dragged house stops where a tree or a lamp picked beside it would leave the map, as a paste does', async () => {
  // The house takes the squares 2 to 10 across and 2 to 6 down on a map of 24 by 20.
  const beside = (objects: [number, number][], lights: [number, number][]) => async () => picked((d) => {
    objects.forEach(([x, y], i) => d.objects.push(crate(`tree${i}`, x, y)));
    lights.forEach(([x, y], i) => d.lights.push(lamp(`lamp${i}`, x, y)));
  });
  const cases: [string, () => ReturnType<typeof picked>, [number, number], [number, number]][] = [
    ['left', beside([[1.5, 4]], [[1.75, 5]]), [-30, 0], [1, 2]],
    ['left, on a grid line', beside([[1, 4]], []), [-30, 0], [1, 2]],
    ['top', beside([[4, 0.5]], [[5, 1]]), [0, -30], [2, 2]],
    ['right', beside([[13, 4]], [[13.5, 5]]), [40, 0], [12, 2]],
    ['bottom', beside([[4, 9]], [[5, 9.5]]), [0, 40], [2, 12]],
    ['off the map already', beside([[-1, 4]], [[-0.5, 5]]), [-30, 0], [0, 2]],
  ];
  for (const [side, make, [dx, dy], to] of cases) {
    const { ctx, t, doc, ids } = await make(), extra = [...doc.objects, ...doc.lights].map((x) => x.id).filter((id) => /^(tree|lamp)/.test(id)), pick = [...new Set([...ids, ...extra])];
    ctx.select(pick);
    const paste = landing(doc, copyItems(doc, pick).clip!, { x: 12 + 2 * dx, y: 10 + 2 * dy }) as Vec2;
    drag(t, [2, 3.5], [2 + dx, 3.5 + dy]);
    expect(corner(doc), side).toEqual(to);
    if (side !== 'off the map already') expect(dx ? to[0] - 2 : to[1] - 2, side).toBeCloseTo(dx ? paste.x : paste.y);
  }
});

test('a house turned while it is dragged stops at the edge with what is picked beside it, and else follows the pointer', async () => {
  const make = async () => {
    const all = await picked((d) => { d.objects.push(crate('tree', 6, 8.5)); d.lights.push(lamp('lamp', 6, 9)); });
    all.ctx.select([...new Set([...all.ids, 'tree', 'lamp'])]);
    return all;
  };
  const [one, two] = [await make(), await make()];
  // Turned right, the tree and the lamp below the house are to the left of it.
  one.t.onPointerDown(ptr(2, 3.5)); one.t.onPointerMove(ptr(9, 5.5));
  one.t.onKey(key('r'));
  const start = one.ctx.calls.copyAt!;
  one.t.onPointerMove(ptr(10, 6.5));
  expect(one.ctx.calls.copyAt).toEqual({ x: start.x + 1, y: start.y + 1 });
  one.t.onPointerMove(ptr(-30, 6.5));
  one.t.onPointerUp(ptr(-30, 6.5));
  const [tree, light] = [one.doc.objects.find((o) => o.id === 'tree')!, one.doc.lights.find((l) => l.id === 'lamp')!];
  expect([tree.pos.x, light.pos.x]).toEqual([0.5, 0]);
  expect(corner(one.doc)[0]).toBe(2);
  // The same as turning first and then dragging it there.
  drag(two.t, [2, 3.5], [9, 5.5]);
  two.t.onKey(key('r'));
  const [x, y] = corner(two.doc);
  drag(two.t, [x + 1.5, y + 1.5], [x + 1.5 - 30, y + 2.5]);
  expect(named(one.doc)).toEqual(named(two.doc));
});

test('holding R or F on a house turns it once, and an outline or a dragged house too; furniture goes on turning', async () => {
  const held = (way: TurnWay) => ({ ...TURN_KEYS[way], repeat: true }) as KeyboardEvent;
  const steps = (h: { undo(): boolean }) => { let n = 0; while (h.undo()) n++; return n; };
  for (const way of ['right', 'left', 'mirror'] as const) {
    const hold = (t: SelectTool) => { expect(t.onKey(TURN_KEYS[way]), way).toBe(true); for (let i = 0; i < 5; i++) expect(t.onKey(held(way)), way).toBe(true); };

    const house = await picked(), once = await picked();
    hold(house.t); once.t.onKey(TURN_KEYS[way]);
    expect(named(house.doc), way).toEqual(named(once.doc));
    expect(steps(house.ctx.history), way).toBe(1);

    const waiting = await setting(), first = await setting();
    hold(waiting.t); first.t.onKey(TURN_KEYS[way]);
    expect(waiting.ctx.calls.previewCopy, way).toEqual(first.ctx.calls.previewCopy);

    const carried = await picked(), plain = await picked();
    for (const { t } of [carried, plain]) { t.onPointerDown(ptr(2, 3.5)); t.onPointerMove(ptr(7, 7.5)); }
    hold(carried.t); plain.t.onKey(TURN_KEYS[way]);
    expect([carried.ctx.calls.marks, carried.ctx.calls.copyAt], way).toEqual([plain.ctx.calls.marks, plain.ctx.calls.copyAt]);

    // A crate, alone, with another, and dragged: 15 degrees each time, but one mirror. With a wall it goes by quarters.
    for (const [ids, turns] of [[['a'], 6], [['a', 'b'], 6], [['a', 'w'], 1]] as [string[], number][]) for (const dragged of [false, true]) {
      const ctx = await fakeCtx(createMap({ width: 20, height: 20 })), t = new SelectTool(ctx);
      ctx.doc.objects.push(crate('a', 8, 8), crate('b', 10, 8));
      ctx.doc.walls.push({ id: 'w', points: [{ x: 7, y: 10 }, { x: 11, y: 10 }], kinds: ['wall'] });
      ctx.select(ids);
      if (dragged) { t.onPointerDown(ptr(8, 8)); t.onPointerMove(ptr(9, 9)); }
      hold(t);
      const by = ids.includes('w') ? 90 : 15 * turns, [{ rotation, flipX }] = ctx.doc.objects, what = `${way} ${ids} ${dragged}`;
      expect([rotation, flipX], what).toEqual(way === 'mirror' ? [0, true] : [way === 'right' ? by : 360 - by, false]);
      if (dragged) t.onPointerUp(ptr(9, 9));
      expect(steps(ctx.history), what).toBe(way === 'mirror' || dragged ? 1 : turns);
    }
  }
});

describe('Undo past a door gives back the wall as it was', () => {
  const door = (id: string, x0: number, x1: number, y: number) => placeOpening(id, 0, { x: x0, y }, { x: x1, y }, 'door');

  test('a corner dragged, a door put in, undone twice', async () => {
    const ctx = await fakeCtx();
    ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
    const first = snapshot(ctx.doc), { kinds } = ctx.doc.walls[0];
    drag(new SelectTool(ctx), [5, 1], [8, 1]);
    expect(ctx.doc.walls[0].kinds).not.toBe(kinds);
    ctx.history.apply(door('w', 3, 4, 1));
    expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
    ctx.undo(); ctx.undo();
    expect(snapshot(ctx.doc)).toEqual(first);
    ctx.redo(); ctx.redo();
    expect(ctx.doc.walls[0]).toEqual({ id: 'w', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }, { x: 8, y: 1 }], kinds: ['wall', 'door', 'wall'] });
  });

  test('a door slid with Alt on a room wall, a room drawn elsewhere, a second door, undone twice', async () => {
    const ctx = await fakeCtx(createMap({ width: 20, height: 12 }));
    ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 9, y: 2 }], kinds: ['wall', 'door', 'wall'], room: true });
    drag(new SelectTool(ctx), [3.5, 2], [3.9, 2], { alt: true });
    expect(ctx.doc.walls[0].points[1].x).toBeCloseTo(3.4);
    const slid = snapshot(ctx.doc);
    const { next, added, removed } = planRoomChange(ctx.doc, [{ x: 12, y: 6 }, { x: 13, y: 6 }], 'add');
    let n = 0;
    ctx.history.apply(setRooms(next, applyEdgeChanges(ctx.doc.walls, added, removed, () => `n${n++}`)));
    ctx.history.apply(placeOpening('w', 2, { x: 6, y: 2 }, { x: 7, y: 2 }, 'door'));
    expect(ctx.doc.walls.find((w) => w.id === 'w')!.kinds).toEqual(['wall', 'door', 'wall', 'door', 'wall']);
    ctx.undo(); ctx.undo();
    expect(snapshot(ctx.doc)).toEqual(slid);
  });
});

test('Delete before the drag is let go ends the drag first: two Undos bring each kind of thing home', async () => {
  const kinds: [string, (d: MapDoc) => void, Vec2, Vec2][] = [
    ['object', (d) => d.objects.push(crate('x', 2.5, 2.5)), { x: 2.5, y: 2.5 }, { x: 6.5, y: 4.5 }],
    ['light', (d) => d.lights.push(light('x', 2.5, 2.5)), { x: 2.5, y: 2.5 }, { x: 6.5, y: 4.5 }],
    ['path', (d) => void (d.paths = [path('x', [1, 2], [5, 2])]), { x: 3, y: 2 }, { x: 4, y: 6 }],
    ['wall', (d) => d.walls.push(wall('x', [1, 2], [5, 2])), { x: 3, y: 2 }, { x: 4, y: 6 }],
    ['wall corner', (d) => d.walls.push(wall('x', [1, 2], [5, 2])), { x: 5, y: 2 }, { x: 5, y: 7 }],
    ['door', (d) => d.walls.push({ ...wall('x', [1, 2], [3, 2], [4, 2], [8, 2]), kinds: ['wall', 'door', 'wall'] }), { x: 3.5, y: 2 }, { x: 5.5, y: 2 }],
  ];
  for (const [what, put, from, to] of kinds) {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    put(ctx.doc);
    if (what === 'path') ctx.select(['x']);
    const before = snapshot(ctx.doc);
    t.onPointerDown(ptr(from.x, from.y));
    t.onPointerMove(ptr(to.x, to.y));
    const there = snapshot(ctx.doc);
    expect(there, what).not.toEqual(before);
    expect(t.onKey(key('Delete')), what).toBe(true);
    const gone = snapshot(ctx.doc);
    t.onPointerMove(ptr(to.x + 1, to.y));
    t.onPointerUp(ptr(to.x + 1, to.y));
    expect(snapshot(ctx.doc), what).toEqual(gone);
    ctx.history.undo();
    expect(snapshot(ctx.doc), what).toEqual(there);
    ctx.history.undo();
    expect(snapshot(ctx.doc), what).toEqual(before);
    expect(ctx.history.canUndo(), what).toBe(false);
  }
});

describe('a door is a thing of its own', () => {
  const A = 'opening:w@2.5,2', B = 'opening:w@6.5,2';
  /** A wall with a door at 2.5 and a window at 6.5. */
  async function doors() {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.walls.push({ ...wall('w', [0, 2], [2, 2], [3, 2], [6, 2], [7, 2], [9, 2]), kinds: ['wall', 'door', 'wall', 'window', 'wall'] });
    const click = (x: number, y: number, mods = {}) => { t.onPointerDown(ptr(x, y, mods)); t.onPointerUp(ptr(x, y, mods)); return ctx.calls.selected; };
    return { ctx, t, click, before: snapshot(ctx.doc), xs: () => ctx.doc.walls[0].points.map((p) => p.x) };
  }

  test('a click picks only the door, also when its wall was picked; a click beside it the wall', async () => {
    const { ctx, click } = await doors();
    expect(click(2.5, 2.05)).toEqual([A]);
    expect(click(4.5, 2)).toEqual(['w']);
    expect(click(6.5, 2)).toEqual([B]);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('Delete leaves wall there; Undo brings the door back, picked, and Redo takes both away again', async () => {
    const { ctx, t, click, before, xs } = await doors();
    click(2.5, 2);
    expect(t.onKey(key('Delete'))).toBe(true);
    expect([xs(), ctx.doc.walls[0].kinds, ctx.calls.selected]).toEqual([[0, 6, 7, 9], ['wall', 'window', 'wall'], []]);
    ctx.undo();
    expect([snapshot(ctx.doc), ctx.calls.selected]).toEqual([before, [A]]);
    ctx.redo();
    expect([xs(), ctx.calls.selected]).toEqual([[0, 6, 7, 9], []]);
  });

  test('a drag slides it, picked all the way; after Undo it is picked at its old place, after Redo at the new one', async () => {
    const { ctx, t, click, before, xs } = await doors();
    click(2.5, 2);
    t.onPointerDown(ptr(2.5, 2)); t.onPointerMove(ptr(3.6, 2.4));
    expect([xs(), ctx.calls.selected]).toEqual([[0, 3, 4, 6, 7, 9], ['opening:w@3.5,2']]);
    t.onPointerMove(ptr(9, 2)); t.onPointerUp(ptr(9, 2));
    expect([xs(), ctx.calls.selected]).toEqual([[0, 5, 6, 7, 9], ['opening:w@5.5,2']]);
    ctx.undo();
    expect([snapshot(ctx.doc), ctx.calls.selected]).toEqual([before, [A]]);
    expect(ctx.history.canUndo()).toBe(false);
    ctx.redo();
    expect([xs(), ctx.calls.selected]).toEqual([[0, 5, 6, 7, 9], ['opening:w@5.5,2']]);
  });

  test('a slide in a room wall that came in pieces joins them, and Undo or Escape brings the pieces back', async () => {
    const ctx = await fakeCtx(), t = new SelectTool(ctx), id = 'opening:b@3.5,2';
    ctx.doc.walls.push({ ...wall('a', [0, 2], [3, 2]), room: true }, { ...wall('b', [3, 2], [4, 2]), kinds: ['door'], room: true }, { ...wall('c', [4, 2], [8, 2]), room: true });
    const before = snapshot(ctx.doc);
    t.onPointerDown(ptr(3.5, 2)); t.onPointerMove(ptr(5.5, 2)); t.onPointerMove(ptr(6.5, 2));
    expect(ctx.doc.walls).toEqual([{ ...wall('b', [0, 2], [6, 2], [7, 2], [8, 2]), kinds: ['wall', 'door', 'wall'], room: true }]);
    t.onKey(key('Escape')); t.onPointerUp(ptr(6.5, 2));
    expect([snapshot(ctx.doc), ctx.calls.selected, ctx.history.canUndo()]).toEqual([before, [id], false]);
    drag(t, [3.5, 2], [1.5, 2]);
    expect([ctx.doc.walls.length, ctx.calls.selected]).toEqual([1, ['opening:b@1.5,2']]);
    ctx.undo();
    expect([snapshot(ctx.doc), ctx.calls.selected]).toEqual([before, [id]]);
    // Back where it began: no step, and the walls as they were.
    t.onPointerDown(ptr(3.5, 2)); t.onPointerMove(ptr(5.5, 2)); t.onPointerMove(ptr(3.6, 2)); t.onPointerUp(ptr(3.6, 2));
    expect([snapshot(ctx.doc), ctx.calls.selected, ctx.history.canUndo()]).toEqual([before, [id], false]);
  });

  test('a Shift-click adds or takes away its wall, and leaves no door picked beside other things', async () => {
    const { ctx, t, click } = await doors();
    ctx.doc.objects.push(crate('o', 5, 6));
    expect(click(2.5, 2, { shift: true })).toEqual(['w']);
    expect(click(6.5, 2, { shift: true })).toEqual([]);
    click(5, 6);
    expect(click(2.5, 2, { shift: true })).toEqual(['o', 'w']);
    click(2.5, 2);
    expect(click(2.5, 2, { shift: true })).toEqual(['w']);
    click(2.5, 2);
    expect(click(5, 6, { shift: true })).toEqual(['o']);
    click(2.5, 2);
    drag(t, [3, 4], [7, 8], { shift: true });
    expect(ctx.calls.selected).toEqual(['o']);
  });

  test('picking A and undoing the placement of B keeps A picked; undoing its own picks nothing', async () => {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.walls.push(wall('w', [0, 2], [9, 2]));
    ctx.history.apply(placeOpening('w', 0, { x: 6, y: 2 }, { x: 7, y: 2 }, 'door'));
    ctx.history.apply(placeOpening('w', 0, { x: 2, y: 2 }, { x: 3, y: 2 }, 'door'));
    t.onPointerDown(ptr(6.5, 2)); t.onPointerUp(ptr(6.5, 2));
    expect(ctx.calls.selected).toEqual([B]);
    ctx.undo();
    expect(ctx.calls.selected).toEqual([B]);
    ctx.undo();
    expect(ctx.calls.selected).toEqual([]);
  });

  test('undoing the move of a wall never leaves its other door picked', async () => {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.walls.push({ ...wall('w', [0, 2], [2, 2], [3, 2], [4, 2], [5, 2], [7, 2]), kinds: ['wall', 'door', 'wall', 'door', 'wall'] });
    drag(t, [1, 2], [3, 2]);
    t.onPointerDown(ptr(4.5, 2)); t.onPointerUp(ptr(4.5, 2));
    expect(ctx.calls.selected).toEqual(['opening:w@4.5,2']);
    ctx.undo();
    expect(ctx.doc.walls[0].points[3]).toEqual({ x: 4, y: 2 });
    expect(ctx.calls.selected).toEqual([]);
  });

  test('a slide whose release never came does not bring back walls that were replaced since', async () => {
    const { ctx, t, click } = await doors();
    t.onPointerDown(ptr(2.5, 2)); t.onPointerMove(ptr(3.5, 2));
    ctx.history.apply(setRooms(undefined, [wall('new', [0, 8], [9, 8])]));
    click(5, 5);
    expect(ctx.doc.walls.map((w) => w.id)).toEqual(['new']);
  });

  test('the turn and size keys leave a door alone', async () => {
    const { ctx, t, click, before } = await doors();
    click(2.5, 2);
    for (const k of ['r', 'f', ']', '[', 'PageUp']) t.onKey(key(k));
    expect([snapshot(ctx.doc), ctx.calls.selected, ctx.history.canUndo()]).toEqual([before, [A], false]);
  });
});

test('a light on a table is taken at its dot, the table beside it; a locked lights layer lets the table through', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.objects.push(crate('table', 4.5, 4.5));
  ctx.doc.lights.push(light('lamp', 4.5, 4.5));
  drag(t, [4.55, 4.5], [6.55, 5.5]);
  expect([ctx.calls.selected, ctx.doc.lights[0].pos, ctx.doc.objects[0].pos]).toEqual([['lamp'], { x: 6.5, y: 5.5 }, { x: 4.5, y: 4.5 }]);
  ctx.undo();
  expect(ctx.doc.lights[0].pos).toEqual({ x: 4.5, y: 4.5 });
  t.onPointerDown(ptr(4.8, 4.5)); t.onPointerUp(ptr(4.8, 4.5));
  expect(ctx.calls.selected).toEqual(['table']);
  t.onPointerDown(ptr(4.5, 4.5)); t.onPointerUp(ptr(4.5, 4.5));
  expect(ctx.calls.selected).toEqual(['lamp']);
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.doc.lights).toEqual([]);
  ctx.undo();
  ctx.doc.layers.find((l) => l.kind === 'lights')!.locked = true;
  t.onPointerDown(ptr(4.5, 4.5)); t.onPointerUp(ptr(4.5, 4.5));
  expect(ctx.calls.selected).toEqual(['table']);
});

test('a lamp in a picked house carries the house; one that is not picked is taken alone', async () => {
  const one = await picked();
  drag(one.t, [8.5, 4], [11.5, 6]);
  expect(corner(one.doc)).toEqual([5, 4]);
  const two = await picked();
  two.ctx.select(two.ids.filter((id) => id !== 'l'));
  drag(two.t, [8.5, 4], [9.5, 4]);
  expect([corner(two.doc), two.doc.lights[0].pos, two.ctx.calls.selected]).toEqual([[2, 2], { x: 9.5, y: 4 }, ['l']]);
});

/** A press and its release, less than a pixel apart. */
const click = (t: SelectTool, x: number, y: number, mods: Partial<{ shift: boolean; alt: boolean }> = {}) => { t.onPointerDown(ptr(x, y, mods)); t.onPointerMove(ptr(x + 0.01, y, mods)); t.onPointerUp(ptr(x + 0.01, y, mods)); };
/** As it arrives from the page: after two full clicks. */
const doubleClick = (t: SelectTool, x: number, y: number, mods: Partial<{ shift: boolean; alt: boolean }> = {}) => { click(t, x, y, mods); click(t, x, y, mods); t.onDoubleClick(ptr(x, y, mods)); };

describe('a double-click picks a whole room', () => {
  const same = (a: string[], b: string[]) => expect([...a].sort()).toEqual([...b].sort());
  /** The house of `picked`, with nothing picked. */
  async function furnished(change: (doc: MapDoc) => void = () => {}) {
    const p = await picked(change);
    p.ctx.select([]);
    return p;
  }

  test('on its floor, also when it was picked already, and it then drags whole', async () => {
    const { ctx, t, doc } = await furnished(), left = pickRooms(doc, [1]);
    expect(left).toContain('c');
    for (let i = 0; i < 2; i++) {
      doubleClick(t, 5.5, 5.5);
      same(ctx.calls.selected, left);
    }
    expect(ctx.history.canUndo()).toBe(false);
    drag(t, [5.5, 5.5], [5.5, 13.5]);
    expect([doc.objects[0].pos, wholeRooms(doc, ctx.calls.selected)!.rooms]).toEqual([{ x: 3.5, y: 11.5 }, [expect.any(Number)]]);
  });

  test('a house dragged after it takes its partition along, and leaves the fence outside', async () => {
    const { ctx, t, doc } = await furnished((d) => void d.walls.push(wall('partition', [3, 5], [5, 5]), wall('fence', [2, 4], [0, 4])));
    doubleClick(t, 5.5, 5.5);
    drag(t, [5.5, 5.5], [5.5, 13.5]);
    const at = (id: string) => doc.walls.find((w) => w.id === id)!.points;
    expect([at('partition'), at('fence')]).toEqual([[{ x: 3, y: 13 }, { x: 5, y: 13 }], [{ x: 2, y: 4 }, { x: 0, y: 4 }]]);
    expect(wholeRooms(doc, ctx.calls.selected)!.rooms).toHaveLength(1);
    ctx.undo();
    expect(at('partition')).toEqual([{ x: 3, y: 5 }, { x: 5, y: 5 }]);
  });

  test('on a wall: the room on the side of the pointer, else the one behind the wall', async () => {
    const { ctx, t, doc } = await furnished();
    for (const [x, y, room] of [[6.9, 3.5, 1], [7.1, 3.5, 2], [1.9, 4, 1], [2.1, 4, 1], [11.1, 4, 2], [9, 7.15, 2], [1.95, 1.95, 1], [2.05, 2.05, 1]] as const) {
      doubleClick(t, x, y);
      same(ctx.calls.selected, pickRooms(doc, [room]));
    }
  });

  test('on a roof: every room under it', async () => {
    const { ctx, t, doc } = await furnished((d) => { d.rooms!.roofs = house().rooms!.roofs; });
    for (const [x, y] of [[5.5, 5.5], [1.85, 4], [3.5, 3.5]]) {
      doubleClick(t, x, y);
      same(ctx.calls.selected, pickRooms(doc, [1, 2]));
    }
    // A hidden roof leaves the floor in reach.
    doc.layers.find((l) => l.kind === 'roofs')!.hidden = true;
    doubleClick(t, 5.5, 5.5);
    same(ctx.calls.selected, pickRooms(doc, [1]));
  });

  test('on a thing, a door, a hand-drawn wall, a road or open ground it does no more than its clicks', async () => {
    const { ctx, t, doc } = await furnished((d) => {
      d.objects.push({ ...crate('bed', 5.5, 3.5), asset: 'starter:bed' });
      d.walls.push(wall('bench', [3, 5.5], [5, 5.5]));
      d.paths = [{ ...path('road', [8, 5], [10, 5]), width: 0.5 }];
    });
    const door = doc.walls.find((w) => w.points.some((p) => p.y === 7) && w.kinds.includes('door'))!.id;
    for (const [x, y, ids] of [[5.5, 3.5, ['bed']], [8.5, 4, ['l']], [4.5, 7, [`opening:${door}@4.5,7`]], [4, 5.5, ['bench']], [9, 5, ['road']], [15, 12, []]] as [number, number, string[]][]) {
      doubleClick(t, x, y);
      expect(ctx.calls.selected).toEqual(ids);
    }
  });

  test('with Shift it adds to what is picked, on floor, wall and roof, and lets go of a door', async () => {
    const { ctx, t, doc } = await furnished(), left = pickRooms(doc, [1]), right = pickRooms(doc, [2]);
    ctx.select(['far']);
    doubleClick(t, 5.5, 5.5, { shift: true });
    same(ctx.calls.selected, ['far', ...left]);
    doubleClick(t, 11.05, 4, { shift: true });
    same(ctx.calls.selected, [...new Set(['far', ...left, ...right])]);
    // Once more: a double-click adds, and never takes away.
    doubleClick(t, 11.05, 4, { shift: true });
    same(ctx.calls.selected, [...new Set(['far', ...left, ...right])]);
    click(t, 4.5, 7);
    expect(ctx.calls.selected).toEqual([expect.stringMatching(/^opening:/)]);
    doubleClick(t, 9, 5.5, { shift: true });
    same(ctx.calls.selected, right);
    doc.rooms!.roofs = house().rooms!.roofs;
    ctx.select(['far']);
    doubleClick(t, 5.5, 5.5, { shift: true });
    same(ctx.calls.selected, ['far', ...pickRooms(doc, [1, 2])]);
  });

  test('with Shift on a corner or where walls meet it adds too; one Shift-click there adds the wall or takes it away', async () => {
    const { ctx, t, doc } = await furnished(), both = pickRooms(doc, [1, 2]);
    for (const [x, y] of [[11, 2], [11.05, 7.05], [7, 2]]) {
      ctx.select([]);
      doubleClick(t, 5.5, 5.5);
      doubleClick(t, x, y, { shift: true });
      same(ctx.calls.selected, both);
    }
    ctx.select(['far']);
    click(t, 11, 2, { shift: true });
    expect(ctx.calls.selected).toEqual(['far', expect.stringMatching(/^w/)]);
    click(t, 11, 2, { shift: true });
    expect(ctx.calls.selected).toEqual(['far']);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('not when one of the clicks set something down, or was a drag', async () => {
    const { ctx, t, doc } = await furnished();
    // The first click lands a copied room, the second is on a floor.
    t.startSetDown(copyItems(doc, pickRooms(doc, [1])).clip!, { x: 5.5, y: 5.5 }, () => true);
    doubleClick(t, 5.5, 5.5);
    expect(ctx.calls.selected).toEqual([]);
    click(t, 5.5, 5.5);
    drag(t, [5.5, 5.5], [8.8, 3.8]);
    t.onDoubleClick(ptr(8.8, 3.8));
    expect(ctx.calls.selected).toEqual(['l']);
  });

  test('with the walls locked it takes the furniture; with nothing to take it leaves the clicks alone', async () => {
    const { ctx, t, doc } = await furnished((d) => { d.rooms!.roofs = house().rooms!.roofs; });
    for (const l of doc.layers) if (l.kind === 'walls') l.locked = true;
    doubleClick(t, 5.5, 5.5);
    same(ctx.calls.selected, ['c', 'l']);
    for (const l of doc.layers) if (l.kind === 'objects' || l.kind === 'lights') l.locked = true;
    doubleClick(t, 5.5, 5.5);
    expect(ctx.calls.selected).toEqual([expect.stringMatching(/^roof:/)]);
  });
});

describe('a river or a scatter area is no obstacle to a box', () => {
  async function river() {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.paths = [{ ...path('river', [1, 5], [9, 5]), width: 3 }];
    ctx.doc.objects.push(crate('a', 3.5, 5.5), crate('b', 5.5, 5.5), crate('c', 8.5, 8.5));
    return { ctx, t, before: snapshot(ctx.doc) };
  }

  test('a drag from a river that is not picked is a box, a click picks it, and a drag then moves it', async () => {
    const { ctx, t, before } = await river();
    drag(t, [2.5, 4.5], [6.5, 6.4]);
    expect([ctx.calls.selected, snapshot(ctx.doc), ctx.history.canUndo()]).toEqual([['a', 'b'], before, false]);
    click(t, 2.5, 4.5);
    expect([ctx.calls.selected, ctx.calls.previewRect]).toEqual([['river'], null]);
    drag(t, [2.5, 4.5], [2.5, 6.5]);
    expect(ctx.doc.paths![0].points).toEqual([{ x: 1, y: 7 }, { x: 9, y: 7 }]);
  });

  test('with Shift a click adds the river or takes it away, and a drag adds the box', async () => {
    const { ctx, t } = await river();
    ctx.select(['c']);
    click(t, 2.5, 4.5, { shift: true });
    expect(ctx.calls.selected).toEqual(['c', 'river']);
    click(t, 2.5, 4.5, { shift: true });
    expect(ctx.calls.selected).toEqual(['c']);
    drag(t, [2.5, 4.5], [6.5, 6.4], { shift: true });
    expect(ctx.calls.selected).toEqual(['c', 'a', 'b']);
  });

  test('Escape, or another tool, during the press leaves the river unpicked', async () => {
    const { ctx, t } = await river();
    ctx.select(['c']);
    t.onPointerDown(ptr(2.5, 4.5));
    t.onKey(key('Escape')); t.onPointerUp(ptr(2.5, 4.5));
    expect(ctx.calls.selected).toEqual(['c']);
    t.onPointerDown(ptr(2.5, 4.5));
    t.cancel(); t.onPointerUp(ptr(2.5, 4.5));
    expect(ctx.calls.selected).toEqual([]);
  });

  test('a scatter area that is not picked starts a box; with Shift a click adds it or takes it away', async () => {
    const ctx = await fakeCtx(), t = new SelectTool(ctx), area = forestArea(ctx.doc);
    ctx.doc.scatter = [area];
    ctx.doc.objects.push(crate('a', 9.5, 9.5));
    const { x, y } = ctx.instancesOf('area')[0].pos;
    for (const mods of [{}, { shift: true }]) {
      drag(t, [x, y], [9.9, 9.9], mods);
      expect(ctx.calls.selected).toEqual(['a']);
    }
    click(t, x, y, { shift: true });
    expect(ctx.calls.selected).toEqual(['a', 'area']);
    click(t, x, y, { shift: true });
    expect(ctx.calls.selected).toEqual(['a']);
    click(t, x, y);
    expect(ctx.calls.selected).toEqual(['area']);
    expect([ctx.doc.scatter[0], ctx.history.canUndo(), ctx.calls.shifted]).toEqual([area, false, null]);
  });

  test('a click on a road in a picked house picks the road; a drag from there moves the house', async () => {
    const { ctx, t, doc, ids } = await picked((d) => { d.paths = [{ ...path('road', [4, 5.5], [6, 5.5]), width: 0.5 }]; });
    expect(ids).toContain('road');
    ctx.select(ids.filter((id) => id !== 'road'));
    click(t, 5, 5.5);
    expect(ctx.calls.selected).toEqual(['road']);
    ctx.select(ids);
    drag(t, [5, 5.5], [5, 9.5]);
    expect([corner(doc), doc.paths![0].points[0]]).toEqual([[2, 6], { x: 4, y: 9.5 }]);
  });
});

describe('Alt-click takes what lies beneath', () => {
  /** A crate on a rug on a road, at 5, 5. */
  async function pile() {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.objects.push({ ...crate('rug', 5, 5, -1), asset: 'starter:round-rug' }, crate('crate', 5, 5, 1), crate('other', 9, 9));
    ctx.doc.paths = [path('road', [1, 5], [9, 5])];
    const alt = (x = 5, y = 5) => { click(t, x, y, { alt: true }); return ctx.calls.selected; };
    return { ctx, t, alt, before: snapshot(ctx.doc) };
  }

  test('one thing further down each time, then the top again', async () => {
    const { ctx, alt, before } = await pile();
    expect([alt(), alt(), alt(), alt()]).toEqual([['rug'], ['road'], ['crate'], ['rug']]);
    ctx.select(['other']);
    expect(alt()).toEqual(['rug']);
    ctx.select(['crate', 'other']);
    expect(alt()).toEqual(['rug']);
    expect(alt(9, 9)).toEqual(['other']);
    expect(alt(9, 2)).toEqual([]);
    expect([snapshot(ctx.doc), ctx.history.canUndo()]).toEqual([before, false]);
  });

  test('two of them quickly are not a double-click', async () => {
    const { ctx, t, doc } = await picked((d) => { d.rooms!.roofs = house().rooms!.roofs; });
    ctx.select([]);
    doubleClick(t, 3.5, 3.5, { alt: true });
    expect(ctx.calls.selected).toHaveLength(1);
    expect(doc.objects[0].id).toBe('c');
  });

  test('at a corner and on a door each wall comes once', async () => {
    const ctx = await fakeCtx(), t = new SelectTool(ctx);
    ctx.doc.walls.push(wall('a', [2, 2], [6, 2]), { ...wall('b', [2, 2], [2, 4], [2, 5], [2, 8]), kinds: ['wall', 'door', 'wall'] });
    const round = (x: number, y: number, n: number) => { ctx.select([]); return Array.from({ length: n }, () => { click(t, x, y, { alt: true }); return ctx.calls.selected[0]; }); };
    expect(round(2, 2, 3)).toEqual(['b', 'a', 'b']);
    expect(round(2, 4.5, 3)).toEqual(['b', 'opening:b@2,4.5', 'b']);
  });

  test('Alt-drag places the topmost freely as before; a hand that shakes moves nothing', async () => {
    const { ctx, t, alt } = await pile();
    alt();
    // Zoomed out, 3 pixels are a fifth of a square.
    ctx.pxPerSquare = () => 15;
    t.onPointerDown(ptr(5, 5, { alt: true }));
    t.onPointerMove({ ...ptr(5.2, 5, { alt: true }), screen: { x: 353, y: 350 } });
    t.onPointerUp({ ...ptr(5.2, 5, { alt: true }), screen: { x: 353, y: 350 } });
    expect([ctx.calls.selected, ctx.history.canUndo()]).toEqual([['road'], false]);
    drag(t, [5, 5], [6.3, 5.2], { alt: true });
    expect(ctx.calls.selected).toEqual(['crate']);
    expect(ctx.doc.objects.find((o) => o.id === 'crate')!.pos).toEqual({ x: 6.3, y: 5.2 });
    // Out and back again is still a drag.
    t.onPointerDown(ptr(6.3, 5.2, { alt: true })); t.onPointerMove(ptr(8, 8, { alt: true })); t.onPointerMove(ptr(6.3, 5.2, { alt: true })); t.onPointerUp(ptr(6.3, 5.2, { alt: true }));
    expect(ctx.calls.selected).toEqual(['crate']);
  });

  test('a key that acts on what is held, or Escape, ends it; the repeats of Alt itself do not', async () => {
    const { ctx, t } = await pile();
    const held = (k: string) => { ctx.select([]); t.onPointerDown(ptr(5, 5, { alt: true })); t.onKey(key(k, { altKey: k === 'Alt' })); t.onPointerUp(ptr(5, 5, { alt: true })); return ctx.calls.selected; };
    expect(held('Alt')).toEqual(['rug']);
    expect(held('r')).toEqual(['crate']);
    expect(held('Escape')).toEqual(['crate']);
  });

  test('with Shift it stays a Shift-click', async () => {
    const { ctx, t } = await pile();
    ctx.select(['other']);
    click(t, 5, 5, { shift: true, alt: true });
    expect(ctx.calls.selected).toEqual(['other', 'crate']);
  });
});

describe('nothing moves until the pointer has gone 4 screen pixels', () => {
  /** Snapping off, and `px` screen pixels to a square. `go` presses at a place and moves by that many screen pixels, step by step. */
  async function loose(px: number, change: (doc: MapDoc) => void = () => {}) {
    const p = await picked(change), at = (x: number, y: number) => ({ ...ptr(x, y), screen: { x: x * px, y: y * px } });
    p.ctx.calls.snap = false;
    p.ctx.pxPerSquare = () => px;
    p.ctx.select([]);
    const go = (x: number, y: number, ...steps: number[]) => {
      p.t.onPointerDown(at(x, y));
      for (const by of steps) p.t.onPointerMove(at(x + by / px, y));
      p.t.onPointerUp(at(x + (steps.at(-1) ?? 0) / px, y));
    };
    return { ...p, go };
  }

  test('zoomed out, a shaky click or double-click on a wall, corner, door, object or light changes nothing', async () => {
    for (const [what, x, y] of [['wall', 2, 4], ['corner', 2, 2], ['door', 4.5, 7], ['crate', 3.5, 3.5], ['lamp', 8.5, 4]] as [string, number, number][]) {
      const { ctx, t, doc, go, before } = await loose(20);
      go(x, y, 2, 3, 1);
      expect(ctx.calls.selected, what).toHaveLength(1);
      go(x, y, 2, 3, 1);
      t.onDoubleClick(ptr(x, y));
      expect([snapshot(doc), ctx.history.canUndo()], what).toEqual([before, false]);
      if (what === 'wall' || what === 'corner') expect([...ctx.calls.selected].sort(), what).toEqual(pickRooms(doc, [1]).sort());
    }
  });

  test('from there on it follows from where it was pressed, zoomed in too, and also back past the start', async () => {
    for (const px of [20, 200]) {
      const d = 5 / px;
      const a = await loose(px);
      a.go(3.4, 3.4, 2, 5);
      expect(a.doc.objects[0].pos.x).toBeCloseTo(3.5 + d, 9);
      const b = await loose(px, (doc) => void doc.walls.push(wall('free', [13, 10], [18, 10])));
      b.go(15.1, 10, 2, 9, 5);
      expect(b.doc.walls.find((w) => w.id === 'free')!.points[0].x).toBeCloseTo(13 + d, 9);
      // Pressed a little beside the corner, which doesn't jump to the pointer.
      const c = await loose(px, (doc) => void doc.walls.push(wall('free', [13, 10], [18, 10])));
      c.go(18 + 0.03, 10, 2, 5);
      expect(c.doc.walls.find((w) => w.id === 'free')!.points[1].x).toBeCloseTo(18 + d, 9);
      // Out and back within 4 pixels is still a drag.
      const e = await loose(px);
      e.go(3.5, 3.5, 6, 2);
      expect(e.doc.objects[0].pos.x).toBeCloseTo(3.5 + 2 / px, 9);
    }
  });
});

test('a click that takes nothing says so when it lies on something locked', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx), { doc } = ctx, [layer] = objectLayers(doc);
  const click = (x: number, y: number, mods = {}) => { t.onPointerDown(ptr(x, y, mods)); t.onPointerUp(ptr(x, y, mods)); };
  doc.objects.push(crateAt('a', 5, 5));
  layer.locked = true;
  click(8, 8);
  click(5, 5, { shift: true });
  click(5, 5, { alt: true });
  drag(t, [5, 5], [7, 7]);
  expect(ctx.calls.notices).toEqual([]);
  click(5, 5);
  expect([ctx.calls.notices, ctx.calls.blocked, ctx.calls.selected]).toEqual([[`${layer.name} is locked`], layer.id, []]);
  // What lies open beneath is picked, and nothing is said.
  doc.layers.push({ id: 'low', kind: 'objects', name: 'Low' });
  doc.objects.push(crateAt('b', 5, 5, { layer: 'low' }));
  click(5, 5);
  expect([ctx.calls.notices.length, ctx.calls.selected]).toEqual([1, ['b']]);
});

describe('names and notes', () => {
  const map = (): MapDoc => {
    const doc = createMap({ width: 20, height: 20 });
    doc.objects.push(crateAt('chair', 10, 10));
    doc.names = { items: [name('inn', 3.2, 3.3, { text: 'The Inn' }), name('mill', 3, 8)] };
    doc.notes = { items: [note('n1', 6.1, 6.2, { title: 'Hall' })] };
    return doc;
  };
  const drag = (t: SelectTool, from: [number, number], to: [number, number], more = {}) => {
    t.onPointerDown(ptr(...from, more));
    t.onPointerMove(ptr(...to, more));
  };
  const spots = (doc: MapDoc) => Object.fromEntries([...doc.objects, ...(doc.names?.items ?? []), ...(doc.notes?.items ?? [])].map((x) => [x.id, [+x.pos.x.toFixed(3), +x.pos.y.toFixed(3)]]));

  test('move freely by themselves, in one step, and Esc puts them back', async () => {
    const ctx = await fakeCtx(map()), t = new SelectTool(ctx), { doc } = ctx, before = snapshot(doc);
    drag(t, [3.2, 3.3], [4.33, 4.11]);
    expect(ctx.selected()).toEqual(['inn']);
    expect(spots(doc).inn).toEqual([4.33, 4.11]);
    t.onKey(key('Escape'));
    expect(snapshot(doc)).toEqual(before);
    t.onPointerUp(ptr(4.33, 4.11));
    expect(ctx.history.canUndo()).toBe(false);
    ctx.select(['inn', 'n1']);
    drag(t, [6.1, 6.2], [6.23, 6.31]);
    t.onPointerUp(ptr(6.23, 6.31));
    expect(spots(doc)).toMatchObject({ inn: [3.33, 3.41], n1: [6.23, 6.31], mill: [3, 8] });
    expect(ctx.history.top?.label).toBe('Move');
    ctx.undo();
    expect(snapshot(doc)).toEqual(before);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('go by half squares with a chair, whichever is held', async () => {
    const ctx = await fakeCtx(map()), t = new SelectTool(ctx);
    ctx.select(['chair', 'inn', 'n1']);
    drag(t, [6.1, 6.2], [6.8, 6.3]);
    t.onPointerUp(ptr(6.8, 6.3));
    expect(spots(ctx.doc)).toMatchObject({ chair: [10.5, 10], inn: [3.7, 3.3], n1: [6.6, 6.2] });
    ctx.undo();
    expect(spots(ctx.doc)).toMatchObject({ chair: [10, 10], inn: [3.2, 3.3], n1: [6.1, 6.2] });
  });

  test('R in the middle of a drag turns a name, one step with the drag', async () => {
    const ctx = await fakeCtx(map()), t = new SelectTool(ctx), before = snapshot(ctx.doc);
    drag(t, [3.2, 3.3], [5.2, 3.3]);
    t.onKey(key('r'));
    t.onPointerMove(ptr(6.2, 3.3));
    t.onPointerUp(ptr(6.2, 3.3));
    expect(ctx.doc.names!.items[0]).toMatchObject({ rotation: 15 });
    expect(spots(ctx.doc).inn).toEqual([6.2, 3.3]);
    ctx.undo();
    expect(snapshot(ctx.doc)).toEqual(before);
  });

  test('a double click goes to the text, and picks no room under it', async () => {
    const doc = house(), ctx = await fakeCtx(doc), t = new SelectTool(ctx);
    doc.names = { items: [name('inn', 6, 4)] };
    doc.notes = { items: [note('n1', 3, 3)] };
    for (const [id, x, y] of [['inn', 6, 4], ['n1', 3, 3]] as const) {
      for (let i = 0; i < 2; i++) { t.onPointerDown(ptr(x, y)); t.onPointerUp(ptr(x, y)); }
      t.onDoubleClick(ptr(x, y));
      expect([ctx.calls.editing, ctx.selected()]).toEqual([id, [id]]);
    }
    // Beside them it is the room, with what stands in it.
    for (let i = 0; i < 2; i++) { t.onPointerDown(ptr(9, 5.5)); t.onPointerUp(ptr(9, 5.5)); }
    t.onDoubleClick(ptr(9, 5.5));
    expect(ctx.selected()).toEqual(expect.arrayContaining(['inn', 'n1']));
  });

  test('a house that is dragged takes them along, held by its name too', async () => {
    const doc = house(), ctx = await fakeCtx(doc), t = new SelectTool(ctx);
    doc.names = { items: [name('inn', 6.2, 4.1)] };
    doc.notes = { items: [note('n1', 3, 3), note('n2', 8.4, 3, { number: 2 })] };
    const before = snapshot(doc);
    ctx.select(itemsInBox(doc, { x: 1.5, y: 1.5, w: 10, h: 6 }));
    drag(t, [6.2, 4.1], [9.3, 6.2]);
    expect(t.carry).not.toBeNull();
    t.onKey(key('r'));
    t.onPointerUp(ptr(9.3, 6.2));
    expect(ctx.calls.notices).toEqual([]);
    const whole = wholeRooms(doc, ctx.selected());
    expect(whole).not.toBeNull();
    const on = (p: Vec2) => whole!.squares.some((s) => s.x === Math.floor(p.x) && s.y === Math.floor(p.y));
    expect([...doc.names!.items, ...doc.notes!.items].map((x) => on(x.pos))).toEqual([true, true, true]);
    expect(doc.names!.items[0].rotation).toBe(0);
    ctx.undo();
    expect(snapshot(doc)).toEqual(before);
  });

  test('a size key during a drag keeps the size and the drag, and undo takes them back one by one', async () => {
    const ctx = await fakeCtx(map()), t = new SelectTool(ctx), { doc } = ctx, [inn] = doc.names!.items, before = snapshot(doc);
    ctx.select(['inn']);
    t.onPointerDown(ptr(3.2, 3.3));
    t.onPointerMove(ptr(6.2, 5.3));
    expect(t.onKey(key('['))).toBe(true);
    const { size } = doc.names!.items[0];
    expect(size).toBeLessThan(inn.size);
    t.onPointerMove(ptr(7.2, 5.3));
    t.onPointerUp(ptr(7.2, 5.3));
    expect(doc.names!.items[0]).toMatchObject({ size, pos: { x: expect.closeTo(7.2), y: expect.closeTo(5.3) } });
    ctx.undo();
    expect(doc.names!.items[0]).toMatchObject({ size, pos: inn.pos });
    ctx.undo();
    expect(snapshot(doc)).toEqual(before);
  });

  test('a click on a locked one says so', async () => {
    const ctx = await fakeCtx(map()), t = new SelectTool(ctx);
    ctx.doc.notes!.locked = true;
    t.onPointerDown(ptr(6.1, 6.2));
    t.onPointerUp(ptr(6.1, 6.2));
    expect(ctx.selected()).toEqual([]);
    expect(ctx.calls.notices).toEqual(['Notes is locked']);
  });
});

describe('dragging scatter areas', () => {
  /** A wood on 4..8, 4..8 of a map of 20 × 20, picked, with whatever else `more` puts there; `at` is where one of its trees is. */
  async function woods(more: (doc: MapDoc) => void = () => {}, ...also: string[]) {
    const doc = createMap({ width: 20, height: 20 });
    doc.scatter = [grove(doc, 'wood', 4, 4, 8, 8), grove(doc, 'other', 12, 12, 15, 15)];
    more(doc);
    const ctx = await fakeCtx(doc), t = new SelectTool(ctx), { x, y } = ctx.instancesOf('wood')[0].pos;
    ctx.select(['wood', ...also]);
    const to = (dx: number, dy: number): [number, number] => [x + dx, y + dy], lists = doc.scatter!, [area, other] = lists;
    return { ctx, t, doc, at: to(0, 0), to, area, other, before: snapshot(doc), box: (id = 'wood') => areaBoxes(doc).get(id) };
  }
  const press = (t: SelectTool, at: [number, number], mods = {}) => t.onPointerDown(ptr(...at, mods));
  const go = (t: SelectTool, at: [number, number], mods = {}) => t.onPointerMove(ptr(...at, mods));
  const up = (t: SelectTool, at: [number, number], mods = {}) => t.onPointerUp(ptr(...at, mods));
  /** Where an area is drawn while it is dragged: the box around it. */
  const shown = ({ doc, calls: { shifted } }: Awaited<ReturnType<typeof fakeCtx>>, id = 'wood') => {
    const b = areaBoxes({ ...doc, scatter: doc.scatter!.map((a) => shifted!.as?.get(a.id) ?? a) }).get(id)!;
    return { ...b, x: b.x + shifted!.by.x, y: b.y + shifted!.by.y };
  };

  test.each([[{}], [{ alt: true }]])('one follows the pointer in half squares, and only its drawing does until it is let go (%j)', async (mods) => {
    const { ctx, t, doc, at, to, area, other, before, box } = await woods();
    press(t, at, mods);
    go(t, to(2.3, 1.1), mods);
    expect(ctx.calls.shifted).toEqual({ ids: ['wood'], by: { x: 2.5, y: 1 } });
    go(t, to(3.2, -0.8), mods);
    expect(ctx.calls.shifted).toEqual({ ids: ['wood'], by: { x: 3, y: -1 } });
    expect([doc.scatter![0] === area, ctx.history.canUndo()]).toEqual([true, false]);
    up(t, to(3.2, -0.8), mods);
    expect([ctx.calls.shifted, box(), doc.scatter![0].at]).toEqual([null, { x: 7, y: 3, w: 4, h: 4 }, { x: 3, y: -1 }]);
    expect(doc.scatter![1]).toBe(other);
    expect(ctx.calls.selected).toEqual(['wood']);
    ctx.undo();
    expect([snapshot(doc), ctx.history.canUndo(), ctx.calls.selected]).toEqual([before, false, ['wood']]);
  });

  test('back where it began it records nothing, and Escape puts it back', async () => {
    const { ctx, t, doc, at, to, area } = await woods();
    press(t, at);
    go(t, to(2, 2));
    go(t, to(0.1, 0.1));
    expect(ctx.calls.shifted).toBeNull();
    up(t, to(0.1, 0.1));
    expect([doc.scatter![0] === area, ctx.history.canUndo()]).toEqual([true, false]);
    press(t, at);
    go(t, to(2, 2));
    expect(ctx.calls.shifted).not.toBeNull();
    t.onKey(key('Escape'));
    up(t, to(2, 2));
    expect([ctx.calls.shifted, doc.scatter![0] === area, ctx.history.canUndo(), ctx.calls.selected]).toEqual([null, true, false, ['wood']]);
  });

  test('areas alone stop at the edge of the map; with other things they run off it as roads do', async () => {
    const alone = await woods();
    drag(alone.t, alone.at, alone.to(-9, 15));
    expect(alone.box()).toEqual({ x: 0, y: 16, w: 4, h: 4 });

    const two = await woods(() => {}, 'other');
    drag(two.t, two.at, two.to(9, 0));
    expect([two.box(), two.box('other')]).toEqual([{ x: 9, y: 4, w: 4, h: 4 }, { x: 17, y: 12, w: 3, h: 3 }]);

    const more = await woods((doc) => doc.objects.push(crate('a', 10, 6)), 'a');
    drag(more.t, more.at, more.to(-6, 0));
    expect([more.doc.objects[0].pos, more.box()]).toEqual([{ x: 4, y: 6 }, { x: 0, y: 4, w: 2, h: 4 }]);
    more.ctx.undo();
    expect(snapshot(more.doc)).toEqual(more.before);
    // All of it over the edge: it is gone, and one step brings it back.
    drag(more.t, more.at, more.to(-9, 0));
    expect([more.doc.scatter!.map((a) => a.id), more.ctx.calls.selected]).toEqual([['other'], ['a']]);
    more.ctx.undo();
    expect(snapshot(more.doc)).toEqual(more.before);
  });

  test('it takes along what is picked with it, by the same step: half squares, whole ones with a wall', async () => {
    const things = (doc: MapDoc) => { doc.objects.push(crate('a', 10.2, 6)); doc.lights.push(lamp('l', 3, 3)); doc.paths = [path('road', [1, 10], [9, 10])]; };
    const g = await woods(things, 'a', 'l', 'road');
    drag(g.t, g.at, g.to(1.4, 0), { alt: true });
    expect([g.doc.objects[0].pos.x, g.doc.lights[0].pos.x, g.doc.paths![0].points[0].x, g.box()!.x]).toEqual([11.7, 4.5, 2.5, 5.5]);
    g.ctx.undo();
    expect([snapshot(g.doc), g.ctx.history.canUndo()]).toEqual([g.before, false]);

    const w = await woods((doc) => doc.walls.push(wall('fence', [10, 2], [10, 6])), 'fence');
    drag(w.t, w.at, w.to(1.4, 0));
    expect([w.doc.walls[0].points[0].x, w.box()!.x]).toEqual([11, 5]);
    // The wall holds the group on the map.
    drag(w.t, w.to(1, 0), w.to(15, 0), { alt: true });
    expect([w.doc.walls[0].points[0].x, w.box()!.x]).toEqual([20, 14]);
  });

  test('grabbing something else that is picked takes the areas along', async () => {
    const { ctx, t, doc, box } = await woods((d) => d.objects.push(crate('a', 10.5, 6.5)), 'a');
    press(t, [10.5, 6.5]);
    go(t, [12.5, 6.5]);
    expect(ctx.calls.shifted).toEqual({ ids: ['wood'], by: { x: 2, y: 0 } });
    up(t, [12.5, 6.5]);
    expect([doc.objects[0].pos.x, box()!.x]).toEqual([12.5, 6]);
  });

  test.each([['r'], ['f']])('turned while it is dragged it is one step, and goes on from there (%s)', async (k) => {
    const { ctx, t, doc, at, to, before, box } = await woods((d) => { d.objects.push(crate('a', 10, 6)); }, 'a');
    press(t, at);
    go(t, to(2, 1));
    t.onKey(key(k));
    // The map keeps it as it was; only the drawing is of the turned one.
    expect([shown(ctx), box(), ctx.history.canUndo()]).toEqual([{ x: 6, y: 5, w: 4, h: 4 }, { x: 4, y: 4, w: 4, h: 4 }, false]);
    expect(doc.objects[0].pos).toEqual(k === 'r' ? { x: 8, y: 11 } : { x: 4, y: 7 });
    go(t, to(3, 1));
    expect(shown(ctx)).toEqual({ x: 7, y: 5, w: 4, h: 4 });
    up(t, to(3, 1));
    expect([box(), ctx.calls.shifted]).toEqual([{ x: 7, y: 5, w: 4, h: 4 }, null]);
    ctx.undo();
    expect([snapshot(doc), ctx.history.canUndo()]).toEqual([before, false]);
    ctx.redo();
    expect(box()).toEqual({ x: 7, y: 5, w: 4, h: 4 });
  });

  test('turned while it is dragged and then dropped with Escape, it is as it was', async () => {
    const { ctx, t, doc, at, to, area, before } = await woods();
    press(t, at);
    go(t, to(2, 1));
    t.onKey(key('r'));
    go(t, to(3, 1));
    t.onKey(key('Escape'));
    expect([snapshot(doc), doc.scatter![0] === area, ctx.calls.shifted, ctx.history.canUndo()]).toEqual([before, true, null, false]);
  });

  test('turned back and put back it records nothing', async () => {
    const { ctx, t, doc, at, to, before } = await woods();
    press(t, at);
    go(t, to(2, 1));
    t.onKey(key('f'));
    t.onKey(key('f'));
    go(t, to(0, 0));
    up(t, to(0, 0));
    expect([snapshot(doc), ctx.history.canUndo()]).toEqual([before, false]);
  });

  test('a held key turns it once', async () => {
    const { ctx, t, at, to, box } = await woods((d) => { d.scatter![0] = grove(d, 'wood', 4, 4, 10, 6); });
    t.onKey(key('r'));
    t.onKey(key('r', { repeat: true }));
    expect([box(), ctx.history.canUndo()]).toEqual([{ x: 6, y: 2, w: 2, h: 6 }, true]);
    ctx.undo();
    press(t, at);
    go(t, to(1, 1));
    t.onKey(key('r'));
    t.onKey(key('r', { repeat: true }));
    up(t, to(1, 1));
    expect(box()).toEqual({ x: 7, y: 3, w: 2, h: 6 });
  });

  test('a house takes the rubble in it and the garden picked with it along, by its outline', async () => {
    const { ctx, t, doc, ids } = await picked((d) => { d.scatter = [grove(d, 'rubble', 3, 3, 6, 6), grove(d, 'garden', 13, 8, 16, 12)]; });
    expect(ids).toContain('rubble');
    ctx.select([...ids, 'garden']);
    const before = snapshot(doc), { x, y } = ctx.instancesOf('garden')[0].pos;
    press(t, [x, y]);
    go(t, [x + 4, y + 3]);
    expect([ctx.calls.shifted, ctx.calls.marksMove, snapshot(doc)]).toEqual([null, true, before]);
    up(t, [x + 4, y + 3]);
    const boxes = areaBoxes(doc);
    expect([boxes.get('rubble'), boxes.get('garden')]).toEqual([{ x: 7, y: 6, w: 3, h: 3 }, { x: 17, y: 11, w: 3, h: 4 }]);
    expect(ctx.calls.selected).toEqual(expect.arrayContaining(['rubble', 'garden']));
  });

  // The release of a drag can be lost, or a second finger be on the panel.
  describe('what happens to the areas meanwhile stays', () => {
    const ids = (doc: MapDoc) => (doc.scatter ?? []).map((a) => a.id);
    /** Drags the wood and the other area with a crate, turned on the way or not, does `meanwhile` to the map, and lets go. */
    async function during(turned: boolean, meanwhile: (ctx: Awaited<ReturnType<typeof fakeCtx>>) => void) {
      const w = await woods((d) => d.objects.push(crate('a', 10, 6)), 'a', 'other');
      press(w.t, w.at);
      go(w.t, w.to(2, 1));
      if (turned) w.t.onKey(key('r'));
      meanwhile(w.ctx);
      const changed = snapshot({ ...w.doc, objects: [] });
      go(w.t, w.to(3, 1));
      up(w.t, w.to(3, 1));
      expect(w.ctx.calls.shifted).toBeNull();
      return { ...w, changed };
    }
    /** Undo twice, each time as it was before that step, then Redo twice. */
    function thereAndBack({ ctx, doc, before, changed }: Awaited<ReturnType<typeof during>>) {
      const after = snapshot(doc);
      ctx.undo();
      expect(snapshot({ ...doc, objects: [] })).toEqual(changed);
      ctx.undo();
      expect([snapshot(doc), ctx.history.canUndo()]).toEqual([before, false]);
      ctx.redo();
      ctx.redo();
      expect(snapshot(doc)).toEqual(after);
    }

    test.each([[false], [true]])('one deleted doesn\'t come back, and the rest moves on (turned: %s)', async (turned) => {
      const w = await during(turned, (ctx) => ctx.history.apply(deleteArea('wood')));
      expect(ids(w.doc)).toEqual(['other']);
      expect(w.box('other')).not.toEqual({ x: 12, y: 12, w: 3, h: 3 });
      thereAndBack(w);
      expect(ids(w.doc)).toEqual(['other']);
    });

    test.each([[false], [true]])('one reshuffled keeps its new trees where it lands (turned: %s)', async (turned) => {
      const w = await during(turned, (ctx) => ctx.history.apply(updateArea('wood', { seed: 99 })));
      expect(w.doc.scatter!.map((a) => a.seed)).toEqual([99, 7]);
      expect(w.box()).not.toEqual({ x: 4, y: 4, w: 4, h: 4 });
      thereAndBack(w);
    });

    test.each([[false], [true]])('one broken apart is trees only, where they were (turned: %s)', async (turned) => {
      const w = await during(turned, (ctx) => {
        const [a] = ctx.doc.scatter!;
        ctx.history.apply(breakApart(ctx.doc, a, propsApart(ctx.doc, a, ctx.lib)));
      });
      expect(ids(w.doc)).toEqual(['other']);
      expect(w.doc.objects.length).toBeGreaterThan(5);
      for (const o of w.doc.objects.filter((o) => o.id !== 'a')) expect(o.pos.x < 8.5 && o.pos.y < 8.5).toBe(true);
      thereAndBack(w);
    });

    test('one added or changed that isn\'t dragged stays as it is, also after Escape', async () => {
      const { ctx, t, doc, at, to, area } = await woods();
      press(t, at);
      go(t, to(2, 1));
      t.onKey(key('r'));
      ctx.history.apply(addArea(grove(doc, 'new', 1, 14, 3, 16)));
      ctx.history.apply(updateArea('other', { seed: 5 }));
      t.onKey(key('Escape'));
      expect([ids(doc), doc.scatter![0] === area, doc.scatter![1].seed]).toEqual([['wood', 'other', 'new'], true, 5]);
    });
  });

  test('turned half over the edge and dragged back in, it is whole again', async () => {
    const { ctx, t, doc, at, to, before, box } = await woods((d) => d.objects.push(crate('a', 10, 6)), 'a');
    press(t, at);
    go(t, to(-6, -4));
    t.onKey(key('r'));
    // What was beside the map to the left is above it now, and is drawn there.
    expect(shown(ctx)).toEqual({ x: 0, y: -1, w: 4, h: 4 });
    go(t, to(0, 0));
    expect(shown(ctx)).toMatchObject({ w: 4, h: 4 });
    up(t, to(0, 0));
    expect(box()).toMatchObject({ w: 4, h: 4 });
    ctx.undo();
    expect([snapshot(doc), ctx.history.canUndo()]).toEqual([before, false]);

    // Let go out there, it is cut off.
    press(t, at);
    go(t, to(-6, -4));
    t.onKey(key('r'));
    up(t, to(-6, -4));
    expect(box()).toEqual({ x: 0, y: 0, w: 4, h: 3 });
  });

  test('one that is wholly over the edge when the rest is turned comes back with it', async () => {
    const { ctx, t, doc, at, to, before, box } = await woods((d) => d.objects.push(crate('a', 12, 6), crate('b', 14.5, 6.5)), 'a', 'b');
    press(t, at);
    go(t, to(-9, 0));
    t.onKey(key('r'));
    go(t, to(0, 0));
    up(t, to(0, 0));
    const { x, y, w, h } = box()!;
    expect([w, h, (x * 2) % 1, (y * 2) % 1]).toEqual([4, 4, 0, 0]);
    ctx.undo();
    expect([snapshot(doc), ctx.history.canUndo()]).toEqual([before, false]);
  });
});

describe('a house with floors', () => {
  /** A Select tool on a floor of the building, with all its rooms picked. */
  const housed = async (floors: Floor[], level = 0) => {
    const doc = floors.find((f) => f.level === level)!.doc!, ctx = await fakeCtx(doc, floors);
    ctx.select(all(doc));
    return { ctx, doc, t: new SelectTool(ctx), before: now(floors) };
  };
  const now = (floors: Floor[]) => floors.map((f) => named(f.doc!));
  const drag = (t: SelectTool, from: [number, number], to: [number, number], over: () => void = () => {}) => {
    t.onPointerDown(ptr(...from)); t.onPointerMove(ptr(...to));
    over();
    t.onPointerUp(ptr(...to));
  };
  /** The same building after its house was turned on this floor, `ways` in turn, and put as `d` says. */
  const twin = (floors: Floor[], level: number, ways: TurnWay[], d?: Placement) => {
    const doc = floors.find((f) => f.level === level)!.doc!, id = () => crypto.randomUUID();
    const run = (make: (h: NonNullable<ReturnType<typeof pick>>) => ReturnType<typeof alongWith>) => {
      const p = make(pick(floors, level)!);
      if ('notice' in p) throw new Error(p.notice);
      for (const s of p.others!) s.command.do(floors.find((f) => f.id === s.id)!.doc!);
      p.command.do(doc);
    };
    for (const way of ways) run((h) => { const t = turnItems(doc, h.open.ids, way, id, cornersOf(h), h.open)!; return 'notice' in t ? t : alongWith(t, h, t.by!, id); });
    if (d) run((h) => { const p = placeItems(doc, h.open.ids, d, id, h.open)!; return 'notice' in p ? p : alongWith(p, h, d, id); });
    return now(floors);
  };

  test.each([0, 1, -1])('dragged on floor %i, all of them go by the same squares, as one step', async (level) => {
    const floors = inn(), { ctx, doc, t } = await housed(floors, level);
    drag(t, level === 1 ? [9, 11.5] : [16, level ? 8 : 13], level === 1 ? [11.2, 12.4] : [18.2, level ? 8.9 : 13.9]);
    expect(now(floors)).toEqual(twin(inn(), level, [], moveBy({ x: 2, y: 1 })));
    expect(ctx.calls.others.map((o) => o.length)).toEqual([2]);
    expect(wholeRooms(doc, ctx.calls.selected)).not.toBeNull();
    ctx.history.undo();
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('R, Shift+R and F turn all of them about the same point', async () => {
    for (const way of ['right', 'left', 'mirror'] as const) {
      const floors = inn(), { ctx, t } = await housed(floors);
      expect(t.onKey(TURN_KEYS[way])).toBe(true);
      expect(now(floors), way).toEqual(twin(inn(), 0, [way]));
      expect(ctx.calls.others, way).toHaveLength(1);
    }
  });

  test('turned while it is dragged, it lands with all of them, each where the outline was', async () => {
    const floors = inn(), { ctx, t } = await housed(floors);
    let p = moveBy({ x: 0, y: 0 });
    drag(t, [16, 13], [14, 13], () => {
      t.onKey(TURN_KEYS.right); t.onKey(TURN_KEYS.mirror);
      p = andThen(t.carry!.turn, moveBy(t.carry!.d));
    });
    expect(p).toMatchObject({ mirror: true, quarters: 3 });
    expect(ctx.calls.others).toHaveLength(1);
    expect(now(floors)).toEqual(twin(inn(), 0, [], p));
  });

  test('with the tick off, or only one room picked, the open floor goes alone', async () => {
    for (const off of [true, false]) {
      const floors = inn(), { ctx, doc, t, before } = await housed(floors), i = floors.findIndex((f) => f.doc === doc);
      if (off) ctx.calls.allFloors = false;
      else ctx.select(pickRooms(doc, [doc.rooms!.ids[9 * doc.width + 18]]));
      drag(t, [21, 11], [22, 11]);
      const after = now(floors);
      expect(ctx.calls.others).toEqual([]);
      expect(after[i]).not.toEqual(before[i]);
      expect(after.filter((_, k) => k !== i)).toEqual(before.filter((_, k) => k !== i));
    }
  });

  test('the outline stops where another floor would leave its map, and where the boards of the open one would', async () => {
    const above = plot(12).room(3, 3, 6, 6).doc, floors = building({ 0: floorWith([3, 3, 6, 6]), 1: above }), { ctx, t } = await housed(floors);
    drag(t, [3, 5.5], [20, 5.5], () => expect(ctx.calls.copyAt).toEqual({ x: 5, y: 0 }));
    expect(corner(above)).toEqual([8, 3]);

    const deck = plot(24).room(3, 3, 6, 6).paint(7, 3, 11, 7, 'wood-planks').doc, up = await housed(building({ 0: floorWith([3, 3, 10, 6]), 1: deck }), 1);
    drag(up.t, [3, 5.5], [40, 5.5], () => expect(up.ctx.calls.copyAt).toEqual({ x: 13, y: 0 }));
    expect([...floorSquares(deck)].filter((n) => n)).toHaveLength(32);
    expect(corner(deck)).toEqual([16, 3]);
  });

  test('a turn while it is dragged keeps the others on their maps, or says which has no room', async () => {
    const above = plot(9).room(3, 3, 6, 10).doc, { ctx, t } = await housed(building({ 0: floorWith([3, 3, 6, 10]), 1: above }));
    drag(t, [3, 5.5], [4, 5.5], () => {
      t.onKey(TURN_KEYS.right);
      expect(ctx.calls.notices).toEqual([]);
      t.onPointerMove(ptr(20, 5.5));
    });
    // Eight wide on a map of nine.
    expect(corner(above)[0]).toBe(1);

    const narrow = await housed(building({ 0: floorWith([3, 3, 6, 10]), 1: plot(7).room(3, 3, 6, 10).doc }));
    narrow.t.onPointerDown(ptr(3, 5.5)); narrow.t.onPointerMove(ptr(3, 6.6));
    const shown = narrow.ctx.calls.previewCopy;
    narrow.t.onKey(TURN_KEYS.right);
    expect(narrow.ctx.calls.notices).toEqual(['There is no room for this on Upper floor']);
    expect(narrow.ctx.calls.previewCopy).toBe(shown);
  });

  test('a locked layer on another floor leaves all as it was and is named, however the house is moved', async () => {
    for (const how of ['drag', 'turn'] as const) {
      const floors = inn();
      floors.find((f) => f.level === 1)!.doc!.layers.find((l) => l.kind === 'walls')!.locked = true;
      const { ctx, t, before } = await housed(floors);
      if (how === 'drag') drag(t, [16, 13], [18, 13]);
      else t.onKey(TURN_KEYS.right);
      expect(ctx.calls.notices).toEqual(['Walls is locked on Upper floor']);
      expect([now(floors), ctx.history.canUndo(), t.carry]).toEqual([before, false, null]);
    }
  });

  test('a note in it that is still being typed ends first, as a step of its own, and goes along', async () => {
    for (const how of ['drag', 'turn'] as const) {
      const floors = inn(), { ctx, doc, t } = await housed(floors);
      doc.notes = { items: [note('n', 12.5, 12.5)] };
      ctx.select([...ctx.calls.selected, 'n']);
      ctx.writing.edit('n');
      ctx.writing.show({ text: 'Rats' });
      if (how === 'drag') drag(t, [16, 13], [18, 13]);
      else t.onKey(TURN_KEYS.mirror);
      const [n] = doc.notes!.items;
      expect([n.text, n.pos.x === 12.5]).toEqual(['Rats', false]);
      ctx.history.undo();
      expect(doc.notes!.items[0]).toMatchObject({ text: 'Rats', pos: { x: 12.5, y: 12.5 } });
      ctx.history.undo();
      expect(doc.notes!.items[0].text).toBe(note('n', 0, 0).text);
    }
  });
});

test('what is said of other floors follows what is said of the open one, each with one full stop', () => {
  const doc = createMap({}), p = { command: { label: 'x', do() {}, undo() {} }, ids: [], ground: [] };
  const roofs = doc.layers.find((l) => l.kind === 'roofs')!.name;
  expect(placedNotice(doc, p)).toBeNull();
  expect(placedNotice(doc, { ...p, stayed: ['Lights'] })).toBe('What is on Lights stayed where it was');
  expect(placedNotice(doc, { ...p, says: ['On Cellar it took the place of other rooms.'] })).toBe('On Cellar it took the place of other rooms.');
  expect(placedNotice(doc, { ...p, roofsHidden: true, stayed: ['Lights'], says: ['One.', 'Two.'] })).toBe(`${roofs} is hidden. What is on Lights stayed where it was. One. Two.`);
  expect(placedNotice(doc, p, ['1 picture is left out'])).toBe('1 picture is left out');
  expect(placedNotice(doc, { ...p, says: ['Added Cellar.'] }, ['1 picture is left out'])).toBe('1 picture is left out. Added Cellar.');
});
