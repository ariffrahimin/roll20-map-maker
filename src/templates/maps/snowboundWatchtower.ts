import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 24, H = 24;

export const snowboundWatchtower: MapTemplate = {
  id: 'snowbound-watchtower',
  name: 'Snowbound Watchtower',
  blurb: 'A lone tower and a hut in the snow, by a cold stream.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Snowbound Watchtower', W, H, 'snow')
      .path('stream', [[-1, 15], [6, 16.5], [12, 15.6], [18, 17.5], [25, 17]])
      .path('trail', [[16.5, 10.2], [13, 11.5], [8, 10.8]])
      .obj('square-tower', 7, 7)
      .room(14, 5, 18, 9, { floor: 'flagstone', style: 'masonry', roof: 'slate' })
      .opening('door', 16.5, 10)
      .obj('bed', 14.6, 6.1).obj('table', 17, 7.6).obj('chair', 17, 8.5, 180, 0.8).obj('chest', 18.4, 5.6)
      .light(16, 7, 3)
      .obj('campfire', 12, 12.8).obj('rock', 11, 13.4, 0, 0.6, 0).obj('rock', 13, 13.5, 30, 0.6, 1)
      .light(12, 12.8, 4, '#ffb070')
      .obj('crate', 19.4, 10.8, 10, 1, 0).obj('crate', 20.4, 11.4, 0, 1, 1).obj('barrel', 19.6, 12)
      .obj('rock', 10.5, 14.4, 0, 0.8, 0).obj('rock', 20.5, 14.6, 20, 1, 1)
      .scatter(
        [['tree', true], ['rock', false]],
        (x, y) => (x < 3 || x > 21 || y < 2.5 || y > 19) && !(y > 13.8 && y < 18.8),
        { preset: 'forest', density: 0.6 },
      )
      .doc,
};
