import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 26, H = 18;
/** How far (x, y) is from the middle of the rise of dry ground: 1 at its slightly wavy edge. */
const rise = (x: number, y: number) =>
  Math.hypot((x - 13) / 6.5, (y - 9) / 4.5) * (1 + 0.07 * Math.sin(6 * Math.atan2(y - 9, x - 13) + 1));

export const bogHut: MapTemplate = {
  id: 'bog-hut',
  name: 'Bog Hut',
  blurb: 'A timber hut on a rise of dry ground in a misty bog.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Bog Hut', W, H, 'mud')
      .paintSoft('grass', (x, y) => Math.max(0, Math.min(1, (1 - rise(x, y)) / 0.2)))
      .path('stream', [[-1, 3], [6, 4.5], [12, 2.6], [19, 3.8], [27, 2.4]])
      .path('stream', [[19.5, 19], [20.5, 14], [23, 10.5], [27, 9]])
      .path('trail', [[-1, 13.5], [5, 12.8], [9, 13.2], [13.5, 11.2]])
      .room(11, 6, 15, 10, { floor: 'wood-planks', style: 'wood', roof: 'thatch' })
      .opening('door', 13.5, 11)
      .opening('window', 16, 8.5)
      .obj('bed', 11.7, 7).obj('table', 14.4, 9.4).obj('chest', 15.4, 6.6)
      .light(13.5, 8.5, 3)
      .obj('barrel', 16.8, 11.4, 0, 1, 0).obj('barrel', 17.5, 10.6, 0, 1, 1).obj('crate', 10.2, 11, 15, 1, 0)
      .obj('campfire', 8.8, 8.4).obj('rock', 8, 9.2, 0, 0.6, 0)
      .light(8.8, 8.4, 4, '#ffb070')
      .obj('rock', 4, 8, 20, 0.8, 1).obj('rock', 22, 15.5, 0, 0.9, 0)
      // Reeds: bushes across the bog, off the rise and the trail.
      .scatter([['bush', true], ['rock', false]], (x, y) => rise(x, y) > 1.15 && !(x < 14 && Math.abs(y - 13) < 1.2), {
        density: 0.45, seed: 9,
      })
      .doc,
};
