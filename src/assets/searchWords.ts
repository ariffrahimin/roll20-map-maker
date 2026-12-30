import type { RoomShape } from '../editor/tools/roomTool';
import type { AssetId, WallKind } from '../model/types';

/** Other words for the built-in pieces, beside their names: kinds, then words. */
const WORDS: readonly (readonly [kinds: string, words: string])[] = [
  ['brazier campfire hearth forge stove torch-stand', 'fire flame'],
  ['campfire', 'camp'],
  ['brazier torch-stand campfire', 'light'],
  ['hearth', 'fireplace chimney'],
  ['stove kitchen-counter cauldron larder-shelf', 'kitchen cook'],
  ['cauldron', 'pot witch'],
  ['crate', 'box cargo'],
  ['barrel keg-rack', 'cask beer wine'],
  ['chest', 'treasure loot trunk'],
  ['bookshelf', 'books library shelf'],
  ['statue', 'sculpture monument'],
  ['altar', 'shrine temple church'],
  ['sarcophagus gravestone', 'tomb grave coffin dead'],
  ['bones', 'skeleton skull'],
  ['spiked-pit pressure-plate trapdoor', 'trap'],
  ['trapdoor', 'hatch cellar'],
  ['floor-grate', 'drain sewer bars'],
  ['cobweb', 'spider web'],
  ['stairs-down stairs-up spiral-stairs', 'steps ladder'],
  ['pillar broken-pillar rock-column', 'column'],
  ['stalagmites crystals mushrooms', 'cave'],
  ['crystals', 'gem'],
  ['bed double-bed bedroll', 'sleep inn'],
  ['stool bench chair armchair throne', 'seat sit'],
  ['throne', 'king royal'],
  ['wardrobe', 'closet clothes'],
  ['desk', 'writing study'],
  ['large-rug round-rug carpet-runner', 'carpet'],
  ['banner', 'flag'],
  ['anvil forge workbench', 'smith blacksmith'],
  ['weapon-rack', 'armory sword'],
  ['market-stall', 'shop merchant'],
  ['jetty', 'dock pier'],
  ['rowboat', 'boat ship'],
  ['wooden-bridge stone-bridge', 'crossing'],
  ['fence gate', 'barrier'],
  ['signpost', 'road sign'],
  ['tent large-tent bedroll', 'camp'],
  ['cart covered-wagon', 'caravan'],
  ['hay-bale', 'farm straw'],
  ['woodpile fallen-log stump', 'wood timber'],
  ['tree pine dead-tree bush', 'forest plant'],
  ['reeds', 'swamp grass'],
  ['standing-stone', 'circle druid'],
  ['rock rubble', 'stone boulder'],
  ['well', 'water'],
  ['cottage house', 'home hut'],
  ['tavern', 'inn pub'],
  ['round-tower square-tower gatehouse', 'castle keep'],
  ['windmill windmill-sails', 'mill'],
  // Textures.
  ['grass', 'field lawn'],
  ['dirt mud', 'earth ground'],
  ['flagstone cobblestone', 'stone street'],
  ['wood-planks', 'floor boards'],
  ['sand', 'desert beach'],
  ['water', 'river sea lake'],
  ['snow', 'ice winter'],
  ['cave-rock solid-rock', 'stone'],
  ['crypt-floor', 'dungeon tiles'],
  ['mud', 'swamp'],
];

const byId = new Map<AssetId, string[]>();
for (const [kinds, words] of WORDS) {
  for (const kind of kinds.split(' ')) byId.set(`starter:${kind}`, [...(byId.get(`starter:${kind}`) ?? []), ...words.split(' ')]);
}

/** Every built-in piece with words of its own. */
export const piecesWithWords = (): AssetId[] => [...byId.keys()];

/** The other words a built-in piece is found by; none for added pictures. */
export const searchWords = (id: AssetId): readonly string[] => byId.get(id) ?? [];

/** A line in the Library about something that isn't a picture, with a button to the tool that makes it, or with those that add a floor. */
export interface ToolHint {
  words: readonly string[];
  text: string;
  button?: string;
  go?: { tool: 'wall'; kind: WallKind } | { tool: 'room'; shape: RoomShape } | { tool: 'text'; kind: 'name' | 'note' } | { tool: 'path' | 'light' | 'scatter' };
  /** Offers "Floor above" and "Floor below". */
  floors?: true;
}

const OPENINGS = 'Doors, windows and openings are in the Walls tool.', ROOMS = 'Rooms, with floor and roof, are in the Rooms tool.', TEXTS = 'Names and notes are in the Text tool.';

/** The first one that fits is shown: a secret door before a door. */
export const TOOL_HINTS: readonly ToolHint[] = [
  { words: ['secret', 'hidden'], text: OPENINGS, button: 'Open Walls', go: { tool: 'wall', kind: 'secret' } },
  { words: ['door', 'doors'], text: OPENINGS, button: 'Open Walls', go: { tool: 'wall', kind: 'door' } },
  { words: ['window', 'windows'], text: OPENINGS, button: 'Open Walls', go: { tool: 'wall', kind: 'window' } },
  { words: ['opening', 'archway'], text: OPENINGS, button: 'Open Walls', go: { tool: 'wall', kind: 'opening' } },
  { words: ['wall', 'walls'], text: 'Walls are in the Walls tool.', button: 'Open Walls', go: { tool: 'wall', kind: 'wall' } },
  { words: ['floor', 'floors'], text: 'Rooms bring their floor along. A building can have more floors, above and below.', button: 'Open Rooms', go: { tool: 'room', shape: 'box' }, floors: true },
  { words: ['upstairs', 'downstairs', 'cellar', 'cellars', 'basement', 'attic', 'storey'], text: 'A building can have more floors, above and below.', floors: true },
  { words: ['room', 'rooms', 'roof', 'roofs'], text: ROOMS, button: 'Open Rooms', go: { tool: 'room', shape: 'box' } },
  { words: ['cave', 'caves'], text: 'Caves are dug with the Rooms tool.', button: 'Open Rooms', go: { tool: 'room', shape: 'cave' } },
  { words: ['road', 'roads', 'river', 'rivers', 'path', 'paths', 'stream', 'trail'], text: 'Roads and rivers are in the Paths tool.', button: 'Open Paths', go: { tool: 'path' } },
  { words: ['light', 'lights', 'lamp', 'lantern', 'torch', 'candle'], text: 'Things that shine need a light from the Lights tool.', button: 'Open Lights', go: { tool: 'light' } },
  { words: ['text', 'name', 'names', 'label', 'labels'], text: TEXTS, button: 'Open Text', go: { tool: 'text', kind: 'name' } },
  { words: ['note', 'notes', 'number', 'numbers'], text: TEXTS, button: 'Open Text', go: { tool: 'text', kind: 'note' } },
  { words: ['forest', 'forests'], text: 'Scatter fills an area with trees.', button: 'Open Scatter', go: { tool: 'scatter' } },
];
