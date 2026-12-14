import { expect, test } from 'vitest';
import { addPath, deletePath, setPathPoints, updatePath } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { defaultPathSettings, PATH_STYLES, styleOf } from '../../../src/model/pathStyles';
import { pruneSelection } from '../../../src/model/selection';
import type { MapDoc, MapPath } from '../../../src/model/types';

const snapshot = (d: MapDoc) => JSON.stringify(d, (_k, v) => (v instanceof Uint8ClampedArray || v instanceof Uint8Array ? Array.from(v) : v));
const path = (id: string, n = 3): MapPath => ({
  id,
  points: Array.from({ length: n }, (_, i) => ({ x: i, y: i * 2 })),
  ...defaultPathSettings(),
});

test('addPath then undo leaves the doc as before', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  const s0 = snapshot(d);
  h.apply(addPath(path('p1')));
  expect(d.paths!.length).toBe(1);
  expect(snapshot(d)).not.toBe(s0);
  h.undo();
  expect(snapshot(d)).toBe(s0);
  expect('paths' in d).toBe(false);
  h.redo();
  expect(d.paths!.map((p) => p.id)).toEqual(['p1']);
});

test('deletePath restores the path at its index on undo', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  for (const id of ['a', 'b', 'c']) h.apply(addPath(path(id)));
  const s = snapshot(d);
  h.apply(deletePath('b'));
  expect(d.paths!.map((p) => p.id)).toEqual(['a', 'c']);
  h.undo();
  expect(d.paths!.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  expect(snapshot(d)).toBe(s);
  const only = createMap({ width: 4, height: 4 });
  const h2 = new History(only);
  h2.apply(addPath(path('x')));
  h2.apply(deletePath('x'));
  expect('paths' in only).toBe(false);
});

test('updatePath and setPathPoints replace the path object', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  h.apply(addPath(path('p')));
  const p0 = d.paths![0];
  h.apply(updatePath('p', { width: 4, style: 'custom' }));
  const p1 = d.paths![0];
  expect(p1).not.toBe(p0);
  expect(p1.width).toBe(4);
  expect(p1.style).toBe('custom');
  const before = p1.points;
  const after = [{ x: 0, y: 0 }, { x: 5, y: 5 }];
  h.apply(setPathPoints('p', before, after));
  const p2 = d.paths![0];
  expect(p2).not.toBe(p1);
  expect(p2.points).toEqual(after);
  h.undo();
  expect(d.paths![0]).not.toBe(p2);
  expect(d.paths![0].points).toEqual(before);
  h.undo();
  expect(d.paths![0].width).toBe(2);
  expect(d.paths![0].style).toBe('dirt-road');
});

test('setPathPoints reports 16 bytes per point before and after', () => {
  const c = setPathPoints('p', path('p', 3).points, path('p', 5).points);
  expect(c.bytes).toBe(16 * 8);
  expect(addPath(path('p', 4)).bytes).toBe(64);
});

test('commands throw on a missing id', () => {
  const d = createMap({ width: 10, height: 10 });
  expect(() => deletePath('no').do(d)).toThrow();
  expect(() => updatePath('no', { width: 1 }).do(d)).toThrow();
  expect(() => setPathPoints('no', [], []).do(d)).toThrow();
  d.paths = [path('p')];
  expect(() => updatePath('no', { width: 1 }).do(d)).toThrow();
  expect(() => setPathPoints('no', [], []).do(d)).toThrow();
});

test('defaultPathSettings returns a fresh Dirt road each time', () => {
  const a = defaultPathSettings();
  const b = defaultPathSettings();
  expect(a).toEqual(PATH_STYLES['dirt-road']);
  expect(a).not.toBe(b);
  expect(a).not.toBe(PATH_STYLES['dirt-road']);
  a.width = 7;
  a.bank = true;
  expect(PATH_STYLES['dirt-road'].width).toBe(2);
  expect(PATH_STYLES['dirt-road'].bank).toBe(false);
  expect(defaultPathSettings().width).toBe(2);
});

test('styleOf finds the style or custom', () => {
  const { style: _s, ...river } = PATH_STYLES.river;
  expect(styleOf(river)).toBe('river');
  expect(styleOf({ ...river, width: 2.5 })).toBe('custom');
  expect(styleOf({ ...river, bank: false })).toBe('custom');
});

test('pruneSelection keeps paths and drops deleted ones', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  h.apply(addPath(path('p1')));
  h.apply(addPath(path('p2')));
  expect(pruneSelection(d, ['p1', 'p2', 'zzz'])).toEqual(['p1', 'p2']);
  h.apply(deletePath('p1'));
  expect(pruneSelection(d, ['p1', 'p2'])).toEqual(['p2']);
});

test('setPathPoints keeps its own copy of the point lists', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  h.apply(addPath(path('p')));
  const before = [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }];
  const after = [{ x: 1, y: 1 }, { x: 5, y: 5 }];
  h.apply(setPathPoints('p', before, after));
  before[0].x = 99; before.push({ x: 7, y: 7 });
  after[0].y = 99; after.pop();
  h.undo();
  expect(d.paths![0].points).toEqual([{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }]);
  h.redo();
  expect(d.paths![0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 5 }]);
});

test('addPath keeps its own copy of the points', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  const p = path('p');
  h.apply(addPath(p));
  p.points[0].x = 99;
  p.points.push({ x: 8, y: 8 });
  h.undo();
  h.redo();
  expect(d.paths![0].points).toEqual(path('p').points);
});
