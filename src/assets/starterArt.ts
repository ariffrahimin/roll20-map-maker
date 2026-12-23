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
  'crypt-floor', 'solid-rock',
] as const;

/** Roof textures: drawn on roofs only, never offered as ground. Ids are `starter:roof-<material>`. */
export const STARTER_ROOF_TEXTURES = ['roof-thatch', 'roof-slate', 'roof-wood', 'roof-flat'] as const;

/** Starter props and their footprints, in squares, by Library group ('Starter' when not given). */
export const STARTER_PROPS: Record<string, { w: number; h: number; label: string; group?: string }> = {
  crate: { w: 1, h: 1, label: 'Crate' },
  barrel: { w: 1, h: 1, label: 'Barrel' },
  table: { w: 2, h: 1, label: 'Table', group: 'Furniture' },
  chair: { w: 1, h: 1, label: 'Chair', group: 'Furniture' },
  bed: { w: 1, h: 2, label: 'Bed', group: 'Furniture' },
  rock: { w: 1, h: 1, label: 'Rock', group: 'Outdoors' },
  tree: { w: 2, h: 2, label: 'Tree', group: 'Outdoors' },
  bush: { w: 1, h: 1, label: 'Bush', group: 'Outdoors' },
  chest: { w: 1, h: 1, label: 'Chest', group: 'Furniture' },
  'door-frame': { w: 1, h: 1, label: 'Door frame' },
  bookshelf: { w: 2, h: 1, label: 'Bookshelf', group: 'Furniture' },
  'torch-stand': { w: 1, h: 1, label: 'Torch stand' },
  well: { w: 1, h: 1, label: 'Well', group: 'Outdoors' },
  campfire: { w: 1, h: 1, label: 'Campfire', group: 'Outdoors' },
  statue: { w: 1, h: 1, label: 'Statue' },
  cottage: { w: 4, h: 6, label: 'Cottage', group: 'Buildings' },
  house: { w: 6, h: 8, label: 'House', group: 'Buildings' },
  tavern: { w: 8, h: 12, label: 'Tavern', group: 'Buildings' },
  barn: { w: 6, h: 10, label: 'Barn', group: 'Buildings' },
  windmill: { w: 4, h: 4, label: 'Windmill', group: 'Buildings' },
  'windmill-sails': { w: 10, h: 10, label: 'Windmill sails', group: 'Buildings' },
  'round-tower': { w: 6, h: 6, label: 'Round tower', group: 'Buildings' },
  'square-tower': { w: 6, h: 6, label: 'Square tower', group: 'Buildings' },
  gatehouse: { w: 8, h: 6, label: 'Gatehouse', group: 'Buildings' },
  'stairs-down': { w: 2, h: 2, label: 'Stairs down', group: 'Dungeon' },
  'stairs-up': { w: 2, h: 2, label: 'Stairs up', group: 'Dungeon' },
  'spiral-stairs': { w: 2, h: 2, label: 'Spiral stairs', group: 'Dungeon' },
  pillar: { w: 1, h: 1, label: 'Pillar', group: 'Dungeon' },
  'broken-pillar': { w: 1, h: 2, label: 'Broken pillar', group: 'Dungeon' },
  sarcophagus: { w: 1, h: 2, label: 'Sarcophagus', group: 'Dungeon' },
  altar: { w: 2, h: 1, label: 'Altar', group: 'Dungeon' },
  brazier: { w: 1, h: 1, label: 'Brazier', group: 'Dungeon' },
  rubble: { w: 1, h: 1, label: 'Rubble', group: 'Dungeon' },
  bones: { w: 1, h: 1, label: 'Bones', group: 'Dungeon' },
  'spiked-pit': { w: 2, h: 2, label: 'Spiked pit', group: 'Dungeon' },
  'pressure-plate': { w: 1, h: 1, label: 'Pressure plate', group: 'Dungeon' },
  trapdoor: { w: 1, h: 1, label: 'Trapdoor', group: 'Dungeon' },
  'floor-grate': { w: 1, h: 1, label: 'Floor grate', group: 'Dungeon' },
  cobweb: { w: 1, h: 1, label: 'Cobweb', group: 'Dungeon' },
  stalagmites: { w: 1, h: 1, label: 'Stalagmites', group: 'Dungeon' },
  'rock-column': { w: 2, h: 2, label: 'Rock column', group: 'Dungeon' },
  crystals: { w: 1, h: 1, label: 'Crystals', group: 'Dungeon' },
  mushrooms: { w: 1, h: 1, label: 'Mushrooms', group: 'Dungeon' },
  hearth: { w: 2, h: 1, label: 'Hearth', group: 'Furniture' },
  stove: { w: 1, h: 1, label: 'Stove', group: 'Furniture' },
  'kitchen-counter': { w: 2, h: 1, label: 'Kitchen counter', group: 'Furniture' },
  cauldron: { w: 1, h: 1, label: 'Cauldron', group: 'Furniture' },
  'larder-shelf': { w: 2, h: 1, label: 'Larder shelf', group: 'Furniture' },
  'bar-counter': { w: 3, h: 1, label: 'Bar counter', group: 'Furniture' },
  'keg-rack': { w: 2, h: 1, label: 'Keg rack', group: 'Furniture' },
  'long-table': { w: 4, h: 1, label: 'Long table', group: 'Furniture' },
  'round-table': { w: 2, h: 2, label: 'Round table', group: 'Furniture' },
  bench: { w: 2, h: 1, label: 'Bench', group: 'Furniture' },
  stool: { w: 1, h: 1, label: 'Stool', group: 'Furniture' },
  'double-bed': { w: 2, h: 2, label: 'Double bed', group: 'Furniture' },
  wardrobe: { w: 2, h: 1, label: 'Wardrobe', group: 'Furniture' },
  desk: { w: 2, h: 1, label: 'Desk', group: 'Furniture' },
  armchair: { w: 1, h: 1, label: 'Armchair', group: 'Furniture' },
  throne: { w: 1, h: 1, label: 'Throne', group: 'Furniture' },
  banner: { w: 1, h: 1, label: 'Banner', group: 'Furniture' },
  'large-rug': { w: 3, h: 2, label: 'Large rug', group: 'Furniture' },
  'round-rug': { w: 2, h: 2, label: 'Round rug', group: 'Furniture' },
  'carpet-runner': { w: 1, h: 3, label: 'Carpet runner', group: 'Furniture' },
  anvil: { w: 1, h: 1, label: 'Anvil', group: 'Furniture' },
  forge: { w: 2, h: 2, label: 'Forge', group: 'Furniture' },
  workbench: { w: 2, h: 1, label: 'Workbench', group: 'Furniture' },
  'weapon-rack': { w: 2, h: 1, label: 'Weapon rack', group: 'Furniture' },
  'market-stall': { w: 3, h: 2, label: 'Market stall', group: 'Furniture' },
  'wooden-bridge': { w: 5, h: 2, label: 'Wooden bridge', group: 'Outdoors' },
  'stone-bridge': { w: 5, h: 3, label: 'Stone bridge', group: 'Outdoors' },
  jetty: { w: 3, h: 1, label: 'Jetty', group: 'Outdoors' },
  rowboat: { w: 1, h: 3, label: 'Rowboat', group: 'Outdoors' },
  fence: { w: 2, h: 1, label: 'Fence', group: 'Outdoors' },
  gate: { w: 2, h: 1, label: 'Gate', group: 'Outdoors' },
  signpost: { w: 1, h: 1, label: 'Signpost', group: 'Outdoors' },
  tent: { w: 2, h: 2, label: 'Tent', group: 'Outdoors' },
  'large-tent': { w: 4, h: 3, label: 'Large tent', group: 'Outdoors' },
  bedroll: { w: 1, h: 2, label: 'Bedroll', group: 'Outdoors' },
  cart: { w: 2, h: 3, label: 'Cart', group: 'Outdoors' },
  'covered-wagon': { w: 2, h: 4, label: 'Covered wagon', group: 'Outdoors' },
  'hay-bale': { w: 1, h: 1, label: 'Hay bale', group: 'Outdoors' },
  woodpile: { w: 2, h: 1, label: 'Woodpile', group: 'Outdoors' },
  pine: { w: 2, h: 2, label: 'Pine', group: 'Outdoors' },
  'dead-tree': { w: 2, h: 2, label: 'Dead tree', group: 'Outdoors' },
  'fallen-log': { w: 3, h: 1, label: 'Fallen log', group: 'Outdoors' },
  stump: { w: 1, h: 1, label: 'Stump', group: 'Outdoors' },
  reeds: { w: 1, h: 1, label: 'Reeds', group: 'Outdoors' },
  'standing-stone': { w: 1, h: 1, label: 'Standing stone', group: 'Outdoors' },
  gravestone: { w: 1, h: 1, label: 'Gravestone', group: 'Outdoors' },
};

