// What Haunted Valley's pieces are called in the app, what they are found by and what they do on a map.
import type { PieceInfo } from '../../packs/buildPack';
import { HAUNTED_VALLEY_GROUPS } from './hauntedValley';

/** Loops in pixels of the picture, traced from the paint. */
const box = (left: number, top: number, right: number, bottom: number): [number, number][] => [[left, top], [right, top], [right, bottom], [left, bottom]];
/** A box with its corners cut by 0.29 of its sides, like the starter set's round tower. */
const octagon = (left: number, top: number, right: number, bottom: number): [number, number][] => {
  const x = Math.round(0.29 * (right - left)), y = Math.round(0.29 * (bottom - top));
  return [[left + x, top], [right - x, top], [right, top + y], [right, bottom - y], [right - x, bottom], [left + x, bottom], [left, bottom - y], [left, top + y]];
};
/** The apse at the top, the arms, the nave without its buttresses and the tower at the bottom. */
const CHURCH: [number, number][] = [
  [308, 4], [716, 4], [716, 220], [939, 220], [939, 575], [825, 575], [825, 1465], [683, 1465], [683, 1531],
  [340, 1531], [340, 1465], [200, 1465], [200, 575], [85, 575], [85, 220], [308, 220],
];
/** The tops of its walls with the chimney at the left, once round the outside and back along the inside: the door at the bottom is open. */
const COTTAGE: [number, number][] = [
  [278, 763], [108, 763], [108, 445], [90, 445], [90, 318], [108, 318], [108, 5], [546, 5], [546, 763], [375, 763],
  [375, 735], [515, 735], [515, 35], [140, 35], [140, 318], [190, 318], [190, 445], [140, 445], [140, 735], [278, 735],
];

const GROUP_WORDS: Record<string, string> = {
  Grounds: 'floor ground', Graveyard: 'graveyard', Castle: 'castle', Crypt: 'crypt laboratory', Ritual: 'ritual', Village: 'village', Wilds: 'wilds',
};

const FLAT = ['open-grave', 'fresh-grave', 'crest-rug', 'wolf-rug', 'giant-web', 'summoning-circle', 'chalk-circle', 'bog-pool', 'stepping-stones', 'creeping-vines'];
const UNDER = ['open-grave', 'crest-rug', 'wolf-rug', 'summoning-circle', 'chalk-circle', 'bog-pool', 'stepping-stones', 'broken-footbridge'];

const SIGHT: Record<string, [number, number][]> = {
  'old-house': box(85, 4, 683, 1020), mausoleum: box(81, 4, 430, 636), 'pointed-tower': octagon(5, 7, 636, 632), 'village-church': CHURCH, 'burnt-cottage': COTTAGE,
};

/** Where the name of the piece with a capital won't do. */
const LABELS: Record<string, string> = {
  'grave-barrow': "Gravedigger's barrow", 'high-chair': 'High-backed chair', 'lords-throne': "Lord's throne", 'four-poster': 'Four-poster bed', 'armour-suit': 'Suit of armour',
  'tall-clock': 'Grandfather clock', 'crest-rug': 'Wine red rug', 'wolf-rug': 'Wolf-skin rug', 'lords-tomb': "Lord's tomb", 'coffin-stack': 'Stack of coffins',
  'surgeon-table': "Surgeon's table", 'alchemist-table': "Alchemist's table", lectern: 'Book on a lectern', 'card-table': "Card reader's table", 'witch-cauldron': "Witch's cauldron",
  'travellers-wagon': "Traveller's wagon", 'hunters-table': "Hunter's table", 'burnt-cottage': 'Burnt-out cottage', 'bent-fence': 'Bent iron fence',
  'black-water': 'Black swamp water', 'chapel-tiles': 'Worn chapel tiles', 'wine-carpet': 'Wine red carpet', 'cellar-brick': 'Old cellar brick',
};

const MORE_WORDS: [words: string, ...pieces: string[]][] = [
  ['tombstone gravestone', 'headstone', 'stone-cross'],
  ['burial undead vampire', 'coffin', 'velvet-coffin', 'coffin-stack', 'lords-tomb', 'burial-niches'],
  ['music', 'pipe-organ', 'harpsichord'],
  ['lab mad scientist', 'surgeon-table', 'alchemist-table', 'jar-shelf', 'strange-machine'],
  ['magic summon', 'summoning-circle', 'chalk-circle', 'dark-altar'],
  ['fortune teller', 'crystal-ball-table', 'card-table'],
  ['animals', 'bats', 'rats', 'crows'],
  ['cart carriage', 'travellers-wagon', 'black-carriage', 'broken-cart'],
  ['dead forest', 'twisted-tree', 'hollow-tree', 'withered-bush', 'thorn-thicket'],
  ['swamp', 'black-water', 'bog-pool'],
];

const info: Record<string, PieceInfo> = {};
const of = (piece: string): PieceInfo => (info[piece] ??= {});
for (const [group, pieces] of Object.entries(HAUNTED_VALLEY_GROUPS)) for (const { name } of pieces) of(name).words = GROUP_WORDS[group].split(' ');
for (const [words, ...pieces] of MORE_WORDS) for (const p of pieces) of(p).words = [...(of(p).words ?? []), ...words.split(' ')];
for (const p of FLAT) of(p).flat = true;
for (const p of UNDER) of(p).under = true;
for (const [p, loop] of Object.entries(SIGHT)) of(p).sight = [loop];
for (const [p, label] of Object.entries(LABELS)) of(p).label = label;

export const HAUNTED_VALLEY_INFO: Readonly<Record<string, PieceInfo>> = info;
