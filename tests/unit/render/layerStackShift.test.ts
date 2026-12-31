import { Texture } from 'pixi.js';
import { expect, test, vi } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { LayerStack } from '../../../src/render/layerStack';
import type { ScatterLayer } from '../../../src/render/scatterLayer';
import { grove, starterLibrary } from '../model/woods';

// Paths are drawn by shaders, which there are none of here.
vi.mock('../../../src/render/pathLayer', async () => {
  const { Container } = await import('pixi.js');
  return { PathLayer: class extends Container { sync() {} } };
});

const textures = { peek: () => Texture.EMPTY, get: async () => Texture.EMPTY, missing: Texture.EMPTY, peekShadow: () => null, isMissing: () => true } as never;

test('an area drawn elsewhere stays there when the layers are drawn anew, and goes back once that ends', async () => {
  const doc = createMap({ width: 20, height: 10 }), stack = new LayerStack(await starterLibrary(), textures, { editor: false });
  doc.layers = doc.layers.filter((l) => l.kind === 'objects');
  doc.scatter = [grove(doc, 'a', 1, 2, 5, 8), grove(doc, 'b', 8, 2, 12, 8)];
  const places = () => (stack.children[0].children[1] as ScatterLayer).children.map(({ position: { x, y } }) => [x, y]);
  stack.sync(doc);
  stack.shiftAreas({ ids: new Set(['b']), by: { x: 2.5, y: -1 } });
  stack.sync(doc);
  expect(places()).toEqual([[0, 0], [2.5, -1]]);
  stack.forgetViews();
  stack.sync(doc);
  expect(places()).toEqual([[0, 0], [2.5, -1]]);

  // Drawn from another shape than the map has.
  const as = new Map([['b', grove(doc, 'b', 8, 2, 10, 4)]]), all = stack.instancesOf('b').length;
  stack.shiftAreas({ ids: new Set(['b']), by: { x: 1, y: 0 }, as });
  stack.sync(doc);
  expect(places()).toEqual([[0, 0], [1, 0]]);
  expect(stack.instancesOf('b').length).toBeLessThan(all);
  stack.shiftAreas(null);
  stack.sync(doc);
  expect([places(), stack.instancesOf('b').length]).toEqual([[[0, 0], [0, 0]], all]);
});
