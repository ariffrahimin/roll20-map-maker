import type { AssetMeta } from '../../../src/assets/types';

/** A picture of a pack called "test", one square large. */
export const piece = (name: string, more: Partial<AssetMeta> = {}): AssetMeta =>
  ({ id: `pack:test:${name}`, name, category: 'object', group: 'Test', pxPerSquare: 256, width: 256, height: 256, ...more });
