import { expect, test } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { PathTool } from '../../../src/editor/tools/pathTool';
import { createMap } from '../../../src/model/mapDoc';
import { defaultPathSettings, PATH_STYLES } from '../../../src/model/pathStyles';
import { pruneSelection } from '../../../src/model/selection';
import type { MapPath, Vec2 } from '../../../src/model/types';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { fakeCtx, key, ptr } from './fakeCtx';

type Ctx = Awaited<ReturnType<typeof fakeCtx>>;
type Mods = Parameters<typeof ptr>[2];

const click = (t: PathTool, x: number, y: number, mods: Mods = {}) => {
  t.onPointerDown(ptr(x, y, mods));
  t.onPointerUp(ptr(x, y, mods));
};
/** Press at `a`, move through the midpoint to `b`, release. */
const drag = (t: PathTool, a: [number, number], b: [number, number], mods: Mods = {}) => {
  t.onPointerDown(ptr(a[0], a[1], mods));
  t.onPointerMove(ptr((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, mods));
  t.onPointerMove(ptr(b[0], b[1], mods));
  t.onPointerUp(ptr(b[0], b[1], mods));
};
/** Undoes every step; returns how many there were. */
const undoAll = (ctx: Ctx) => {
  let n = 0;
  while (ctx.history.undo()) n++;
  return n;
};
const settingsOf = ({ id: _id, points: _p, layer: _l, ...s }: MapPath) => s;
const pts = (...xy: [number, number][]): Vec2[] => xy.map(([x, y]) => ({ x, y }));

/** A 20x20 map with one selected straight path through (1,5), (5,5), (9,5), and the tool. */
async function withPath() {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const path: MapPath = { id: 'p', points: pts([1, 5], [5, 5], [9, 5]), ...defaultPathSettings() };
  ctx.doc.paths = [path];
  ctx.select(['p']);
  const t = new PathTool(ctx);
  t.sync();
  return { ctx, t, path };
}

test('clicks then Enter draw a path as one step', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  t.onPointerMove(ptr(3, 3));
  // The unfinished path previews with the pointer as a trailing point.
  expect(ctx.calls.previewPath!.points).toEqual(pts([1, 1], [3, 3]));
  expect(settingsOf(ctx.calls.previewPath!)).toEqual(defaultPathSettings());
  click(t, 4, 2);
  click(t, 7, 5);
  expect(ctx.doc.paths).toBeUndefined();
  expect(t.onKey(key('Enter'))).toBe(true);

  expect(ctx.doc.paths).toHaveLength(1);
  const p = ctx.doc.paths![0];
  expect(p.points).toEqual(pts([1, 1], [4, 2], [7, 5]));
  expect(settingsOf(p)).toEqual(defaultPathSettings());
  expect(ctx.selected()).toEqual([p.id]);
  expect(ctx.calls.pathHandles).toEqual(p.points);
  expect(ctx.calls.previewPath).toBe(null);
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths ?? []).toEqual([]);
});

test('double-click finishes without a duplicate end point', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  click(t, 4, 2);
  // A double-click's second click lands (almost) where the first did.
  click(t, 4.01, 2);
  t.onDoubleClick();
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 1], [4, 2]));
  expect(ctx.calls.previewPath).toBe(null);
  expect(undoAll(ctx)).toBe(1);
});

test('fewer than 2 points cancels', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths).toBeUndefined();
  expect(ctx.calls.previewPath).toBe(null);
  // A double-click on one spot is one point too.
  click(t, 3, 3);
  click(t, 3, 3);
  t.onDoubleClick();
  expect(ctx.doc.paths).toBeUndefined();
  expect(ctx.history.canUndo()).toBe(false);
});

test('Esc cancels', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  click(t, 4, 2);
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.calls.previewPath).toBe(null);
  expect(ctx.doc.paths).toBeUndefined();
  // The next clicks start afresh.
  click(t, 6, 6);
  click(t, 8, 6);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths![0].points).toEqual(pts([6, 6], [8, 6]));
  expect(undoAll(ctx)).toBe(1);
});

