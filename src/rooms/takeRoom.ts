import type { AssetLibrary } from '../assets/library';
import type { StoredAsset } from '../assets/types';
import { clipOfMap, withoutArt, type Clip } from '../model/clipboard';
import type { AssetId } from '../model/types';
import type { LoadedProject } from '../project/projectFile';

/** A room ready for the hand. */
export interface RoomInHand {
  id: string;
  clip: Clip;
  /** Its picture, which shows its whole small map: `w` × `h` squares. */
  picture: { url: string; w: number; h: number } | null;
  /** The pictures it uses that the project doesn't have yet. */
  art: [AssetId, StoredAsset][];
  /** How many of its pictures can't be read; what used them is left out. */
  lost: number;
}

/** Null when nothing of the room can be used. It adds nothing to the library: only a room that is set down brings its pictures along. */
export async function readyRoom(id: string, room: Pick<LoadedProject, 'doc' | 'userAssets'>, picture: string | null, library: AssetLibrary): Promise<RoomInHand | null> {
  const whole = clipOfMap(room.doc);
  if (!whole) return null;
  const used = new Set([...whole.objects.map((o) => o.asset), ...whole.paths.map((p) => p.texture), ...whole.areas.flatMap((a) => a.picks.map((p) => p.asset)), ...(whole.rooms?.floor.textures ?? [])]);
  const art: RoomInHand['art'] = [], gone = new Set<AssetId>();
  for (const asset of used) {
    if (library.get(asset)) continue;
    const own = room.userAssets.get(asset);
    if (own && (await library.readable(own.bytes))) art.push([asset, own]);
    else gone.add(asset);
  }
  const clip = withoutArt(whole, gone);
  return clip && { id, clip, picture: picture ? { url: picture, w: room.doc.width, h: room.doc.height } : null, art, lost: gone.size };
}
