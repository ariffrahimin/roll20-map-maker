import type { AssetId } from '../model/types';

/** `roof` images are drawn on roofs only and never listed in the Library. */
export type AssetCategory = 'ground' | 'object' | 'roof';

export interface AssetMeta {
  id: AssetId;
  name: string;
  category: AssetCategory;
  /** Subfolder path within the imported folder, or '' at the top level. */
  group: string;
  /** How many image pixels make one square at scale 1. */
  pxPerSquare: number;
  width: number;
  height: number;
}

export interface StoredAsset {
  meta: AssetMeta;
  bytes: Uint8Array;
}
