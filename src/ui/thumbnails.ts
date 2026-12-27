import type { AssetLibrary } from '../assets/library';
import { starterImageUrl } from '../assets/starterArt';
import type { AssetId } from '../model/types';

const cache = new Map<AssetId, string>();

/** Lets go of these pictures: the library has others for them now. */
export function forgetThumbnails(ids: Iterable<AssetId>): void {
  for (const id of ids) {
    const url = cache.get(id);
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
    cache.delete(id);
  }
}

/** A small preview image URL for an asset: a starter image's first version, or the bytes of any other. */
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
