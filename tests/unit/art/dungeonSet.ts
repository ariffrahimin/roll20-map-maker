/** The dungeon pack's props: footprint width and height in squares, and how many versions each has. */
export const DUNGEON: Record<string, [w: number, h: number, versions: number]> = {
  'stairs-down': [2, 2, 1], 'stairs-up': [2, 2, 1], 'spiral-stairs': [2, 2, 1], pillar: [1, 1, 2], 'broken-pillar': [1, 2, 1],
  sarcophagus: [1, 2, 2], altar: [2, 1, 1], brazier: [1, 1, 1], rubble: [1, 1, 3], bones: [1, 1, 3], 'spiked-pit': [2, 2, 1],
  'pressure-plate': [1, 1, 1], trapdoor: [1, 1, 1], 'floor-grate': [1, 1, 1], cobweb: [1, 1, 1], stalagmites: [1, 1, 3],
  'rock-column': [2, 2, 1], crystals: [1, 1, 2], mushrooms: [1, 1, 3],
};
export const DUNGEON_TEXTURES = ['crypt-floor', 'solid-rock'];
