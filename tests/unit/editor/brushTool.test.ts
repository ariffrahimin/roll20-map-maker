import { expect, test } from 'vitest';
import { BrushTool } from '../../../src/editor/tools/brushTool';
import { createMap, getWeight } from '../../../src/model/mapDoc';
import { fakeCtx, ptr } from './fakeCtx';

const snapshot = (d: ReturnType<typeof createMap>) => [Array.from(d.ground.weights[0]), Array.from(d.ground.weights[1])];

test('brush paints only within radius', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 2; t.radius = 1; t.strength = 1; t.hardness = 1;
  t.onPointerDown(ptr(5, 5));
  t.onPointerUp(ptr(5, 5));
  expect(getWeight(ctx.doc, 2, 5 * 16, 5 * 16)).toBe(255);
  expect(getWeight(ctx.doc, 2, 7 * 16, 5 * 16)).toBe(0);
  expect(ctx.calls.groundDirty).toBeGreaterThan(0);
});

test('soft brush fades toward the edge', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 1; t.radius = 2; t.strength = 1; t.hardness = 0;
  t.onPointerDown(ptr(5, 5));
  t.onPointerUp(ptr(5, 5));
  const centre = getWeight(ctx.doc, 1, 80, 80), mid = getWeight(ctx.doc, 1, 80 + 16, 80), edge = getWeight(ctx.doc, 1, 80 + 31, 80);
  expect(centre).toBeGreaterThan(mid);
  expect(mid).toBeGreaterThan(edge);
});

test('one stroke = one undo step', async () => {
  const ctx = await fakeCtx();
  const before = snapshot(ctx.doc);
  const t = new BrushTool(ctx);
  t.slot = 1;
  t.onPointerDown(ptr(2, 2));
  for (let i = 1; i <= 5; i++) t.onPointerMove(ptr(2 + i, 2));
  t.onPointerUp(ptr(7, 2));
  expect(snapshot(ctx.doc)).not.toEqual(before);
  expect(ctx.history.undo()).toBe(true);
  expect(snapshot(ctx.doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
});

test('drag fills the gap between distant pointer events', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 1; t.radius = 0.5; t.strength = 1; t.hardness = 1;
  t.onPointerDown(ptr(1, 5));
  t.onPointerMove(ptr(8, 5));
  t.onPointerUp(ptr(8, 5));
  expect(getWeight(ctx.doc, 1, 4 * 16, 5 * 16)).toBe(255);
});

test('commitPending mid-stroke commits so undo removes the stroke', async () => {
  const ctx = await fakeCtx();
  const before = snapshot(ctx.doc);
  const t = new BrushTool(ctx);
  t.slot = 3;
  t.onPointerDown(ptr(4, 4));
  t.onPointerMove(ptr(5, 4));
  t.commitPending();
  expect(ctx.history.undo()).toBe(true);
  expect(snapshot(ctx.doc)).toEqual(before);
  expect(ctx.history.canRedo()).toBe(true);
  t.onPointerMove(ptr(6, 4));
  t.onPointerUp(ptr(6, 4));
  expect(snapshot(ctx.doc)).toEqual(before);
});

test('weights at the map edge stay in range', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 1; t.radius = 3;
  t.onPointerDown(ptr(0, 0));
  t.onPointerUp(ptr(0, 0));
  expect(getWeight(ctx.doc, 1, 0, 0)).toBeGreaterThan(0);
});
