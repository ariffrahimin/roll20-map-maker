import { BufferImageSource, DOMAdapter, Geometry, RenderTexture, Texture } from 'pixi.js';
import { afterEach, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { createMap } from '../../../src/model/mapDoc';
import { putOrigin } from '../../../src/model/origin';
import type { MapDoc, MapPath } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { PathLayer, type PathView } from '../../../src/render/pathLayer';
import type { TextureCache } from '../../../src/render/textures';

// Shaders ask a canvas for the GPU's precision; there is none in Node (Pixi then assumes mediump).
DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never });

const tex = () => new Texture({ source: new BufferImageSource({ resource: new Uint8Array(4), width: 1, height: 1 }) });
const fakeTextures = { get: async () => tex(), isMissing: () => false, blank: tex().source } as unknown as TextureCache;
const lib = new AssetLibrary({} as Platform, async () => null);

const path = (id: string, texture: string, y: number): MapPath => ({
  id, texture, style: 'custom', width: 2, edges: 0.5, bank: false, points: [{ x: 1, y }, { x: 9, y }],
});

function setup(paths: MapPath[]): { doc: MapDoc; layer: PathLayer; renders: { count: number }; renderer: never } {
  const doc = createMap({ width: 10, height: 10 });
  doc.paths = paths;
  const layer = new PathLayer(lib, fakeTextures);
  const renders = { count: 0 };
  const renderer = { render: () => void renders.count++ } as never;
  return { doc, layer, renders, renderer };
}

const view: PathView = { scale: 70, x: 0, y: 0, width: 700, height: 700, resolution: 1 };
// Private state, for checking what was rebuilt.
const internals = (l: PathLayer) => l as unknown as {
  entries: Map<string, { mesh: unknown; group: { texture: string; dirty: boolean; coverage: RenderTexture | null } }>;
  groups: Map<string, { dirty: boolean; coverage: RenderTexture | null }>;
  shown: { texture: string }[];
  passes: unknown[];
};

afterEach(() => vi.restoreAllMocks());

test('changing one path rebuilds only that path and redraws only its group', async () => {
  const { doc, layer, renders, renderer } = setup([path('a', 'starter:dirt', 2), path('b', 'starter:dirt', 5), path('c', 'starter:water', 8)]);
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, view);
  expect(renders.count).toBe(2); // one coverage draw per texture group
  const before = new Map([...internals(layer).entries].map(([k, e]) => [k, e.mesh]));

  layer.prepare(renderer, view);
  expect(renders.count, 'nothing changed: nothing redrawn').toBe(2);

  doc.paths = [doc.paths![0], { ...doc.paths![1], points: [{ x: 1, y: 6 }, { x: 9, y: 6 }] }, doc.paths![2]];
  layer.sync(doc);
  const after = internals(layer).entries;
  expect(after.get('a')!.mesh).toBe(before.get('a'));
  expect(after.get('b')!.mesh).not.toBe(before.get('b'));
  expect(after.get('c')!.mesh).toBe(before.get('c'));
  expect(internals(layer).groups.get('starter:water')!.dirty).toBe(false);
  layer.prepare(renderer, view);
  expect(renders.count, 'only the dirt group is redrawn').toBe(3);

  layer.prepare(renderer, { ...view, x: 5 });
  expect(renders.count, 'a moved view redraws every group').toBe(5);
});

test('groups stack by their topmost member, with the unfinished path on top', async () => {
  const { doc, layer, renderer } = setup([path('a', 'starter:dirt', 2), path('c', 'starter:water', 5), path('b', 'starter:dirt', 8)]);
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, view);
  expect(internals(layer).shown.map((g) => g.texture)).toEqual(['starter:water', 'starter:dirt']);
  layer.sync(doc, path('new', 'starter:water', 3));
  layer.prepare(renderer, view);
  expect(internals(layer).shown.map((g) => g.texture)).toEqual(['starter:dirt', 'starter:water']);
});

test('GPU resources are released when paths change or go, and when the layer is destroyed', async () => {
  const geometries = vi.spyOn(Geometry.prototype, 'destroy');
  const targets = vi.spyOn(RenderTexture.prototype, 'destroy');
  const { doc, layer, renderer } = setup([path('a', 'starter:dirt', 2), path('c', 'starter:water', 5)]);
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, view);
  expect(geometries).not.toHaveBeenCalled();

  doc.paths = [{ ...doc.paths![0], width: 3 }, doc.paths![1]];
  layer.sync(doc);
  expect(geometries, "the changed path's ribbon").toHaveBeenCalledTimes(1);

  doc.paths = [doc.paths[0]];
  layer.sync(doc);
  expect(geometries, "the removed path's ribbon").toHaveBeenCalledTimes(2);
  expect(targets, "the water group's coverage").toHaveBeenCalledTimes(1);
  expect(internals(layer).groups.size).toBe(1);

  layer.destroy();
  // The last ribbon and the composite pass's quad; the dirt coverage.
  expect(geometries).toHaveBeenCalledTimes(4);
  expect(targets).toHaveBeenCalledTimes(2);
});

