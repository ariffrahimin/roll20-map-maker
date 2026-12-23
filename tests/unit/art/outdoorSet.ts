/** The outdoor pieces added in 0.5.0: footprint in squares. One picture each (two of the pine), all in the Library's Outdoors group. */
export const OUTDOORS: Record<string, [w: number, h: number]> = {
  'wooden-bridge': [5, 2], 'stone-bridge': [5, 3], jetty: [3, 1], rowboat: [1, 3], fence: [2, 1], gate: [2, 1], signpost: [1, 1],
  tent: [2, 2], 'large-tent': [4, 3], bedroll: [1, 2], cart: [2, 3], 'covered-wagon': [2, 4], 'hay-bale': [1, 1], woodpile: [2, 1],
  pine: [2, 2], 'dead-tree': [2, 2], 'fallen-log': [3, 1], stump: [1, 1], reeds: [1, 1], 'standing-stone': [1, 1], gravestone: [1, 1],
};

/** Pieces that moved into the Outdoors group from Starter. */
export const MOVED_TO_OUTDOORS = ['tree', 'bush', 'rock', 'well', 'campfire'];
