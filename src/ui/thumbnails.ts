import type { AssetLibrary } from '../assets/library';
import { starterImageUrl } from '../assets/starterArt';
import type { AssetId } from '../model/types';

const cache = new Map<AssetId, string>();

/** A small preview image URL for an asset: a starter image's first version, or a user image's bytes. */
export function thumbnailUrl(lib: AssetLibrary, id: AssetId): string {
  const hit = cache.get(id);
  if (hit) return hit;
  let url = starterImageUrl(id, 0);
  if (url === undefined) {
    const bytes = lib.bytes(id);
    url = bytes ? URL.createObjectURL(new Blob([bytes as BlobPart])) : '';
  }
  cache.set(id, url);
  return url;
}