/** Placing the first piece also places the second on top of it, as one step. */
export const STARTER_COMPANIONS: Record<AssetId, AssetId> = { 'starter:windmill': 'starter:windmill-sails' };

/** Props a GM usually wants kept from the players: selecting one says that it shows on the exported map. */
export const STARTER_TRAPS: ReadonlySet<AssetId> = new Set(['starter:spiked-pit', 'starter:pressure-plate', 'starter:trapdoor']);

/** Rugs, which lie flat on the floor. */
export const STARTER_RUGS: ReadonlySet<AssetId> = new Set(['starter:large-rug', 'starter:round-rug', 'starter:carpet-runner']);

/** What other things stand on: rugs, bridges and jetties go under everything else on their layer, see `rugZ`. */
export const STARTER_UNDER: ReadonlySet<AssetId> = new Set([...STARTER_RUGS, 'starter:wooden-bridge', 'starter:stone-bridge', 'starter:jetty']);

/** Props set into the floor (or, like a cobweb or a rug, too thin to stand on it): they cast no shadow, which would make them look raised. */
export const STARTER_FLAT: ReadonlySet<AssetId> = new Set([
  'starter:stairs-down', 'starter:spiral-stairs', 'starter:spiked-pit', 'starter:pressure-plate', 'starter:trapdoor', 'starter:floor-grate', 'starter:cobweb',
  ...STARTER_RUGS,
]);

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
