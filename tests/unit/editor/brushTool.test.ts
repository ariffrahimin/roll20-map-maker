import { describe, expect, test } from 'vitest';
import { fillSquares, rectSquares, solidSlot } from '../../../src/model/squares';
import { BrushTool } from '../../../src/editor/tools/brushTool';
import { createMap, getWeight } from '../../../src/model/mapDoc';
import { fakeCtx, key, ptr } from './fakeCtx';
import { baseGround } from '../../../src/model/layers';
import type { AssetId, GroundState, MapDoc, PaintLayer } from '../../../src/model/types';
import { setGroundSlot } from '../../../src/model/commands';

/** A map with a texture in every slot of its base layer. */
async function inked() {
  const ctx = await fakeCtx();
  baseGround(ctx.doc).slots = textures();
  return ctx;
}
const textures = (): AssetId[] => Array.from({ length: 8 }, (_, i) => `starter:texture${i}`);
const snapshot = (d: ReturnType<typeof createMap>) => [Array.from(baseGround(d).weights[0]), Array.from(baseGround(d).weights[1])];

test('brush paints only within radius', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.mode = 'soft';
  t.slot = 2; t.radius = 1; t.strength = 1; t.hardness = 1;
  t.onPointerDown(ptr(5, 5));
  t.onPointerUp(ptr(5, 5));
  expect(getWeight(ctx.doc, 2, 5 * 16, 5 * 16)).toBe(255);
  expect(getWeight(ctx.doc, 2, 7 * 16, 5 * 16)).toBe(0);
  expect(ctx.calls.groundDirty).toBeGreaterThan(0);
});

test('soft brush fades toward the edge', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.mode = 'soft';
  t.slot = 1; t.radius = 2; t.strength = 1; t.hardness = 0;
  t.onPointerDown(ptr(5, 5));
  t.onPointerUp(ptr(5, 5));
  const centre = getWeight(ctx.doc, 1, 80, 80), mid = getWeight(ctx.doc, 1, 80 + 16, 80), edge = getWeight(ctx.doc, 1, 80 + 31, 80);
  expect(centre).toBeGreaterThan(mid);
  expect(mid).toBeGreaterThan(edge);
});

test('one stroke = one undo step', async () => {
  const ctx = await inked();
  const before = snapshot(ctx.doc);
  const t = new BrushTool(ctx);
  t.mode = 'soft';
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
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.mode = 'soft';
  t.slot = 1; t.radius = 0.5; t.strength = 1; t.hardness = 1;
  t.onPointerDown(ptr(1, 5));
  t.onPointerMove(ptr(8, 5));
  t.onPointerUp(ptr(8, 5));
  expect(getWeight(ctx.doc, 1, 4 * 16, 5 * 16)).toBe(255);
});

test('commitPending mid-stroke commits so undo removes the stroke', async () => {
  const ctx = await inked();
  const before = snapshot(ctx.doc);
  const t = new BrushTool(ctx);
  t.mode = 'soft';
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
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.mode = 'soft';
  t.slot = 1; t.radius = 3;
  t.onPointerDown(ptr(0, 0));
  t.onPointerUp(ptr(0, 0));
  expect(getWeight(ctx.doc, 1, 0, 0)).toBeGreaterThan(0);
});


test('the Paint tool starts in Squares mode with the pencil at size 1', async () => {
  const t = new BrushTool(await inked());
  expect([t.mode, t.shape, t.squareSize]).toEqual(['squares', 'pencil', 1]);
});

test('pencil paints whole squares, one undo step per stroke', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 3;
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(5.9, 2.1));                  // fast drag: squares 3 and 4 must not be skipped
  t.onPointerUp(ptr(5.9, 2.1));
  for (const x of [2, 3, 4, 5]) expect(getWeight(ctx.doc, 3, x * 16 + 8, 2 * 16 + 8)).toBe(255);
  expect(getWeight(ctx.doc, 3, 6 * 16 + 8, 40)).toBe(0);
  expect(getWeight(ctx.doc, 3, 2 * 16, 2 * 16)).toBe(255);   // square corners are solid too: hard edges
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
  expect(getWeight(ctx.doc, 3, 40, 40)).toBe(0);
});