test('Backspace removes the last point', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  click(t, 4, 2);
  click(t, 7, 5);
  expect(t.onKey(key('Backspace'))).toBe(true);
  expect(ctx.calls.previewPath!.points.slice(0, 2)).toEqual(pts([1, 1], [4, 2]));
  t.onKey(key('Enter'));
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 1], [4, 2]));
});

test('a press that moves is not a click', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  t.onPointerDown(ptr(4, 2));
  t.onPointerMove(ptr(4.2, 2));
  t.onPointerUp(ptr(4.2, 2));
  click(t, 7, 5);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 1], [7, 5]));
});

test('a new path copies the settings', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  expect(t.settings).toEqual(defaultPathSettings());
  t.settings = { ...PATH_STYLES.river, width: 3.5, style: 'custom' };
  click(t, 1, 1);
  click(t, 4, 2);
  t.onKey(key('Enter'));
  const p = ctx.doc.paths![0];
  expect(settingsOf(p)).toEqual(t.settings);
  t.settings.width = 5;
  t.settings.texture = 'starter:dirt';
  expect(p.width).toBe(3.5);
  expect(p.texture).toBe('starter:water');
});

test('dragging a handle moves the point as one step', async () => {
  const { ctx, t, path } = await withPath();
  expect(ctx.calls.pathHandles).toEqual(path.points);
  t.onPointerDown(ptr(5.0625, 5));
  t.onPointerMove(ptr(5.0625, 6));
  // Live, without touching the stored path object or history.
  expect(ctx.doc.paths![0]).not.toBe(path);
  expect(ctx.doc.paths![0].points[1]).toEqual({ x: 5, y: 6 });
  expect(path.points).toEqual(pts([1, 5], [5, 5], [9, 5]));
  expect(ctx.calls.pathHandles).toEqual(ctx.doc.paths![0].points);
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerMove(ptr(6.0625, 8));
  t.onPointerUp(ptr(6.0625, 8));
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [6, 8], [9, 5]));
  expect(ctx.calls.pathHandles).toEqual(ctx.doc.paths![0].points);
  expect(ctx.selected()).toEqual(['p']);
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 5], [9, 5]));
});

test('a drag that returns to its start records nothing', async () => {
  const { ctx, t, path } = await withPath();
  t.onPointerDown(ptr(5, 5));
  t.onPointerMove(ptr(5, 7));
  t.onPointerMove(ptr(5, 5));
  t.onPointerUp(ptr(5, 5));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.doc.paths![0].points).toEqual(path.points);
});

test('pressing between points inserts and moves a new point as one step', async () => {
  const { ctx, t } = await withPath();
  // Between the 2nd and 3rd points, within the path's half width (1) of its line.
  drag(t, [7, 5.6], [7, 8.6]);
  const p = ctx.doc.paths![0].points;
  expect(p).toHaveLength(4);
  expect(p[0]).toEqual({ x: 1, y: 5 });
  expect(p[1]).toEqual({ x: 5, y: 5 });
  // Inserted at the nearest spot on the line, (7, 5), then moved by (0, 3).
  expect(p[2].x).toBeCloseTo(7, 5);
  expect(p[2].y).toBeCloseTo(8, 5);
  expect(p[3]).toEqual({ x: 9, y: 5 });
  expect(ctx.calls.pathHandles).toEqual(p);
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 5], [9, 5]));
});

test('Alt-click removes a point but never below 2', async () => {
  const { ctx, t } = await withPath();
  click(t, 5, 5, { alt: true });
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [9, 5]));
  expect(ctx.calls.pathHandles).toEqual(pts([1, 5], [9, 5]));
  click(t, 9, 5, { alt: true });
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [9, 5]));
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 5], [9, 5]));
});

test('Delete removes the selected path', async () => {
  for (const k of ['Delete', 'Backspace']) {
    const { ctx, t } = await withPath();
    expect(keyOnMap(ctx, t, key(k))).toBe(true);
    t.sync();
    expect(ctx.doc.paths ?? []).toEqual([]);
    expect(ctx.selected()).toEqual([]);
    expect(ctx.calls.pathHandles).toBe(null);
    expect(undoAll(ctx)).toBe(1);
    expect(ctx.doc.paths!.map((p) => p.id)).toEqual(['p']);
  }
});

