import { isPackArt } from '../assets/artRules';
import type { AssetMeta, StoredAsset } from '../assets/types';
import type { AssetId } from '../model/types';
import type { ArtPacks } from '../packs/artPacks';
import { saveProjectArchive, type LoadedArchive } from '../project/projectArchive';
import { carriedArt } from '../project/projectFile';
import type { ProjectSession } from '../project/session';

const OWN = /^user:([0-9a-f]{64})$/, AT_ONCE = 4;

/**
 * A project for the account. `zip` holds no pictures, only the list of them: the account has the GM's own apart, each
 * once, and packs come from the website. `copy`, for this browser, holds the GM's own. `uses` names all of them that the
 * project needs, also those that are missing here.
 */
export function thinProject(s: ProjectSession, art: Map<AssetId, StoredAsset>): { zip: Uint8Array; copy: Uint8Array; uses: string[] } {
  const archive = s.toArchive(), keep = s.keepAssets;
  const write = (has: (id: AssetId) => boolean) => saveProjectArchive(archive, art, keep, { with: has, known: s.fileMetas });
  const ids = new Set([...archive.maps.flatMap((m) => (m.doc ? carriedArt(m.doc) : [])), ...keep]);
  return { zip: write(() => false), copy: write((id) => !isPackArt(id)), uses: [...ids].flatMap((id) => OWN.exec(id)?.[1] ?? []) };
}

/** Where the pictures of a project from the account come from. */
export interface PictureSources {
  packs: Pick<ArtPacks, 'ready' | 'listed' | 'look' | 'rows' | 'download'>;
  library: { get(id: AssetId): AssetMeta | undefined };
  picture(hash: string): Promise<Uint8Array>;
  /** What it is doing, while that takes long. */
  say(words: string): void;
}

/**
 * Brings the pictures a project lacks: downloads the packs it uses, and the GM's own from the account. What can't be had
 * stays in `loaded.missing`; the answer is the first thing that went wrong with the GM's own, or null.
 */
export async function bringPictures(loaded: LoadedArchive, { packs, library, picture, say }: PictureSources): Promise<unknown> {
  const lacks = (id: AssetId) => !library.get(id) && !loaded.userAssets.has(id);
  let wrong: unknown = null;
  if (loaded.missing.some(isPackArt)) {
    await packs.ready;
    const needed = [...new Set(loaded.missing.filter((id) => isPackArt(id) && lacks(id)).map((id) => id.split(':')[1]))];
    try {
      if (needed.length && !packs.listed) await packs.look();
      for (const row of packs.rows()) {
        if (!needed.includes(row.id) || !['available', 'outdated', 'damaged', 'downloading'].includes(row.state)) continue;
        say(`Downloading ${row.name}…`);
        await packs.download(row.id).catch(() => 'failed');
      }
    } catch {
      // Told by what stays missing.
    }
  }
  const own = loaded.missing.filter((id) => OWN.test(id) && lacks(id) && loaded.fileMetas.has(id));
  if (own.length) say(own.length === 1 ? 'Loading a picture…' : `Loading ${own.length} pictures…`);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let id = own.shift(); id; id = own.shift()) {
      try {
        loaded.userAssets.set(id, { meta: loaded.fileMetas.get(id)!, bytes: await picture(OWN.exec(id)![1]) });
      } catch (e) {
        wrong ??= e;
      }
    }
  }));
  loaded.missing = loaded.missing.filter(lacks);
  return wrong;
}
