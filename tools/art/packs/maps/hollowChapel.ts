import { MapBuilder } from '../../../../src/templates/builder';
import type { MapDoc } from '../../../../src/model/types';

const hv = (name: string) => `pack:haunted-valley:${name}`;

/** A ruined chapel shaped like a cross, a summoning circle where its arms meet, and the graveyard all round it. */
export function hollowChapel(): MapDoc {
  const b = new MapBuilder('The Hollow Chapel', 36, 30, hv('graveyard-ground'));
  const o = (name: string, x: number, y: number, rotation = 0, scale = 1, variant?: number) => b.obj(hv(name), x, y, rotation, scale, variant);
  // The wood closes in at the edges, with a black pond in the lower right.
  b.paintSoft(hv('dead-forest-floor'), (x, y) => 1.5 - Math.min(x, 36 - x, y * 1.1) / 2.2 + 0.35 * Math.sin(x * 1.3) * Math.cos(y * 1.1))
    .paintSoft(hv('marsh-ground'), (x, y) => (1.25 - Math.hypot((x - 30.5) / 5, (y - 18.8) / 3.8)) * 2.2)
    .paintSoft(hv('black-water'), (x, y) => (1 - Math.hypot((x - 30.6) / 3.5, (y - 18.8) / 2.4) + 0.07 * Math.sin(x * 2.1)) * 5)
    .path('cobblestone-road', [[0, 27.8], [9, 27.5], [18, 27.9], [27, 27.5], [36, 27.9]], { width: 2.6 })
    .path('trail', [[18, 22], [17.9, 24], [18.1, 27]], { width: 1.8 });
  b.rooms([[15, 2, 20, 5], [11, 6, 24, 10], [14, 11, 21, 20]], { floor: hv('chapel-tiles'), thickness: 'thick' })
    .room(25, 6, 29, 10, { floor: hv('dark-parquet'), thickness: 'thick' })
    .paint(17, 11, 19, 21, hv('wine-carpet'));
  b.opening('door', 17.5, 21).opening('door', 18.5, 21).opening('door', 25, 8.5);
  for (const y of [13, 16, 19]) b.opening('window', 14, y).opening('window', 22, y);
  b.opening('window', 17.5, 2).opening('window', 18.5, 2).opening('window', 11, 8.5).opening('window', 30, 8.5);
  // Sanctuary and crossing.
  o('dark-altar', 18, 3.7, 0, 1.3); o('candelabra', 16.1, 3.4); o('candelabra', 19.9, 3.4);
  o('summoning-circle', 18, 8.5, 0, 1.25); o('lectern', 15.3, 6.9); o('candle-cluster', 20.9, 6.9, 0, 0.75, 1);
  o('pipe-organ', 13, 7.5); o('velvet-coffin', 22.3, 9.4, 90); o('coffin', 22.8, 7.4, 82, 1, 1); o('candle-cluster', 12, 10.2, 0, 0.7, 0);
  // Nave: benches, some of them broken, under the fallen chandelier.
  for (const y of [12.2, 14, 15.8, 17.6]) { if (y !== 15.8) b.obj('bench', 15.7, y, 0, 1); if (y !== 14) b.obj('bench', 20.3, y, 0, 1); }
  o('fallen-chandelier', 18.4, 14.6, 20); o('broken-furniture', 15.6, 15.9, 12); b.obj('bench', 20.2, 14.3, 24).obj('rubble', 21.4, 19.9, 0, 1, 0);
  o('giant-web', 15.2, 19.4, 15, 0.6); o('rats', 20.6, 19.5, 0, 0.9); o('bats', 13.2, 9.6, 12, 0.7);
  // Vestry.
  o('toppled-bookcase', 27, 7.2, 0, 0.9); o('card-table', 27.9, 9.6); o('high-chair', 29.1, 9.6, 90, 0.8); o('candle-cluster', 25.8, 10.2, 0, 0.6, 0); o('hunters-table', 29.3, 7.6, 90);
  // Graveyard.
  o('mausoleum', 5.4, 6.3); o('grave-lantern', 3.4, 9.6, 0, 0.7); o('grave-lantern', 7.4, 9.6, 0, 0.7); o('dead-wreath', 5.4, 9.5, 0, 0.8);
  const stones: [number, number, number][] = [
    [3.2, 12.2, 0], [5.4, 12.1, 2], [7.7, 12.3, 1], [10.1, 12.2, 0], [3.1, 15.3, 1], [7.8, 15.3, 0], [10.2, 15.2, 2], [3.3, 18.4, 2], [5.5, 18.3, 0], [10.1, 18.4, 1],
    [3.1, 21.3, 0], [7.7, 21.4, 2], [10.2, 21.3, 0], [24.6, 13.3, 1], [27, 13.2, 0], [24.7, 16.4, 0], [24.6, 21.6, 2],
  ];
  stones.forEach(([x, y, v], i) => o('headstone', x, y, ((i * 37) % 13) - 6, 1, v));
  o('stone-cross', 5.4, 15.2, 4); o('stone-cross', 7.8, 18.3, -5); o('stone-cross', 12.3, 15.4, 3); o('stone-cross', 27, 22.8, 6); o('fresh-grave', 12.5, 19); o('open-grave', 5.4, 21.7); o('grave-barrow', 12.6, 22.8, 60); o('coffin-stack', 31.8, 13);
  o('weeping-angel', 15.7, 22.5, 0, 1.15); o('weeping-angel', 20.3, 22.5, 0, 1.15);
  o('boarded-well', 28.4, 3.7, 0, 1.1); o('creeping-vines', 23.6, 4.5, 0, 1, 1); o('creeping-vines', 11.6, 5, 90, 1, 0); o('gnarled-roots', 9.3, 3.8, 40);
  // Fence with its gate, and the road.
  for (const x of [2, 4, 6, 8, 10, 14, 22, 24, 26, 30, 32, 34]) o('iron-fence', x, 25);
  o('bent-fence', 12, 25); o('bent-fence', 28, 25); o('iron-fence', 16, 25); o('iron-fence', 20, 25); o('iron-gate', 18, 25);
  o('black-carriage', 23.6, 27.7, 90); o('black-horses', 26.5, 27.7, 90); o('lamp-post', 14.6, 26.1, 180, 0.9); o('notice-board', 10.4, 26.1, 0, 0.8); o('broken-cart', 4.2, 28, 75, 0.9);
  // The wood.
  o('twisted-tree', 2, 2.2, 0, 1.2, 0); o('twisted-tree', 33.6, 3, 160, 1.3, 1); o('twisted-tree', 33.6, 9.6, 40, 1.1, 2); o('twisted-tree', 34.2, 23, 100, 1.1, 0); o('twisted-tree', 1.4, 24, 220, 0.9, 2); o('twisted-tree', 24.6, 2.6, 80, 1, 0);
  o('hollow-tree', 9.4, 9.6, 0, 0.9); o('thorn-thicket', 32.6, 6.6, 0, 0.9, 0); o('mossy-boulder', 34.2, 15.2, 0, 0.8, 0); o('toadstool-ring', 25.3, 18.9, 0, 0.7);
  o('crows', 9, 16.8, 20, 0.9, 0); o('crows', 22.7, 23.6, 50, 1.2, 1);
  b.obj('reeds', 27.6, 17.6).obj('reeds', 33.4, 20.6, 60).obj('reeds', 29.6, 21.2, 120);
  [[8.4, 2], [12.6, 3], [1.2, 13.7], [1.4, 19.8], [23.6, 12], [23.3, 21.3], [31.6, 1.6], [35, 12.4], [26.2, 24]].forEach(([x, y], i) => o('withered-bush', x, y, i * 40, 1, i % 3));
  for (const [x, y, r] of [[16.1, 3.4, 5], [19.9, 3.4, 5], [18, 8.5, 6], [12, 10.2, 3], [25.8, 10.2, 4], [3.4, 9.6, 4], [7.4, 9.6, 4], [14.6, 26.5, 5]]) b.light(x, y, r, '#ffb060');
  return b.doc;
}
