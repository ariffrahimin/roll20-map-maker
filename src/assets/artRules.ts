import type { AssetId, Vec2 } from '../model/types';
import { STARTER_FLAT, STARTER_PROPS, STARTER_UNDER, starterVersions } from './starterArt';
import type { AssetMeta } from './types';

/*
 * What a picture does on a map beyond being drawn, for built-in art and art from packs alike. The GM's own art does
 * nothing of this.
 */

/** The pack pictures known by now, from an installed pack or from a project that carries them. */
const known = new Map<AssetId, { meta: AssetMeta; versions: number }>();

export const isPackArt = (id: AssetId): boolean => id.startsWith('pack:');

/** Remembers a pack picture's rules, in place of older ones. */
export function describeArt(meta: AssetMeta, versions: number): void {
  known.set(meta.id, { meta, versions });
}

/** How many versions a picture has; 0 when it has none to choose from, or isn't known. */
export const artVersions = (id: AssetId): number => known.get(id)?.versions ?? starterVersions(id);

/** What other things stand on goes under everything else on its layer, see `rugZ`. */
export const liesUnder = (id: AssetId): boolean => STARTER_UNDER.has(id) || !!known.get(id)?.meta.under;

/** Only props that stand on the floor cast a shadow; imported art and ground textures don't. (No `Object.hasOwn`: macOS 11's WebKit lacks it.) */
export function castsShadow(id: AssetId): boolean {
  const meta = known.get(id)?.meta;
  if (meta) return meta.category === 'object' && !meta.flat;
  return id.startsWith('starter:') && Object.prototype.hasOwnProperty.call(STARTER_PROPS, id.slice('starter:'.length)) && !STARTER_FLAT.has(id);
}

/** Where a pack's building blocks sight: loops in squares from the middle of its picture. */
export const outlineOf = (id: AssetId): Vec2[][] | undefined => known.get(id)?.meta.outline;

/** The other words a pack picture is found by. */
export const artWords = (id: AssetId): readonly string[] => known.get(id)?.meta.words ?? [];