test('pencil size 3 at the map edge paints only the squares inside the map', async () => {
  const ctx = await inked();                     // 10 x 10
  const t = new BrushTool(ctx);
  t.slot = 1; t.squareSize = 3;
  t.onPointerDown(ptr(9.5, 9.5));
  t.onPointerUp(ptr(9.5, 9.5));
  expect(getWeight(ctx.doc, 1, 9 * 16 + 8, 9 * 16 + 8)).toBe(255);
  expect(ctx.history.canUndo()).toBe(true);
  t.onPointerDown(ptr(-3, 4));                     // in the margin
  t.onPointerUp(ptr(-3, 4));
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);       // the margin click recorded nothing
});

test('shift-click draws a straight line of squares from the last square painted', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 1;
  t.onPointerDown(ptr(1.5, 1.5)); t.onPointerUp(ptr(1.5, 1.5));
  t.onPointerDown(ptr(4.5, 1.5, { shift: true })); t.onPointerUp(ptr(4.5, 1.5, { shift: true }));
  for (const x of [1, 2, 3, 4]) expect(getWeight(ctx.doc, 1, x * 16 + 8, 24)).toBe(255);
});

test('rectangle shows a preview while dragging and fills on release', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 2; t.shape = 'rect';
  t.onPointerDown(ptr(1.2, 1.2));
  t.onPointerMove(ptr(3.7, 2.4));
  expect(ctx.calls.previewRect).toEqual({ x: 1, y: 1, w: 3, h: 2 });
  expect(ctx.calls.previewLabel).toEqual({ text: '3 × 2', at: { x: 3.7, y: 2.4 } });
  expect(getWeight(ctx.doc, 2, 24, 24)).toBe(0);  // nothing painted until release
  t.onPointerUp(ptr(3.7, 2.4));
  expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
  for (const [x, y] of [[1, 1], [3, 1], [1, 2], [3, 2]]) expect(getWeight(ctx.doc, 2, x * 16 + 8, y * 16 + 8)).toBe(255);
  expect(getWeight(ctx.doc, 2, 4 * 16 + 8, 24)).toBe(0);
});

test('a rectangle from corner to corner paints that box, and a click the square it is in; the pencil goes by the square', async () => {
  const ctx = await inked(), t = new BrushTool(ctx), has = (x: number, y: number) => getWeight(ctx.doc, 2, x * 16 + 8, y * 16 + 8) === 255;
  t.slot = 2; t.shape = 'rect';
  t.onPointerDown(ptr(4.9, 3.1));
  t.onPointerMove(ptr(2.1, 0.9));
  expect([ctx.calls.previewRect, ctx.calls.previewLabel!.text]).toEqual([{ x: 2, y: 1, w: 3, h: 2 }, '3 × 2']);
  t.onPointerUp(ptr(2.1, 0.9));
  expect([has(2, 1), has(4, 2), has(1, 1), has(5, 1), has(2, 3), has(2, 0)]).toEqual([true, true, false, false, false, false]);
  t.onPointerDown(ptr(6.95, 6.95));
  expect(ctx.calls.previewRect).toEqual({ x: 6, y: 6, w: 1, h: 1 });
  t.onPointerUp(ptr(6.96, 6.95));
  expect([has(6, 6), has(7, 6), has(7, 7)]).toEqual([true, false, false]);
  t.shape = 'pencil';
  t.onPointerDown(ptr(8.95, 8.95)); t.onPointerUp(ptr(8.95, 8.95));
  expect([has(8, 8), has(9, 9)]).toEqual([true, false]);
});

