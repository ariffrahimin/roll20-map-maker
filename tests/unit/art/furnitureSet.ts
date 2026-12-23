/** The furniture added in 0.4.0: footprint in squares. One picture each, all in the Library's Furniture group. */
export const FURNITURE: Record<string, [w: number, h: number]> = {
  hearth: [2, 1], stove: [1, 1], 'kitchen-counter': [2, 1], cauldron: [1, 1], 'larder-shelf': [2, 1],
  'bar-counter': [3, 1], 'keg-rack': [2, 1], 'long-table': [4, 1], 'round-table': [2, 2], bench: [2, 1],
  stool: [1, 1], 'double-bed': [2, 2], wardrobe: [2, 1], desk: [2, 1], armchair: [1, 1],
  throne: [1, 1], banner: [1, 1], 'large-rug': [3, 2], 'round-rug': [2, 2], 'carpet-runner': [1, 3],
  anvil: [1, 1], forge: [2, 2], workbench: [2, 1], 'weapon-rack': [2, 1], 'market-stall': [3, 2],
};

/** Everyday pieces that moved into the Furniture group from Starter. */
export const MOVED_TO_FURNITURE = ['table', 'chair', 'bed', 'bookshelf', 'chest'];
