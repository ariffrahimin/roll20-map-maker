import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 26, H = 16;
const rough = { floor: 'flagstone', style: 'rough', thickness: 'thick' } as const;

export const underHollow: MapTemplate = {
  id: 'under-hollow',
  name: 'The Under-Hollow',
  blurb: 'Stone chambers cut into a cave, with passages, torches and a stream.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('The Under-Hollow', W, H, 'cave-rock')
      .path('stream', [[13, 17], [16, 13.5], [20, 12.8], [27, 14]])
      .room(2, 2, 8, 7, rough)
      // Passages overlap the chamber they leave by one square, so they open into it with no wall.
      .room(8, 4, 14, 5, rough)
      .room(15, 2, 23, 9, rough)
      .room(5, 7, 6, 9, rough)
      .room(3, 10, 9, 13, rough)
      .opening('door', 15, 4.5).opening('door', 5.5, 10)
      .obj('statue', 19, 3.2).obj('chest', 22.2, 8.3).obj('chest', 16, 8.3)
      .obj('torch-stand', 15.7, 2.7).obj('torch-stand', 22.3, 2.7).obj('torch-stand', 2.7, 2.7)
      .obj('table', 5, 4.5).obj('chair', 5, 3.6).obj('bookshelf', 7.5, 3.1, 90).obj('bed', 3, 6.2)
      .obj('barrel', 4, 12.5, 0, 1, 0).obj('barrel', 4.9, 12.6, 0, 1, 1).obj('crate', 8, 12.3, 10, 1, 0).obj('campfire', 6.5, 11.6)
      .light(19, 5.5, 5, '#ffc98a').light(5, 4.5, 4, '#ffc98a').light(6.5, 11.6, 3.5, '#ffb070')
      .scatter([['rock', true]], (x, y) => (x > 9.5 && x < 14 && (y < 3.2 || (y > 7 && y < 10))) || (x > 24 && y < 10), {
        density: 0.55, sizeMin: 0.6, sizeMax: 1.1, seed: 11,
      })
      .doc,
};