test('Esc during a drag restores the points and records nothing', async () => {
  const { ctx, t, path } = await withPath();
  t.onPointerDown(ptr(5, 5));
  t.onPointerMove(ptr(5, 7));
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.doc.paths![0]).toBe(path);
  expect(ctx.calls.pathHandles).toEqual(path.points);
  expect(ctx.selected()).toEqual(['p']);
  t.onPointerMove(ptr(5, 8));
  t.onPointerUp(ptr(5, 8));
  expect(ctx.doc.paths![0]).toBe(path);
  expect(ctx.history.canUndo()).toBe(false);
  // With no drag, Esc deselects.
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.selected()).toEqual([]);
  expect(ctx.calls.pathHandles).toBe(null);
});

test('a press after a lost release commits the drag first', async () => {
  const { ctx, t } = await withPath();
  t.onPointerDown(ptr(5, 5));
  t.onPointerMove(ptr(5, 7));
  // The release never arrives; the next press grabs the last point and lets go.
  click(t, 9, 5);
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 7], [9, 5]));
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 5], [9, 5]));
});

test('pressing another path selects it; the click on empty ground that deselects it starts the next one', async () => {
  const { ctx, t } = await withPath();
  ctx.doc.paths!.push({ id: 'q', points: pts([1, 12], [9, 12]), ...defaultPathSettings() });
  click(t, 4, 12.5);
  expect(ctx.selected()).toEqual(['q']);
  expect(ctx.calls.pathHandles).toEqual(pts([1, 12], [9, 12]));
  click(t, 15, 15);
  expect(ctx.selected()).toEqual([]);
  expect(ctx.calls.pathHandles).toBe(null);
  expect(ctx.doc.paths).toHaveLength(2);
  click(t, 17, 17);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths).toHaveLength(3);
  expect(ctx.doc.paths![2].points).toEqual(pts([15, 15], [17, 17]));
  expect(ctx.history.canUndo()).toBe(true);
});

test('undoing a new path clears its selection and handles', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  click(t, 4, 2);
  t.onKey(key('Enter'));
  expect(ctx.calls.pathHandles).not.toBe(null);
  // What App.undo does: undo, drop dead ids from the selection, let the tool catch up.
  t.commitPending();
  ctx.history.undo();
  ctx.select(pruneSelection(ctx.doc, ctx.selected()));
  t.sync();
  expect(ctx.selected()).toEqual([]);
  expect(ctx.calls.pathHandles).toBe(null);
});

test('undoing a point drag moves the handles back', async () => {
  const { ctx, t } = await withPath();
  drag(t, [5, 5], [5, 7]);
  ctx.history.undo();
  t.sync();
  expect(ctx.calls.pathHandles).toEqual(pts([1, 5], [5, 5], [9, 5]));
});

test('a tool switch finishes an unfinished path with 2 points', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, 1, 1);
  click(t, 4, 2);
  // App.setTool calls cancel().
  t.cancel();
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 1], [4, 2]));
  expect(ctx.selected()).toEqual([ctx.doc.paths![0].id]);
  expect(ctx.calls.previewPath).toBe(null);
  // The handles belong to the Paths tool only.
  expect(ctx.calls.pathHandles).toBe(null);
  expect(undoAll(ctx)).toBe(1);
  // One point is dropped, and commitPending says so.
  click(t, 1, 1);
  expect(t.commitPending()).toBe(true);
  expect(ctx.doc.paths ?? []).toEqual([]);
  expect(ctx.calls.previewPath).toBe(null);
  // A pending drag is committed.
  const w = await withPath();
  w.t.onPointerDown(ptr(5, 5));
  w.t.onPointerMove(ptr(5, 7));
  expect(w.t.commitPending()).toBe(false);
  expect(w.ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 7], [9, 5]));
  expect(undoAll(w.ctx)).toBe(1);
});

test('dragging a point far outside the map is clamped so the map still saves and reopens', async () => {
  const { ctx, t } = await withPath();
  drag(t, [5, 5], [-5000, 9000]);
  const moved = ctx.doc.paths![0].points[1];
  expect(moved).toEqual({ x: -1000, y: 1020 });
  expect(() => loadProject(saveProject(ctx.doc, new Map()))).not.toThrow();
});

