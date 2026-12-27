import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import type { Platform } from '../../../src/platform/types';
import { TextureCache } from '../../../src/render/textures';
import { piece } from '../assets/packPiece';

beforeEach(() => void vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({ width: 8, height: 8, first: new Uint8Array(await blob.arrayBuffer())[0] })));
afterEach(() => void vi.unstubAllGlobals());

const b = (n: number) => new Uint8Array([n]);
function cache() {
  const lib = new AssetLibrary({} as Platform, async () => ({ width: 8, height: 8 }));
  lib.setPack('test', [['pack:test:tex-tree', { meta: piece('tex-tree'), bytes: b(1), more: [b(2)] }], ['pack:test:tex-lawn', { meta: piece('tex-lawn', { category: 'ground' }), bytes: b(3) }]]);
  return { lib, textures: new TextureCache(lib) };
}
const first = async (t: TextureCache, id: string, version?: number) => ((await t.get(id, version)).source.resource as unknown as { first: number }).first;

test('each version of a pack piece is a picture of its own', async () => {
  const { textures } = cache();
  expect([await first(textures, 'pack:test:tex-tree'), await first(textures, 'pack:test:tex-tree', 1)]).toEqual([1, 2]);
  expect(textures.peek('pack:test:tex-tree', 0)).not.toBe(textures.peek('pack:test:tex-tree', 1));
});

test('a pack ground repeats, a pack object ends at its edge, and both have smaller sizes for far away', async () => {
  const { textures } = cache();
  const look = async (id: string) => { const s = (await textures.get(id)).source; return [s.addressMode, s.autoGenerateMipmaps]; };
  expect(await look('pack:test:tex-lawn')).toEqual(['repeat', true]);
  expect(await look('pack:test:tex-tree')).toEqual(['clamp-to-edge', true]);
});

test('a forgotten picture is loaded anew, also when it was still on its way', async () => {
  const { lib, textures } = cache(), id = 'pack:test:tex-tree';
  await textures.get(id);
  await textures.get(id, 1);
  await textures.get('pack:test:tex-lawn');
  lib.setPack('test', [[id, { meta: piece('tex-tree'), bytes: b(8), more: [b(9)] }]]);
  textures.forget([id]);
  expect([textures.peek(id), textures.peek(id, 1), textures.peek('pack:test:tex-lawn')]).toEqual([undefined, undefined, expect.anything()]);
  expect([await first(textures, id), await first(textures, id, 1)]).toEqual([8, 9]);

  textures.forget([id]);
  const late = textures.get(id);
  lib.setPack('test', [[id, { meta: piece('tex-tree'), bytes: b(7) }]]);
  textures.forget([id]);
  await late;
  expect(await first(textures, id)).toBe(7);
});
