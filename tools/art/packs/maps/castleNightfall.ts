import { MapBuilder } from '../../../../src/templates/builder';
import type { MapDoc } from '../../../../src/model/types';

const hv = (name: string) => `pack:haunted-valley:${name}`;

/** A castle behind a black moat: the lord's hall, the rooms beside it, and the family crypt behind the throne. */
export function castleNightfall(): MapDoc {
  const b = new MapBuilder('Castle Nightfall', 40, 32, hv('dead-forest-floor'));
  const o = (name: string, x: number, y: number, rotation = 0, scale = 1, variant?: number) => b.obj(hv(name), x, y, rotation, scale, variant);
  const outside = (x: number, y: number) => Math.hypot(Math.max(5 - x, 0, x - 35), Math.max(4 - y, 0, y - 24));
  b.paintSoft(hv('black-water'), (x, y) => (3.6 - outside(x, y) + 0.25 * Math.sin(x * 1.7 + y)) * 3)
    .paintSoft(hv('graveyard-ground'), (x, y) => (1.05 + 0.3 * Math.sin(x * 1.1) * Math.cos(y * 1.3) - outside(x, y)) * 3)
    .paintSoft(hv('graveyard-ground'), (x, y) => (1.25 - Math.hypot((x - 20) / 11.5, (y - 31) / 2.9)) * 3);
  b.path('cobblestone-road', [[20, 25.7], [20.1, 28], [20, 32]], { width: 3.6 });
  const thick = { thickness: 'thick' } as const;
  b.room(12, 4, 27, 10, { floor: 'crypt-floor', ...thick }).room(12, 11, 27, 23, { floor: hv('dark-marble'), ...thick })
    .room(5, 4, 11, 10, { floor: hv('cellar-brick'), ...thick }).room(5, 11, 11, 16, { floor: hv('dark-parquet'), ...thick }).room(5, 17, 11, 23, { floor: hv('dark-parquet'), ...thick })
    .room(28, 4, 34, 10, { floor: hv('cellar-brick'), ...thick }).room(28, 11, 34, 16, { floor: hv('dark-parquet'), ...thick }).room(28, 17, 34, 23, { floor: hv('cellar-brick'), ...thick })
    .paint(18, 14, 22, 24, hv('wine-carpet'));
  b.opening('door', 19.5, 24).opening('door', 20.5, 24).opening('door', 14.5, 11).opening('door', 25.5, 11).opening('door', 12, 8.5).opening('door', 28, 8.5)
    .opening('door', 12, 14.5).opening('door', 12, 20.5).opening('door', 28, 14.5).opening('door', 28, 20.5);
  for (const y of [7.5, 13.5, 20.5]) b.opening('window', 5, y).opening('window', 35, y);
  for (const x of [14.5, 25.5]) b.opening('window', x, 24);
  // The hall: throne at the head of the carpet, a table on either side.
  o('lords-throne', 20, 12.9, 0, 1.15); o('candelabra', 17.8, 13.4); o('candelabra', 22.2, 13.4); o('drapes', 17, 11.75, 0, 1.1); o('drapes', 23, 11.75, 0, 1.1);
  for (const x of [15.5, 24.5]) {
    o('feast-table', x, 18.3, 90, 1.2);
    for (const y of [16.7, 17.8, 18.9, 20]) o('high-chair', x - 1.45, y, 270, 0.72).obj(hv('high-chair'), x + 1.45, y, 90, 0.72);
  }
  o('armour-suit', 17.4, 23.1); o('armour-suit', 22.6, 23.1); o('fallen-chandelier', 20, 18.4, 15, 1.1); o('grave-lantern', 13, 23.2, 0, 0.6); o('candle-cluster', 27.1, 23.2, 0, 0.7, 0); o('portrait', 13, 12.2, -6, 0.8); o('standing-mirror', 27, 12.4, 0, 0.9);
  b.obj('pillar', 17.3, 15.3).obj('pillar', 22.7, 15.3).obj('pillar', 17.3, 21.7).obj('pillar', 22.7, 21.7);
  // The crypt.
  o('lords-tomb', 20, 7.4, 0, 1.2); o('burial-niches', 15.3, 4.9, 0, 1.1); o('burial-niches', 24.7, 4.9, 0, 1.1); o('velvet-coffin', 16.8, 7.8); o('coffin', 23.2, 7.8, 0, 1, 0); o('coffin', 26.6, 6.6, 0, 1, 1); o('coffin-stack', 13.7, 7, 0, 0.9);
  o('candle-cluster', 18.4, 5.2, 0, 0.7, 1); o('candle-cluster', 21.6, 5.2, 0, 0.7, 0); o('bone-heap', 26.8, 9.9, 0, 0.6); o('rats', 18.4, 10.2, 0, 0.8); o('giant-web', 13.2, 5.2, 20, 0.5);
  // Left: the laboratory, the bedchamber, the music room.
  o('strange-machine', 8.4, 7.4, 0, 1.15); o('alchemist-table', 7, 4.95); o('jar-shelf', 9.8, 4.95); o('surgeon-table', 5.95, 9.4); o('iron-cage', 10.9, 10.1); o('iron-cage', 9.8, 10.1); o('shackles', 11.2, 6.2, 90, 0.8);
  o('four-poster', 7, 12.95); o('wolf-rug', 9.4, 14.6, 90, 1.1); o('velvet-settee', 7.4, 16.2, 180); o('tall-clock', 9.1, 11.95, 0, 0.9); o('standing-mirror', 11.1, 12.1, 0, 0.85); o('candle-cluster', 5.8, 16, 0, 0.6, 0);
  o('harpsichord', 7.6, 19.2, 0, 1.2); o('crest-rug', 8.6, 21.8, 0, 1.1); o('chess-table', 8.6, 21.8, 0, 0.9); o('high-chair', 7.4, 21.8, 270, 0.75); o('high-chair', 9.8, 21.8, 90, 0.75); o('toppled-bookcase', 10.7, 18.4, 0, 0.9); o('display-case', 6.4, 23.2);
  // Right: the ritual room, the seer's study, the cellar.
  o('summoning-circle', 31.6, 7.6, 0, 1.25); o('dark-altar', 31.6, 4.95); o('candelabra', 29.3, 5.2, 0, 0.9); o('candelabra', 33.9, 5.2, 0, 0.9); o('witch-cauldron', 33.9, 10); o('web-cocoon', 29.1, 10.1, 30, 0.8);
  o('crystal-ball-table', 31.7, 14.2, 0, 1.5); o('high-chair', 31.7, 12.9, 0, 0.75); o('high-chair', 31.7, 15.6, 180, 0.75); o('lectern', 29.4, 12.2); b.obj('bookshelf', 33.8, 11.9).obj('bookshelf', 34.4, 15, 90); o('candle-cluster', 29.3, 16, 0, 0.6, 1);
  for (const x of [30, 32.2]) o('wine-rack', x, 17.95); b.obj('barrel', 34.2, 18.2).obj('barrel', 34.2, 19.4, 40, 1, 1).obj('keg-rack', 30.2, 23.1, 180).obj('crate', 33.9, 23.1).obj('crate', 33, 23.2, 20, 0.9, 1); o('grand-staircase', 32.2, 21, 90, 0.8); o('broken-furniture', 29.4, 21.9, 20); o('rats', 29.6, 19.4, 0, 0.8);
  // Towers, the bridge and the bank.
  for (const [x, y] of [[3.7, 2.7], [36.3, 2.7], [3.7, 25.3], [36.3, 25.3]]) o('pointed-tower', x, y, 0, 0.8);
  o('gargoyle', 17.7, 24.9); o('gargoyle', 22.3, 24.9);
  o('black-carriage', 20, 29.6); o('black-horses', 20, 26.7); o('lamp-post', 17.4, 29.4, 90, 0.9); o('lamp-post', 22.6, 29.4, 270, 0.9);
  for (const x of [12.7, 14.7, 25.3, 27.3]) o('iron-fence', x, 29); o('bent-fence', 10.7, 29); o('iron-fence', 29.3, 29);
  o('twisted-tree', 5, 30, 20, 1.2, 0); o('twisted-tree', 35.4, 30.2, 200, 1.2, 1); o('twisted-tree', 30.7, 30.8, 90, 0.8, 2); o('twisted-tree', 9.4, 30.7, 100, 0.8, 1); o('crows', 13.6, 30.4, 0, 0.9, 0); o('crows', 24.4, 30.4, 30, 1.2, 1); o('wicker-effigy', 26.6, 30.7, 12, 0.7); o('bats', 11.6, 30.9, 10, 0.9);
  for (const [x, y, r] of [[17.8, 13.4, 6], [22.2, 13.4, 6], [18.4, 5.2, 5], [21.6, 5.2, 5], [8.4, 7.4, 6], [31.6, 7.6, 6], [5.8, 16, 4], [27.1, 23.2, 5], [29.3, 16, 4], [13, 23.2, 5]]) b.light(x, y, r, '#ffb060');
  return b.doc;
}
