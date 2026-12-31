import type { AssetLibrary } from '../assets/library';
import type { StoredAsset } from '../assets/types';
import { withoutArt, type Clip } from '../model/clipboard';
import { GAP } from '../model/floorClip';
import type { AssetId } from '../model/types';
import type { RoomMaps } from './roomFile';
import { clipOfMaps } from './roomMap';

/** A room ready for the hand. */
export interface RoomInHand {
  id: string;
  /** Its ground floor (else the one nearest to it), and the others with it. */
  clip: Clip;
  /** The picture of that floor, which shows its whole small map: `w` × `h` squares. */
  picture: { url: string; w: number; h: number } | null;
  /** The pictures it uses that the project doesn't have yet. */
  art: [AssetId, StoredAsset][];
  /** How many of its pictures can't be read; what used them is left out. */
  lost: number;
}

/** The pictures and textures a clip uses, on all its floors. A gap between boards is none. */
function artOf(clip: Clip): Set<AssetId> {
  const used = new Set([
    ...clip.objects.map((o) => o.asset), ...clip.paths.map((p) => p.texture), ...clip.areas.flatMap((a) => a.picks.map((p) => p.asset)),
    ...(clip.rooms?.floor.textures ?? []), ...(clip.boards?.floor.textures ?? []), ...(clip.others ?? []).flatMap((o) => [...artOf(o.clip)]),
  ]);
  used.delete(GAP);
  return used;
}

/** Null when nothing of the room can be used. It adds nothing to the library: only a room that is set down brings its pictures along. */
export async function readyRoom(id: string, room: RoomMaps, picture: string | null, library: AssetLibrary): Promise<RoomInHand | null> {
  const [doc] = room.docs, whole = clipOfMaps(room.docs);
  if (!whole) return null;
  const art: RoomInHand['art'] = [], gone = new Set<AssetId>();
  for (const asset of artOf(whole)) {
    if (library.get(asset)) continue;
    const own = room.userAssets.get(asset);
    if (own && (await library.readable(own.bytes))) art.push([asset, own]);
    else gone.add(asset);
  }
  const clip = withoutArt(whole, gone);
  return clip && { id, clip, picture: picture ? { url: picture, w: doc.width, h: doc.height } : null, art, lost: gone.size };
}