test('Escape or undo during a rectangle drag drops it without recording anything', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 2; t.shape = 'rect';
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(3, 3));
  expect(t.onKey!(key('Escape'))).toBe(true);
  expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
  t.onPointerUp(ptr(3, 3));
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(3, 3));
  expect(t.commitPending()).toBe(true);
  expect(ctx.history.canUndo()).toBe(false);
});

test('fill changes the connected area of the same texture in one step', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 1; t.shape = 'fill';
  t.onPointerDown(ptr(4.5, 4.5)); t.onPointerUp(ptr(4.5, 4.5));
  expect(getWeight(ctx.doc, 1, 8, 8)).toBe(255);
  expect(getWeight(ctx.doc, 1, 159 - 8, 159 - 8)).toBe(255);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('painting squares that already have the texture records no undo step', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 0;                                      // the map is already all slot 0
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  t.shape = 'fill';
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.history.dirty).toBe(false);
});

test('a size 3 pencil click just outside the map paints nothing', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 1; t.squareSize = 3;
  t.onPointerDown(ptr(-0.5, 5.5)); t.onPointerUp(ptr(-0.5, 5.5));
  t.onPointerDown(ptr(4.5, -0.5)); t.onPointerUp(ptr(4.5, -0.5));
  expect(getWeight(ctx.doc, 1, 8, 5 * 16 + 8)).toBe(0);
  expect(getWeight(ctx.doc, 1, 4 * 16 + 8, 8)).toBe(0);
  expect(ctx.history.canUndo()).toBe(false);
});

test('the Shift-click line starts from the last square actually painted, not a click outside the map', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.slot = 1;
  t.onPointerDown(ptr(1.5, 1.5)); t.onPointerUp(ptr(1.5, 1.5));
  t.onPointerDown(ptr(-5, 1.5)); t.onPointerUp(ptr(-5, 1.5));
  t.onPointerDown(ptr(4.5, 1.5, { shift: true })); t.onPointerUp(ptr(4.5, 1.5, { shift: true }));
  for (const x of [1, 2, 3, 4]) expect(getWeight(ctx.doc, 1, x * 16 + 8, 24)).toBe(255);
  expect(getWeight(ctx.doc, 1, 8, 24)).toBe(0);
});

// --- Upper paint layers ---

async function upperLayer() {
  const ctx = await inked();
  const layer: PaintLayer = { id: 'p2', kind: 'paint', name: 'Paint layer 2' };
  ctx.doc.layers.splice(1, 0, layer);
  textures().forEach((id, slot) => setGroundSlot(slot, id, 'p2').do(ctx.doc));
  const t = new BrushTool(ctx);
  ctx.selectLayer('p2');
  return { ctx, layer, t };
}
const total = (g: GroundState, mx: number, my: number, mw: number) => {
  const i = (my * mw + mx) * 4;
  let s = 0;
  for (let c = 0; c < 4; c++) s += g.weights[0][i + c] + g.weights[1][i + c];
  return s;
};

test('a stroke on an upper layer is one undo step and leaves the base alone', async () => {
  const { ctx, layer, t } = await upperLayer();
  const base = snapshot(ctx.doc);
  t.mode = 'soft';
  t.slot = 0; t.radius = 1; t.strength = 1; t.hardness = 1;
  t.onPointerDown(ptr(5, 5));
  t.onPointerMove(ptr(6, 5));
  t.onPointerUp(ptr(6, 5));
  expect(getWeight(ctx.doc, 0, 80, 80, layer.ground)).toBe(255);
  expect(total(layer.ground!, 0, 0, 160)).toBe(0); // unpainted: see-through
  expect(snapshot(ctx.doc)).toEqual(base); // the base layer is untouched
  expect(ctx.history.canUndo()).toBe(true);
  ctx.history.undo();
  expect(layer.ground!.weights[0].every((v) => v === 0)).toBe(true);
  expect(ctx.history.canUndo()).toBe(false);
});

