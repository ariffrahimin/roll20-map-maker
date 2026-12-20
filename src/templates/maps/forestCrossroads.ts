import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;
/** Where the roads cross: the clearing's centre. */
const CX = 14, CY = 10;

export const forestCrossroads: MapTemplate = {
  id: 'forest-crossroads',
  name: 'Forest Crossroads',
  blurb: 'Two roads cross in thick woods: cover, spilled cargo and a campfire. Good for an ambush.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Forest Crossroads', W, H, 'grass')
      .path('dirt-road', [[-1, 10.2], [8, 9.6], [14, 10], [20, 10.6], [29, 10]])
      .path('trail', [[13.6, -1], [14.2, 5], [14, 10], [13.4, 15], [14.4, 21]])
      // Thick woods in the four corners, leaving the roads and a clearing at the crossing.
      .scatter(
        [['tree', true], ['bush', false], ['rock', false]],
        (x, y) => Math.hypot(x - CX, y - CY) > 6 && Math.abs(y - 10.1) > 2 && Math.abs(x - 14) > 1.6,
        { preset: 'forest' },
      )
      .obj('statue', 16.2, 8)
      // A cart's cargo spilled by the road.
      .obj('crate', 6.8, 12.2, 25, 1, 0).obj('crate', 8, 12.6, -10, 1, 1).obj('barrel', 9.2, 12.1, 0, 1, 0)
      .obj('barrel', 7.6, 13.4, 0, 1, 1).obj('crate', 9.6, 10.6, 40, 1, 1)
      // Cover round the clearing.
      .obj('rock', 10.8, 7.2, 0, 1, 0).obj('rock', 17.4, 7.4, 40, 1, 1).obj('rock', 10.6, 14.2, 10, 0.9, 1)
      .obj('bush', 9.6, 7.8).obj('bush', 19.2, 8.2).obj('bush', 11.6, 15)
      .obj('campfire', 18, 13.2).obj('rock', 16.9, 13.9, 0, 0.6, 0).obj('rock', 19.1, 12.6, 30, 0.6, 1)
      .light(18, 13.2, 4, '#ffb070')
      .doc,
};
