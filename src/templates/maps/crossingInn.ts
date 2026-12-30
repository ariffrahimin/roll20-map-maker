import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';
import type { MapDoc } from '../../model/types';

const W = 24, H = 16;

/** Three bedrooms on a landing, over the taproom. The yard and the roof of the back room show around it. */
const upperFloor = (): MapDoc => new MapBuilder('The Crossing Inn, upper floor', W, H, 'solid-rock')
  .room(9, 7, 16, 12, { floor: 'wood-planks', style: 'masonry' })
  .wall([[9, 10], [17, 10]], 'wood', 'thin').wall([[12, 7], [12, 10]], 'wood', 'thin').wall([[15, 7], [15, 10]], 'wood', 'thin')
  .opening('window', 10.5, 7).opening('window', 13.5, 7).opening('window', 16, 7).opening('window', 13, 13)
  .opening('door', 10.5, 10).opening('door', 13.5, 10).opening('door', 16, 10)
  .obj('large-rug', 13.8, 11.4)
  .obj('stairs-down', 10, 12, 180)
  .obj('bed', 9.8, 8.3).obj('chest', 11.3, 8.6)
  .obj('bed', 12.8, 8.3).obj('wardrobe', 14.3, 7.6)
  .obj('bed', 15.6, 8.3).obj('stool', 16.5, 8.5, 0, 0.8)
  .obj('armchair', 16.2, 11.6, 90).obj('bookshelf', 15.2, 12.6, 180)
  .light(12.6, 11.4, 4).light(10.7, 8.4, 2.5).light(13.7, 8.6, 2.5)
  .doc;

/** A store room under the back room, and the way the smugglers came. */
const cellar = (): MapDoc => new MapBuilder('The Crossing Inn, cellar', W, H, 'cave-rock')
  .fillRock()
  .room(15, 8, 20, 12, { floor: 'flagstone', style: 'rough' })
  .cave([[15, 10], [12, 9.6], [9, 6.5], [6, 6], [4, 3.4]], 1.8)
  .opening('opening', 15, 10)
  .obj('stairs-up', 18.4, 10.6, 0, 0.5)
  .obj('keg-rack', 16.4, 8.7).obj('barrel', 19.4, 8.6, 0, 1, 1).obj('barrel', 20.3, 8.6, 0, 1, 0)
  .obj('crate', 19.3, 12.4, 12, 1, 0).obj('crate', 20.3, 12.3, 0, 1, 1)
  .obj('mushrooms', 10.5, 8.3, 0, 0.7, 0).obj('crystals', 5.6, 5.6, 0, 1, 0)
  .light(17.4, 10, 4.5).light(5.6, 5.6, 3, '#a8c8ff')
  .doc;

export const crossingInn: MapTemplate = {
  id: 'crossing-inn',
  name: 'The Crossing Inn',
  blurb: 'An inn with bedrooms upstairs and a cellar, by a river, a forest and a road.',
  width: W,
  height: H,
  build: () => {
    const b = new MapBuilder('The Crossing Inn', W, H, 'grass')
      .room(9, 7, 16, 12, { floor: 'flagstone', style: 'masonry' })
      .room(17, 8, 20, 12, { floor: 'wood-planks', style: 'wood', roof: 'wood' }).hideRoofs()
      .opening('window', 12.5, 7).opening('door', 17, 10.5).opening('door', 13, 13).opening('window', 19.5, 8);
    for (const [x, y] of [[11.5, 9], [14.5, 9]]) {
      b.obj('table', x, y);
      for (const dx of [-0.5, 0.5]) b.obj('chair', x + dx, y - 0.95, 0, 0.8).obj('chair', x + dx, y + 0.95, 180, 0.8);
    }
    return b
      .obj('table', 12, 11.8).obj('chair', 13.4, 11.8, 90, 0.8)
      .obj('stairs-up', 10, 12).obj('bookshelf', 16.2, 11.6, 90).obj('torch-stand', 9.7, 7.7)
      .obj('trapdoor', 18.4, 10.6).obj('bed', 19.9, 9.4).obj('chest', 18, 12.4).obj('crate', 20.3, 12.4, 0, 1, 0)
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
  others: () => ({ above: [upperFloor()], below: [cellar()] }),
};