test('squares erase clears coverage', async () => {
  const { ctx, layer, t } = await upperLayer();
  t.mode = 'squares'; t.shape = 'pencil'; t.slot = 3;
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  expect(getWeight(ctx.doc, 3, 40, 40, layer.ground)).toBe(255);
  t.erase = true;
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  expect(total(layer.ground!, 40, 40, 160)).toBe(0);
  ctx.history.undo();
  expect(getWeight(ctx.doc, 3, 40, 40, layer.ground)).toBe(255);
});

test('soft erase lowers coverage', async () => {
  const { ctx, layer, t } = await upperLayer();
  t.mode = 'squares'; t.slot = 1;
  t.onPointerDown(ptr(5.5, 5.5)); t.onPointerUp(ptr(5.5, 5.5));
  t.mode = 'soft'; t.erase = true; t.radius = 0.4; t.strength = 0.5; t.hardness = 1;
  t.onPointerDown(ptr(5.5, 5.5)); t.onPointerUp(ptr(5.5, 5.5));
  const left = total(layer.ground!, 88, 88, 160);
  expect(left).toBeGreaterThan(100);
  expect(left).toBeLessThan(160);
  expect(getWeight(ctx.doc, 1, 81, 81, layer.ground)).toBe(255); // outside the dab
});

test('erase is ignored on the base layer', async () => {
  const ctx = await inked();
  const t = new BrushTool(ctx);
  t.erase = true;
  t.mode = 'squares'; t.slot = 2;
  t.onPointerDown(ptr(1.5, 1.5)); t.onPointerUp(ptr(1.5, 1.5));
  expect(getWeight(ctx.doc, 2, 24, 24)).toBe(255);
});

// --- No texture chosen ---

const ways: [string, Partial<BrushTool>][] = [['pencil', { shape: 'pencil' }], ['rectangle', { shape: 'rect' }], ['fill', { shape: 'fill' }], ['soft brush', { mode: 'soft', strength: 1 }]];
const stroke = (t: BrushTool) => { t.onPointerDown(ptr(2.5, 2.5)); t.onPointerMove(ptr(4.5, 4.5)); t.onPointerUp(ptr(4.5, 4.5)); };

test.each(ways)('%s with an empty slot paints nothing, adds no step and asks for a texture; with one it paints', async (_name, way) => {
  const ctx = await fakeCtx(), t = Object.assign(new BrushTool(ctx), way), before = snapshot(ctx.doc);
  t.slot = 1;
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(4.5, 4.5));
  expect(ctx.calls.previewLook).not.toBe('paint');
  t.onPointerUp(ptr(4.5, 4.5));
  expect(snapshot(ctx.doc)).toEqual(before);
  expect([ctx.history.canUndo(), ctx.history.dirty, ctx.calls.groundDirty]).toEqual([false, false, 0]);
  expect(ctx.calls.needTexture).toBe(1);
  expect(t.commitPending()).toBe(false);
  setGroundSlot(1, 'starter:dirt').do(ctx.doc);
  stroke(t);
  expect(ctx.calls.needTexture).toBe(1);
  expect(getWeight(ctx.doc, 1, 40, 40)).toBe(255);
});

test('erase on the base layer paints, so it asks for a texture too', async () => {
  const ctx = await fakeCtx(), t = new BrushTool(ctx);
  t.erase = true;
  stroke(t);
  expect([ctx.calls.needTexture, ctx.history.canUndo()]).toEqual([1, false]);
});

test.each(ways)('%s on an upper layer asks for its own texture, but erases without one', async (_name, way) => {
  const { ctx, layer, t } = await upperLayer();
  Object.assign(t, way);
  t.slot = 3;
  stroke(t);
  expect(getWeight(ctx.doc, 3, 40, 40, layer.ground)).toBe(255);
  t.slot = 1;
  layer.ground!.slots[1] = null;
  const painted = total(layer.ground!, 40, 40, 160);
  stroke(t);
  expect([ctx.calls.needTexture, total(layer.ground!, 40, 40, 160), getWeight(ctx.doc, 1, 40, 40, layer.ground)]).toEqual([1, painted, 0]);
  t.erase = true;
  stroke(t);
  expect(ctx.calls.needTexture).toBe(1);
  expect(total(layer.ground!, 40, 40, 160)).toBe(0);
});

