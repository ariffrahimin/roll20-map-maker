import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 24, H = 16;

export const crossingInn: MapTemplate = {
  id: 'crossing-inn',
  name: 'The Crossing Inn',
  blurb: 'An inn shown inside, by a river, a forest and a road.',
  width: W,
  height: H,
  build: () => {
    const b = new MapBuilder('The Crossing Inn', W, H, 'grass')
      .room(9, 7, 16, 12, { floor: 'flagstone', style: 'masonry' })
      .room(17, 8, 20, 12, { floor: 'wood-planks', style: 'wood' })
      .opening('window', 12.5, 7).opening('door', 17, 10.5).opening('door', 13, 13).opening('window', 19.5, 8);
    for (const [x, y] of [[11.5, 9], [14.5, 9]]) {
      b.obj('table', x, y);
      for (const dx of [-0.5, 0.5]) b.obj('chair', x + dx, y - 0.95, 0, 0.8).obj('chair', x + dx, y + 0.95, 180, 0.8);
    }
    return b
      .obj('table', 12, 11.8).obj('chair', 10.6, 11.8, 270, 0.8).obj('chair', 13.4, 11.8, 90, 0.8)
      .obj('bookshelf', 16.2, 11.6, 90).obj('barrel', 9.7, 12.4, 0, 1, 0).obj('barrel', 10.6, 12.45, 0, 1, 1).obj('torch-stand', 9.7, 7.7)
      .obj('bed', 19.9, 9.4).obj('chest', 18, 12.4).obj('crate', 20.3, 12.4, 0, 1, 0)
      .obj('torch-stand', 11.7, 13.7).obj('torch-stand', 14.3, 13.7)
      .obj('crate', 22, 10, 15, 1, 1).obj('barrel', 22.2, 11.2, 0, 1, 0).obj('crate', 21.9, 12.2, 0, 1, 0)
      .obj('well', 19.5, 15).obj('campfire', 4, 10.4).obj('statue', 15.5, 5.4)
      .obj('rock', 3, 11.2, 0, 0.7, 0).obj('rock', 5.1, 9.6, 30, 0.6, 1)
      .scatter(
        [['tree', true], ['bush', false], ['rock', false]],
        (x, y) => (x < 7.5 && y > 4.5 && Math.hypot(x - 4, y - 10.4) > 2.3) || (x > 21.5 && y < 6.5),
        { preset: 'forest' },
      )
      .path('river', [[-1, 2.2], [6, 3.6], [12, 2.4], [18, 3.8], [25, 2.8]])
      .path('dirt-road', [[-1, 12.6], [5, 13], [9, 14.6], [13, 13.6]])
      .path('trail', [[13, 13.6], [17, 14.8], [25, 14.2]])
      .light(13, 10, 5).light(19, 10.5, 3).light(4, 10.4, 4, '#ffb070')
      .doc;
  },
};
