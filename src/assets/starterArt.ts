import type { AssetId } from '../model/types';
import manifest from './starter/manifest.json';

/**
 * The built-in starter art: hand-painted images in `./starter/`, described by its manifest.
 * A texture is `<kind>.webp`; a prop is `<kind>.webp`, or `<kind>-1.webp` … `<kind>-N.webp` when it
 * has several versions. How many versions a prop has is read from the files present, and each
 * image's pixel size from the manifest, so a replacement image or an extra version needs no code change.
 */

export const STARTER_TEXTURES = [
  'grass', 'dirt', 'flagstone', 'cobblestone', 'wood-planks', 'sand', 'water', 'snow', 'cave-rock', 'mud',
] as const;

/** Roof textures: drawn on roofs only, never offered as ground. Ids are `starter:roof-<material>`. */
export const STARTER_ROOF_TEXTURES = ['roof-thatch', 'roof-slate', 'roof-wood', 'roof-flat'] as const;

/** Starter props and their footprints, in squares. */
export const STARTER_PROPS: Record<string, { w: number; h: number; label: string }> = {
  crate: { w: 1, h: 1, label: 'Crate' },
  barrel: { w: 1, h: 1, label: 'Barrel' },
  table: { w: 2, h: 1, label: 'Table' },
  chair: { w: 1, h: 1, label: 'Chair' },
  bed: { w: 1, h: 2, label: 'Bed' },
  rock: { w: 1, h: 1, label: 'Rock' },
  tree: { w: 2, h: 2, label: 'Tree' },
  bush: { w: 1, h: 1, label: 'Bush' },
  chest: { w: 1, h: 1, label: 'Chest' },
  'door-frame': { w: 1, h: 1, label: 'Door frame' },
  bookshelf: { w: 2, h: 1, label: 'Bookshelf' },
  'torch-stand': { w: 1, h: 1, label: 'Torch stand' },
  well: { w: 1, h: 1, label: 'Well' },
  campfire: { w: 1, h: 1, label: 'Campfire' },
  statue: { w: 1, h: 1, label: 'Statue' },
};

/** Nominal size of the starter art: textures and props alike are painted at 256 px per square. */
export const STARTER_PX_PER_SQUARE = 256;

const urls = import.meta.glob('./starter/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const sizes = new Map<string, { width: number; height: number }>(
  (manifest as { entries: { file: string; width: number; height: number }[] }).entries.map((e) => [e.file, { width: e.width, height: e.height }]),
);

/** File names of each kind's versions, in order. */
const versions = new Map<string, string[]>();
for (const kind of [...STARTER_TEXTURES, ...STARTER_ROOF_TEXTURES, ...Object.keys(STARTER_PROPS)]) {
  const has = (file: string) => `./starter/${file}` in urls;
  const files: string[] = [];
  if (has(`${kind}.webp`)) files.push(`${kind}.webp`);
  else for (let n = 1; has(`${kind}-${n}.webp`); n++) files.push(`${kind}-${n}.webp`);
  versions.set(kind, files);
}

function fileOf(id: AssetId, version: number): string | undefined {
  if (!id.startsWith('starter:')) return undefined;
  return versions.get(id.slice('starter:'.length))?.[version];
}

/** How many versions a starter image has; 0 for any other id. */
export function starterVersions(id: AssetId): number {
  return id.startsWith('starter:') ? (versions.get(id.slice('starter:'.length))?.length ?? 0) : 0;
}

/** URL of a starter image's version (0-based), or undefined if there is no such image. */
export function starterImageUrl(id: AssetId, version: number): string | undefined {
  const file = fileOf(id, version);
  return file ? urls[`./starter/${file}`] : undefined;
}

/** Pixel size of a starter image's version (0-based), as the manifest gives it. */
export function starterSize(id: AssetId, version: number): { width: number; height: number } | undefined {
  const file = fileOf(id, version);
  return file ? sizes.get(file) : undefined;
}