test('a paint layer nothing was put on yet has no texture: nothing is painted, and the layer stays as it is', async () => {
  const ctx = await inked(), layer: PaintLayer = { id: 'p2', kind: 'paint', name: 'Paint layer 2' };
  ctx.doc.layers.splice(1, 0, layer);
  ctx.selectLayer('p2');
  stroke(new BrushTool(ctx));
  expect([ctx.calls.needTexture, ctx.history.canUndo(), layer.ground]).toEqual([1, false, undefined]);
});

test('[ and ] change the pencil from 1 to 3 squares, and the soft brush from 0.25 to 10 by 0.25', async () => {
  const ctx = await inked(), t = new BrushTool(ctx);
  expect(t.onKey(key(']'))).toBe(true);
  expect([t.squareSize, ctx.calls.settings]).toEqual([2, 1]);
  for (let i = 0; i < 4; i++) expect(t.onKey(key(']', { repeat: true }))).toBe(true);
  expect(t.squareSize).toBe(3);
  for (let i = 0; i < 4; i++) expect(t.onKey(key('['))).toBe(true);
  expect([t.squareSize, t.radius]).toEqual([1, 1.5]);
  t.mode = 'soft';
  t.onKey(key(']'));
  expect(t.radius).toBe(1.75);
  for (let i = 0; i < 50; i++) t.onKey(key(']'));
  expect(t.radius).toBe(10);
  for (let i = 0; i < 50; i++) t.onKey(key('['));
  expect([t.squareSize, t.radius]).toEqual([1, 0.25]);
});

test('Rectangle and Fill take [ and ] and do nothing with them', async () => {
  const ctx = await inked(), t = new BrushTool(ctx);
  t.squareSize = 2;
  for (const shape of ['rect', 'fill'] as const) {
    t.shape = shape;
    expect([t.onKey(key(']')), t.onKey(key('['))]).toEqual([true, true]);
  }
  expect([t.squareSize, t.radius]).toEqual([2, 1.5]);
});

test('Esc in the middle of a stroke puts the paint back, for the pencil and the soft brush', async () => {
  for (const mode of ['squares', 'soft'] as const) {
    const ctx = await inked(), t = new BrushTool(ctx), before = snapshot(ctx.doc);
    Object.assign(t, { mode, slot: 2, strength: 1 });
    expect(t.onKey(key('Escape'))).toBe(false);
    t.onPointerDown(ptr(1.5, 1.5)); t.onPointerMove(ptr(4.5, 1.5));
    expect(getWeight(ctx.doc, 2, 24, 24)).toBe(255);
    const drawn = ctx.calls.groundDirty;
    expect(t.onKey(key('Escape'))).toBe(true);
    expect(snapshot(ctx.doc)).toEqual(before);
    expect(ctx.calls.groundDirty).toBeGreaterThan(drawn);
    // The rest of the drag paints nothing.
    t.onPointerMove(ptr(8.5, 1.5)); t.onPointerUp(ptr(8.5, 1.5));
    expect(snapshot(ctx.doc)).toEqual(before);
    expect(ctx.history.canUndo()).toBe(false);
  }
});

test('Esc on a pencil stroke also forgets where it went: the next Shift-click line starts at the stroke before it', async () => {
  const ctx = await inked(), t = new BrushTool(ctx);
  t.slot = 1;
  const inkedRow = (y: number) => [...Array(10).keys()].filter((x) => getWeight(ctx.doc, 1, x * 16 + 8, y * 16 + 8) === 255);
  const stray = () => { t.onPointerDown(ptr(8.5, 8.5)); t.onPointerMove(ptr(8.5, 6.5)); t.onKey(key('Escape')); t.onPointerUp(ptr(8.5, 6.5)); };
  const shiftClick = (x: number, y: number) => { t.onPointerDown(ptr(x, y, { shift: true })); t.onPointerUp(ptr(x, y, { shift: true })); };
  // Nothing painted before it: a Shift-click is a plain click.
  stray();
  shiftClick(1.5, 1.5);
  expect([...Array(10).keys()].map((y) => inkedRow(y).length)).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  stray();
  shiftClick(4.5, 1.5);
  expect(inkedRow(1)).toEqual([1, 2, 3, 4]);
});