test('coverage textures stay within the GPU texture size', async () => {
  const { doc, layer, renderer } = setup([path('a', 'starter:dirt', 2)]);
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, { ...view, width: 6000, height: 1000, resolution: 2, maxTextureSize: 4096 });
  const rt = internals(layer).groups.get('starter:dirt')!.coverage!;
  expect(rt.source.pixelWidth).toBeLessThanOrEqual(4096);
  expect(rt.source.pixelHeight).toBeLessThanOrEqual(4096);
  expect(rt.width).toBe(6000);
});

test('where a page pixel is not a whole number of real ones, the coverage is sized once and lies on the screen\'s pixels', async () => {
  const { doc, layer, renderer } = setup([path('a', 'starter:dirt', 2)]);
  layer.sync(doc);
  await layer.settled();
  for (const resolution of [1.25, 1.5, 1.75]) {
    const odd = { ...view, width: 701, height: 503, resolution };
    layer.prepare(renderer, odd);
    const { source } = internals(layer).groups.get('starter:dirt')!.coverage!;
    expect([source.pixelWidth, source.pixelHeight]).toEqual([Math.round(701 * resolution), Math.round(503 * resolution)]);
    const resized = vi.spyOn(RenderTexture.prototype, 'resize');
    layer.prepare(renderer, { ...odd, x: 5 });
    layer.prepare(renderer, { ...odd, x: 9 });
    expect(resized, `at ${resolution}`).not.toHaveBeenCalled();
    resized.mockRestore();
    expect([...(layer as unknown as { covXform: Float32Array }).covXform]).toEqual([70 * resolution, 70 * resolution, 9 * resolution, 0]);
  }
});

test('twice the page size at half the pixels for each keeps the number of pixels, and the coverage still spans the view', async () => {
  const { doc, layer, renderer } = setup([path('a', 'starter:dirt', 2)]);
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, { ...view, width: 356, height: 614, resolution: 2 });
  const rt = internals(layer).groups.get('starter:dirt')!.coverage!;
  layer.prepare(renderer, { ...view, width: 712, height: 1228, resolution: 1 });
  expect([rt.source.pixelWidth, rt.source.pixelHeight]).toEqual([712, 1228]);
  expect([rt.frame.width, rt.frame.height]).toEqual([712, 1228]);
});

test('changing one path of a group redraws only around it, unless the view moved', async () => {
  // Three dirt paths far enough apart that their bounds (half width + raggedness + soft edge) don't meet.
  const { doc, layer } = setup([path('a', 'starter:dirt', 1), path('b', 'starter:dirt', 5), path('c', 'starter:dirt', 9)]);
  const calls: { clear: boolean; visible: string[]; erase: boolean }[] = [];
  const renderer = {
    render: (o: { container: { children: { visible: boolean; blendMode?: string }[] }; clear: boolean }) => {
      const visible = [...internals(layer).entries].filter(([, e]) => (e.mesh as { visible: boolean }).visible).map(([k]) => k);
      calls.push({ clear: o.clear, visible, erase: o.container.children.some((c) => c.visible && c.blendMode === 'erase') });
    },
  } as never;
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, view);
  expect(calls).toEqual([{ clear: true, visible: ['a', 'b', 'c'], erase: false }]);

  // Move a: its old and new bounds are cleared, and only paths reaching them are drawn again.
  doc.paths = [{ ...doc.paths![0], points: [{ x: 1, y: 1.5 }, { x: 9, y: 1.5 }] }, doc.paths![1], doc.paths![2]];
  layer.sync(doc);
  layer.prepare(renderer, view);
  expect(calls[1]).toEqual({ clear: false, visible: ['a'], erase: true });
  // Everything is drawn normally again afterwards.
  expect([...internals(layer).entries.values()].every((e) => (e.mesh as { visible: boolean }).visible)).toBe(true);

  // Move b next to c: the cleared region reaches c, so c is drawn again too (a is not).
  doc.paths = [doc.paths[0], { ...doc.paths[1], points: [{ x: 1, y: 7.5 }, { x: 9, y: 7.5 }] }, doc.paths[2]];
  layer.sync(doc);
  layer.prepare(renderer, view);
  expect(calls[2]).toEqual({ clear: false, visible: ['b', 'c'], erase: true });

  // A change and a moved view together: a full redraw.
  doc.paths = [{ ...doc.paths[0], width: 1 }, doc.paths[1], doc.paths[2]];
  layer.sync(doc);
  layer.prepare(renderer, { ...view, x: 3 });
  expect(calls[3]).toEqual({ clear: true, visible: ['a', 'b', 'c'], erase: false });
});

test('a first corner that moved draws every group again in full', async () => {
  const { doc, layer } = setup([path('a', 'starter:dirt', 2), path('c', 'starter:water', 8)]);
  const clears: boolean[] = [];
  const renderer = { render: (o: { clear: boolean }) => void clears.push(o.clear) } as never;
  layer.sync(doc);
  await layer.settled();
  layer.prepare(renderer, view);
  expect(clears).toEqual([true, true]);
  // A path that changes along with it must not leave the rest of its group as it was.
  putOrigin(doc, { x: 3, y: 2 });
  doc.paths = [{ ...doc.paths![0], width: 3 }, doc.paths![1]];
  layer.sync(doc);
  layer.prepare(renderer, view);
  expect(clears).toEqual([true, true, true, true]);
  layer.sync(doc);
  layer.prepare(renderer, view);
  expect(clears, 'nothing changed: nothing redrawn').toHaveLength(4);
});
