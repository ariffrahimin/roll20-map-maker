import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 32, H = 22;

export const millbrook: MapTemplate = {
  id: 'millbrook',
  name: 'Millbrook',
  blurb: 'A village on a river: tavern, barn, windmill, cottages and two roofed houses.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Millbrook', W, H, 'grass')
      .path('river', [[-1, 2.6], [8, 3.8], [16, 2.4], [24, 3.6], [33, 2.6]])
      .path('cobblestone-road', [[-1, 12.4], [9, 12.9], [20, 12.2], [33, 12.6]])
      .path('trail', [[16.5, 12.6], [17.2, 16], [16.4, 22.5]])
      .obj('house', 5.5, 8.2, 90)
      .room(11, 6, 15, 10, { floor: 'wood-planks', style: 'wood', roof: 'thatch' })
      .opening('door', 13.5, 11)
      .obj('cottage', 19.5, 8.4)
      .room(23, 6, 26, 9, { floor: 'flagstone', style: 'masonry', roof: 'slate' })
      .opening('door', 24.5, 10)
      .obj('well', 21.9, 10.6)
      .obj('tavern', 8.5, 17.8, 90)
      .obj('barn', 22.2, 17.7, 90)
      .obj('windmill', 29.2, 18.2).obj('windmill-sails', 29.2, 18.2)
      .obj('crate', 14.8, 15.2, 0, 1, 0).obj('barrel', 15.1, 16.2, 0, 1, 0).obj('barrel', 14.6, 17.1, 0, 1, 1)
      .obj('crate', 26.4, 14.9, 20, 1, 1)
      .scatter([['tree', true], ['bush', false], ['rock', false]], (x, y) => (x > 28.2 && y > 4.8 && y < 11.2) || (x < 2.2 && y > 14), { preset: 'forest' })
      .scatter([['bush', true], ['rock', false]], (x, y) => y > 4.6 && y < 5.6 && x < 10, { density: 0.5, seed: 3 })
      .doc,
};