/** The squares that differ between two maps' ground, as x,y. */
function painted(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < after.length; i += 4) if ([0, 1, 2, 3].some((c) => after[i + c] !== before[i + c])) out.add(`${Math.floor(((i / 4) % (width * 16)) / 16)},${Math.floor(i / 4 / (width * 16) / 16)}`);
  return out;
}
const boxed = (r: { x: number; y: number; w: number; h: number } | null) => new Set(!r ? [] : Array.from({ length: r.w * r.h }, (_, i) => `${r.x + (i % r.w)},${r.y + Math.floor(i / r.w)}`));

test.each([1, 2, 3] as const)('Pencil %i outlines the squares that a press there paints, also at the edge of the map and beside it', async (size) => {
  const ctx = await inked(), t = new BrushTool(ctx), ground = baseGround(ctx.doc);
  t.squareSize = size;
  for (const [x, y] of [[4.6, 5.2], [0.1, 0.1], [9.5, 3.5], [8.5, 9.5], [9.9, 9.9], [-0.5, 4.5], [4.5, 10.5]]) {
    t.onPointerMove(ptr(x, y));
    const { previewRect, previewLook, previewCircle } = ctx.calls, before = ground.weights[0].slice();
    expect([previewLook, previewCircle], `${x},${y}`).toEqual([previewRect && 'brush', null]);
    t.onPointerDown(ptr(x, y)); t.onPointerUp(ptr(x, y));
    const now = painted(before, ground.weights[0], ctx.doc.width);
    expect(now.size > 0, `${x},${y}`).toBe(x >= 0 && y < 10);
    expect(boxed(previewRect), `${x},${y}`).toEqual(now);
    ctx.undo();
  }
});

test('Pencil’s outline goes with a stroke, also where the block only reaches onto the map', async () => {
  const ctx = await inked(), t = new BrushTool(ctx);
  t.squareSize = 3;
  t.onPointerDown(ptr(2.5, 2.5));
  expect(ctx.calls.previewRect).toEqual({ x: 2, y: 2, w: 3, h: 3 });
  t.onPointerMove(ptr(-1.5, 2.5));
  expect(ctx.calls.previewRect).toEqual({ x: 0, y: 2, w: 1, h: 3 });
  t.onPointerMove(ptr(-3.5, 2.5));
  expect(ctx.calls.previewRect).toBeNull();
  t.onPointerUp(ptr(4.5, 4.5));
});

test('[ and ] change the outline where it is, and it goes when the pointer leaves or another tool is picked', async () => {
  const ctx = await inked(), t = new BrushTool(ctx), shown = () => [ctx.calls.previewRect, ctx.calls.previewCircle];
  t.onKey(key(']'));
  expect(shown()).toEqual([null, null]);
  t.onPointerMove(ptr(3.5, 3.5));
  expect(shown()).toEqual([{ x: 3, y: 3, w: 2, h: 2 }, null]);
  t.onKey(key(']'));
  expect(shown()).toEqual([{ x: 3, y: 3, w: 3, h: 3 }, null]);
  t.onKey(key('['));
  expect(shown()).toEqual([{ x: 3, y: 3, w: 2, h: 2 }, null]);
  t.onPointerLeave();
  expect(shown()).toEqual([null, null]);

  t.mode = 'soft';
  t.radius = 1.5;
  t.onPointerMove(ptr(3.2, 3.7));
  expect(shown()).toEqual([null, { x: 3.2, y: 3.7, r: 1.5 }]);
  t.onKey(key('['));
  expect(shown()).toEqual([null, { x: 3.2, y: 3.7, r: 1.25 }]);
  t.onPointerLeave();
  expect(shown()).toEqual([null, null]);
  t.onKey(key('['));
  expect(shown()).toEqual([null, null]);
  t.onPointerMove(ptr(3.2, 3.7));
  t.cancel();
  expect(shown()).toEqual([null, null]);
});

