import { MapBuilder, type Pt } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;

const RIVER: Pt[] = [[15.4, -1], [14.3, 4], [14.7, 9], [14.7, 13], [15.6, 17], [15, 21]];
/** Roughly where the river's middle is at y. */
const riverX = (y: number): number => {
  const i = Math.max(1, RIVER.findIndex((p) => p[1] >= y));
  const [ax, ay] = RIVER[i - 1], [bx, by] = RIVER[i];
  return ax + ((bx - ax) * (y - ay)) / (by - ay);
};
/** The middle of the ring of standing stones. */
const RING = { x: 22, y: 3.7 };

export const alderBridge: MapTemplate = {
  id: 'alder-bridge',
  name: 'Alder Bridge',
  blurb: 'A road crosses a river by an old stone bridge, with a travellers\' camp on the bank.',
  width: W,
  height: H,
  build: () => {
    const b = new MapBuilder('Alder Bridge', W, H, 'grass')
      .path('river', RIVER)
      .path('dirt-road', [[-1, 11.4], [4, 10.8], [8.5, 9.5], [13.2, 9]])
      .path('dirt-road', [[16.2, 9], [20, 9.2], [24, 8.2], [29, 7.6]])
      .path('trail', [[22, 9], [22.2, 10.6], [22, 13]])
      .obj('stone-bridge', 14.7, 9)
      .obj('jetty', 13.2, 14.6);

    // The camp on the west bank, and a wagon on its way to the bridge.
    b.obj('large-tent', 3, 14.9).obj('tent', 5.3, 18.2, 172).obj('tent', 9.9, 17.4, -28)
      .obj('campfire', 7.4, 14.9).obj('fallen-log', 7.4, 13.1, 4).obj('bedroll', 9.4, 14.6, 74).obj('bedroll', 7.2, 16.7, -84)
      .obj('woodpile', 10.6, 12.2, -6).obj('barrel', 1, 17.4, 0, 1, 0).obj('crate', 2, 17.5, 10, 1, 1).obj('crate', 1.4, 18.5, -8, 1, 0)
      .obj('covered-wagon', 5.6, 10.4, 74)
      .obj('rowboat', 15.5, 15.3, 6);

    // The fenced hay field on the east bank, its gate towards the road.
    for (const x of [20, 24]) b.obj('fence', x, 12);
    b.obj('gate', 22, 12);
    for (const x of [20, 22, 24]) b.obj('fence', x, 18);
    for (const y of [13, 15, 17]) b.obj('fence', 19, y, 90).obj('fence', 25, y, 90);
    b.obj('hay-bale', 20.2, 16.7).obj('hay-bale', 21.4, 16.9, 40).obj('hay-bale', 20.6, 15.6, 80).obj('hay-bale', 24, 13.4, 20)
      .obj('cart', 23.4, 15.8, 16)
      .obj('signpost', 18.2, 10.9, 12);

    // A ring of old stones in the north-east, and two graves by a dead tree.
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.3;
      b.obj('standing-stone', RING.x + 2 * Math.cos(a), RING.y + 2 * Math.sin(a), i * 67, 0.85 + 0.1 * (i % 3));
    }
    b.obj('dead-tree', 26.9, 11.3, 30).obj('gravestone', 26, 13.1, -6).obj('gravestone', 27.2, 13.3, 5);

    // Woodcutting at the edge of the pines, and a few plants by hand.
    b.obj('stump', 11.4, 5.5).obj('stump', 9.8, 6.6, 70, 0.9).obj('fallen-log', 11, 3.6, 62)
      .obj('pine', 26.6, 16.4, 20, 1.1, 0).obj('pine', 26.8, 18.9, 80, 0.9, 1).obj('pine', 18, 19, 45, 0.9, 1)
      .obj('bush', 17.9, 6.6, 0, 1, 0).obj('bush', 11.8, 18.9, 40, 0.9, 1).obj('rock', 12.3, 11.1, 0, 0.8, 0).obj('rock', 17.6, 7.3, 50, 0.6, 1)
      .obj('bush', 1.2, 8.9, 90, 0.9, 1).obj('rock', 26.3, 9.6, 20, 0.7, 0).obj('rock', 10.9, 1.2, 10, 1, 0).obj('rock', 4.4, 7.9, 60, 0.7, 1);

    return b
      .scatter(
        [['pine', true], ['bush', false]],
        (x, y) => (y < 7.6 - x * 0.1 && x < 10.2 - Math.abs(y - 2) * 0.4) || (x > 17.6 && y < 6 && Math.hypot(x - RING.x, y - RING.y) > 3.4),
        { density: 1, seed: 3 },
      )
      .scatter(
        [['reeds', false]],
        (x, y) => {
          const off = Math.abs(x - riverX(y)) - 1.5;
          return off > -0.4 && off < 0.6 && Math.abs(y - 9) > 2.4 && Math.abs(y - 14.6) > 1.3;
        },
        { density: 1, sizeMin: 0.7, sizeMax: 1.1, seed: 11 },
      )
      .light(7.4, 14.9, 5, '#ffb070').light(3, 14.9, 3).light(5.6, 10.4, 3)
      .doc;
  },
};