test('draft clicks and insert drags are clamped too', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  const t = new PathTool(ctx);
  click(t, -4000, 5);
  click(t, 4000, 5000);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths![0].points).toEqual(pts([-1000, 5], [1020, 1020]));
  ctx.select([ctx.doc.paths![0].id]);
  t.sync();
  drag(t, [10, 10], [9000, 10]);
  expect(Math.max(...ctx.doc.paths![0].points.map((p) => p.x))).toBeLessThanOrEqual(1020);
  expect(() => loadProject(saveProject(ctx.doc, new Map()))).not.toThrow();
});

test('redo while drawing keeps the redo history and does not record the draft', async () => {
  const { ctx, t } = await withPath();
  keyOnMap(ctx, t, key('Delete'));
  ctx.history.undo();
  ctx.select([]);
  t.sync();
  click(t, 3, 3);
  click(t, 6, 6);
  // The App's redo asks the tool to commit only drags, so the draft stays unfinished.
  t.commitPending(true);
  expect(ctx.doc.paths!.map((p) => p.id)).toEqual(['p']);
  expect(ctx.history.redo()).toBe(true);
  expect(ctx.doc.paths ?? []).toEqual([]);
  t.onKey(key('Enter'));
  expect(ctx.doc.paths).toHaveLength(1);
});

test('Alt-dragging a handle moves it instead of removing it; Alt-click still removes', async () => {
  const { ctx, t } = await withPath();
  drag(t, [5, 5], [5, 8], { alt: true });
  expect(ctx.doc.paths![0].points).toEqual(pts([1, 5], [5, 8], [9, 5]));
  expect(undoAll(ctx)).toBe(1);
});

test('Delete removes every selected path as one step', async () => {
  const { ctx, t } = await withPath();
  ctx.doc.paths!.push({ ...ctx.doc.paths![0], id: 'q', points: pts([1, 12], [9, 12]) });
  ctx.select(['p', 'q']);
  expect(keyOnMap(ctx, t, key('Delete'))).toBe(true);
  expect(ctx.doc.paths ?? []).toEqual([]);
  expect(undoAll(ctx)).toBe(1);
  expect(ctx.doc.paths!.map((p) => p.id).sort()).toEqual(['p', 'q']);
});

test('after a road is finished the next two clicks and Enter make another', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 })), t = new PathTool(ctx);
  for (const y of [2, 8]) {
    click(t, 2, y);
    click(t, 6, y);
    t.onKey(key('Enter'));
  }
  expect(ctx.doc.paths!.map((p) => p.points)).toEqual([pts([2, 2], [6, 2]), pts([2, 8], [6, 8])]);
  expect(undoAll(ctx)).toBe(2);
});

test('a press on empty ground that is dragged starts no road', async () => {
  const { ctx, t } = await withPath();
  drag(t, [15, 15], [17, 17]);
  expect(ctx.calls.previewPath).toBeNull();
  expect(t.takeBack()).toBe(false);
});

test('drawing clears the selection; Delete and Undo take points back, the last one drops the road, and one more deletes nothing', async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 })), t = new PathTool(ctx);
  ctx.select(['crate']);
  expect(t.takeBack()).toBe(false);
  click(t, 1, 1);
  expect(ctx.selected()).toEqual([]);
  click(t, 4, 2);
  t.onPointerMove(ptr(6, 6));
  expect(t.takeBack()).toBe(true);
  expect(ctx.calls.previewPath!.points).toEqual(pts([1, 1], [6, 6]));
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.calls.previewPath).toBeNull();
  expect([t.takeBack(), t.onKey(key('Delete'))]).toEqual([false, false]);
  expect(ctx.history.canUndo()).toBe(false);
  // A point of a finished road being dragged is not one being drawn.
  const { t: other } = await withPath();
  other.onPointerDown(ptr(5, 5));
  other.onPointerMove(ptr(5, 7));
  expect(other.takeBack()).toBe(false);
});