test('Rectangle and Fill show no brush, and the rectangle dragged is left alone', async () => {
  const ctx = await inked(), t = new BrushTool(ctx);
  t.onPointerMove(ptr(3.5, 3.5));
  for (const shape of ['fill', 'rect'] as const) {
    t.shape = shape;
    t.onPointerMove(ptr(4.5, 3.5));
    expect([ctx.calls.previewRect, ctx.calls.previewCircle]).toEqual([null, null]);
  }
  t.onPointerDown(ptr(4.5, 3.5));
  t.onPointerMove(ptr(6.5, 5.5));
  t.onKey(key(']'));
  expect([ctx.calls.previewRect, ctx.calls.previewLook]).toEqual([{ x: 4, y: 3, w: 3, h: 3 }, 'paint']);
});

describe('on an open floor', () => {
  async function upstairs() {
    const ctx = await inked();
    ctx.doc.floor = { building: 'b', level: 1, open: true };
    fillSquares(ctx.doc, rectSquares({ x: 2, y: 2 }, { x: 5, y: 5 }), 1);
    return { ctx, t: new BrushTool(ctx) };
  }
  const slotAt = (doc: MapDoc, x: number, y: number) => solidSlot(doc, { x, y });

  test('erasing squares opens them, and Undo closes them', async () => {
    const { ctx, t } = await upstairs(), before = snapshot(ctx.doc);
    t.slot = 1;
    t.erase = true;
    t.onPointerDown(ptr(3.5, 3.5));
    t.onPointerUp(ptr(3.5, 3.5));
    expect([slotAt(ctx.doc, 3, 3), slotAt(ctx.doc, 4, 3)]).toEqual([0, 1]);
    ctx.undo();
    expect(snapshot(ctx.doc)).toEqual(before);
  });

  test('the soft brush erases to open ground, and the weights stay whole', async () => {
    const { ctx, t } = await upstairs();
    Object.assign(t, { slot: 1, erase: true, mode: 'soft', radius: 1, strength: 1, hardness: 0 });
    t.onPointerDown(ptr(3.5, 3.5));
    t.onPointerUp(ptr(3.5, 3.5));
    expect(getWeight(ctx.doc, 0, 56, 56)).toBeGreaterThan(250);
    const edge = getWeight(ctx.doc, 0, 56 + 9, 56);
    expect(edge).toBeGreaterThan(20);
    expect(edge).toBeLessThan(235);
    expect(edge + getWeight(ctx.doc, 1, 56 + 9, 56)).toBe(255);
  });

  test('fill takes the open part, and the open slot is no texture to paint with', async () => {
    const { ctx, t } = await upstairs();
    Object.assign(t, { slot: 2, shape: 'fill' });
    t.onPointerDown(ptr(0.5, 0.5));
    t.onPointerUp(ptr(0.5, 0.5));
    expect([slotAt(ctx.doc, 9, 9), slotAt(ctx.doc, 3, 3)]).toEqual([2, 1]);
    t.slot = 0;
    t.onPointerDown(ptr(3.5, 3.5));
    expect(ctx.calls.needTexture).toBe(1);
    expect(slotAt(ctx.doc, 3, 3)).toBe(1);
  });

  test('erase does nothing special on a map that is not open', async () => {
    const ctx = await inked(), t = new BrushTool(ctx);
    Object.assign(t, { slot: 1, erase: true });
    t.onPointerDown(ptr(3.5, 3.5));
    t.onPointerUp(ptr(3.5, 3.5));
    expect(slotAt(ctx.doc, 3, 3)).toBe(1);
  });
});
