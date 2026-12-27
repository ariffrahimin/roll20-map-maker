import type { AssetId, Vec2 } from '../model/types';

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
  /*
   * Only pictures from an art pack have these, see artRules.ts.
   */
  /** Lies on the floor, so it casts no shadow. */
  flat?: true;
  /** Other things stand on it. */
  under?: true;
  /** Where it blocks sight: loops in squares from the middle of the picture. */
  outline?: Vec2[][];
  /** What else it is found by. */
  words?: string[];
}

export interface StoredAsset {
  meta: AssetMeta;
  bytes: Uint8Array;
  /** The other versions of a picture from an art pack, in order. */
  more?: Uint8Array[];
}
