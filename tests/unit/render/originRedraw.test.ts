import { BufferImageSource, DOMAdapter, Texture, type Container, type MeshSimple } from 'pixi.js';
import { expect, test } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { stampCave } from '../../../src/model/caves';
import { setRooms } from '../../../src/model/commands';
import { createMap } from '../../../src/model/mapDoc';
import { putOrigin } from '../../../src/model/origin';
import { planRoomChange } from '../../../src/model/rooms';
import { emptyMask } from '../../../src/model/scatterMask';
import type { Platform } from '../../../src/platform/types';
import { CaveLayer } from '../../../src/render/caveLayer';
import { RoofLayer } from '../../../src/render/roofLayer';
import type { TextureCache } from '../../../src/render/textures';

// Shaders ask a canvas for the GPU's precision; there is none in Node (Pixi then assumes mediump).
DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never });

const tex = new Texture({ source: new BufferImageSource({ resource: new Uint8Array(4), width: 1, height: 1 }) });
const textures = { get: async () => tex, peek: () => tex, isMissing: () => false, blank: tex.source } as unknown as TextureCache;

test('a cave is drawn again when only the first corner moves', () => {
  const doc = createMap({ width: 12, height: 10 }), mask = emptyMask(doc);
  stampCave(doc, mask, { x: 4, y: 5 }, { x: 8, y: 5 }, 3, 1);
  doc.cave = { mask };
  const layer = new CaveLayer(new AssetLibrary({} as Platform, async () => null), textures);
  const state = () => {
    const { uShape, caveUniforms } = (layer.children[0] as MeshSimple).shader!.resources;
    return { shape: uShape, origin: [...caveUniforms.uniforms.uOrigin] };
  };
  layer.sync(doc);
  const before = state();
  layer.sync(doc);
  expect(state()).toEqual(before);
  expect(state().shape).toBe(before.shape);
  putOrigin(doc, { x: 3, y: -2 });
  layer.sync(doc);
  expect(state().origin).toEqual([3, -2]);
  expect(state().shape).not.toBe(before.shape);
  layer.destroy();
});

test('solid rock without a cave is drawn again when only the first corner moves', () => {
  const doc = createMap({ width: 12, height: 10 });
  doc.cave = { mask: emptyMask(doc), fill: true };
  const layer = new CaveLayer(new AssetLibrary({} as Platform, async () => null), textures);
  layer.sync(doc);
  putOrigin(doc, { x: 1, y: 0 });
  layer.sync(doc);
  expect([...(layer.children[0] as MeshSimple).shader!.resources.caveUniforms.uniforms.uOrigin]).toEqual([1, 0]);
  layer.destroy();
});

test('a roof is drawn again when only the first corner moves', async () => {
  const doc = createMap({ width: 12, height: 10 });
  setRooms(planRoomChange(doc, [{ x: 2, y: 2 }, { x: 3, y: 2 }], 'add', 'flat').next, []).do(doc);
  const layer = new RoofLayer(textures);
  await layer.settled();
  layer.sync(doc);
  const roof = () => {
    const body = (layer.children[1] as Container).children[0] as Container, { uvs, positions } = (body.children[0] as MeshSimple).geometry;
    return { body, uvs: [...uvs], corners: [...positions] };
  };
  const before = roof();
  layer.sync(doc);
  expect(roof().body).toBe(before.body);
  putOrigin(doc, { x: 1, y: 2 });
  layer.sync(doc);
  expect(roof().corners).toEqual(before.corners);
  // The roof's texture is laid out from the first corner, one repeat every 3 squares.
  roof().uvs.forEach((v, i) => expect(v).toBeCloseTo(before.uvs[i] - (i % 2 ? 2 : 1) / 3, 5));
  layer.destroy();
});
