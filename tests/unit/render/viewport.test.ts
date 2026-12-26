import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { MAX_ZOOM, MIN_ZOOM, Viewport } from '../../../src/render/viewport';

test('screen/grid round trip at several zooms', () => {
  const v = new Viewport();
  v.offset = { x: 37, y: -12 };
  for (const z of [0.5, 1, 3]) {
    v.zoom = z;
    const p = { x: 4.25, y: 9.5 };
    const back = v.screenToGrid(v.gridToScreen(p));
    expect(back.x).toBeCloseTo(p.x, 10);
    expect(back.y).toBeCloseTo(p.y, 10);
  }
});

test('one square is 70 screen px at zoom 1', () => {
  const v = new Viewport();
  expect(v.gridToScreen({ x: 2, y: 1 })).toEqual({ x: 140, y: 70 });
  expect(v.pxPerSquare).toBe(70);
});

test('zoomAt keeps the grid point under the cursor fixed', () => {
  const v = new Viewport();
  v.offset = { x: 100, y: 50 };
  const cursor = { x: 400, y: 300 };
  const before = v.screenToGrid(cursor);
  v.zoomAt(cursor, 1.7);
  const after = v.screenToGrid(cursor);
  expect(after.x).toBeCloseTo(before.x, 10);
  expect(after.y).toBeCloseTo(before.y, 10);
  expect(v.zoom).toBeCloseTo(1.7, 10);
});

test('zoomTo gives exactly that zoom, about the same point', () => {
  const v = new Viewport();
  v.zoom = 0.7391;
  v.offset = { x: 100, y: 50 };
  const middle = { x: 400, y: 300 }, before = v.screenToGrid(middle);
  for (const z of [2, 0.5, 1]) {
    v.zoomTo(middle, z);
    expect(v.zoom).toBe(z);
    expect(v.screenToGrid(middle).x).toBeCloseTo(before.x, 10);
    expect(v.screenToGrid(middle).y).toBeCloseTo(before.y, 10);
  }
  v.zoomTo(middle, 99);
  expect(v.zoom).toBe(MAX_ZOOM);
});

test('zoom clamps to 0.1..8', () => {
  const v = new Viewport();
  v.zoomAt({ x: 0, y: 0 }, 1000);
  expect(v.zoom).toBe(8);
  v.zoomAt({ x: 0, y: 0 }, 0.00001);
  expect(v.zoom).toBe(0.1);
});

test('panBy moves the offset', () => {
  const v = new Viewport();
  v.panBy(10, -5);
  expect(v.offset).toEqual({ x: 10, y: -5 });
});

test('fit centres the whole map in the screen', () => {
  const v = new Viewport();
  const d = createMap({ width: 30, height: 20 });
  v.fit(d, 1000, 800);
  const tl = v.gridToScreen({ x: 0, y: 0 });
  const br = v.gridToScreen({ x: 30, y: 20 });
  expect(tl.x).toBeGreaterThanOrEqual(0);
  expect(br.x).toBeLessThanOrEqual(1000);
  expect(tl.y).toBeGreaterThanOrEqual(0);
  expect(br.y).toBeLessThanOrEqual(800);
  expect((tl.x + br.x) / 2).toBeCloseTo(500, 5);
  expect((tl.y + br.y) / 2).toBeCloseTo(400, 5);
});

test('setView restores zoom and offset, clamping zoom', () => {
  const v = new Viewport();
  v.setView({ zoom: 2.5, offset: { x: 10, y: -20 } });
  expect(v.view()).toEqual({ zoom: 2.5, offset: { x: 10, y: -20 } });
  v.setView({ zoom: 100, offset: { x: 0, y: 0 } });
  expect(v.zoom).toBe(MAX_ZOOM);
  v.setView({ zoom: 0.001, offset: { x: 0, y: 0 } });
  expect(v.zoom).toBe(MIN_ZOOM);
});

test('view returns a copy of the offset', () => {
  const v = new Viewport();
  const view = v.view();
  view.offset.x = 99;
  expect(v.offset.x).toBe(0);
});
