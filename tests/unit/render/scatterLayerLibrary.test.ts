import { expect, test } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { createMap } from '../../../src/model/mapDoc';
import type { Platform } from '../../../src/platform/types';
import { Texture } from 'pixi.js';
import { ScatterLayer } from '../../../src/render/scatterLayer';

const platform: Platform = {
  isMac: false,
  remembersPaths: false,
  writeFile: async () => {},
  fileExists: async () => false,
  openPath: async () => { throw new Error('unused'); },
  pickFolder: async () => null, pickOutputFolder: async () => null,
  listImages: async () => [{ path: '/art/late.png', group: '', name: 'late.png' }],
  readFile: async () => new Uint8Array([1]),
  saveFile: async () => null,
  openFile: async () => null, openFiles: async () => [],
  appDataWrite: async () => {},
  appDataRead: async () => null,
  appDataList: async () => [],
  appDataDelete: async () => {},
  guardClose: () => {},
  checkForUpdate: async () => null,
  relaunch: async () => {},
  openWeb: async () => {},
};

test('an area gains props when an asset it picked is added to the library afterwards', async () => {
  const lib = new AssetLibrary(platform, async () => ({ width: 256, height: 256 }));
  const doc = createMap({ width: 10, height: 10 });
  const mask = new Uint8Array(doc.width * 8 * doc.height * 8).fill(1);
  doc.scatter = [{ id: 'a1', preset: 'forest', picks: [{ asset: 'user:late', more: true }], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask }];
  const layer = new ScatterLayer(lib, { peek: () => Texture.EMPTY, get: async () => Texture.EMPTY, missing: Texture.EMPTY, peekShadow: () => null } as never);
  layer.sync(doc);
  expect(layer.instancesOf('a1')).toHaveLength(0);

  // The remembered folder reloads: the asset appears under the id the area picked.
  lib.addEmbedded('user:late', { id: 'user:late', name: 'late', category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 }, new Uint8Array([1]));
  await lib.importFolder({ id: '/art', label: 'art' }, 'object', 256); // notifies listeners
  layer.sync(doc); // same doc, same area object
  expect(layer.instancesOf('a1').length).toBeGreaterThan(0);

  layer.destroy();
});
