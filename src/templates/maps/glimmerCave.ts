import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;
const CRYSTAL = '#7fe3d6';

/**
 * In from the west, a winding passage opens into a big chamber with a stream across it: a camp on the near
 * bank, and on the far one a dead end and the way down to the crystal cave.
 */
export const glimmerCave: MapTemplate = {
  id: 'glimmer-cave',
  name: 'The Glimmer Cave',
  blurb: 'A winding cave with a stream, a camp on its bank and a side cave full of glowing crystals.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('The Glimmer Cave', W, H, 'solid-rock')
      // The mouth and the passage in.
      .cave([[-1, 15.5], [2.5, 15.3], [5.5, 13.6]], 3.2)
      .cave([[5.5, 13.6], [6.4, 11], [5.6, 8.6], [8, 6.6], [10.5, 7]], 2.6)
      // The big chamber, and the clefts the stream runs in and out by.
      .cave([[12.2, 7.4], [17.2, 8.2]], 8)
      .cave([[14, 11], [18.5, 10.5]], 4.5)
      .cave([[16.8, -1], [16.4, 4]], 2)
      .cave([[15.4, 12], [14.4, 15.5], [15.2, 21]], 2.2)
      // East: a dead end to the north, and the way down to the crystal cave.
      .cave([[20, 6], [23, 4.2], [25, 4.4]], 2.6)
      .cave([[19.5, 10.5], [22.6, 11], [24, 13.5]], 2.2)
      .cave([[21.8, 16], [24.4, 15.4]], 4.6)
      .rock([[18.9, 7.2], [19.4, 7.9]], 1.9)
      .fillRock()
      // Damp ground along the stream, and the pool under the crystals.
      .paintSoft('mud', (x, y) => 0.55 - 0.45 * Math.abs(x - (16.4 - 0.12 * (y - 4) + 0.5 * Math.sin(y * 0.8))))
      .paintSoft('water', (x, y) => 3.2 * (1.08 - Math.hypot((x - 23.7) / 1.5, (y - 16.1) / 1.05)))
      .path('stream', [[16.8, -0.5], [16.6, 2], [16.9, 4.5], [15.9, 7], [16.3, 9.4], [15.4, 12], [14.5, 14.6], [14.6, 17], [15.2, 20.5]], { width: 1.1 })
      // The camp.
      .obj('campfire', 12, 8, 0, 0.9)
      .obj('crate', 10.4, 9.6, 12, 0.85, 0).obj('crate', 11.2, 10.1, 300, 0.7, 1).obj('barrel', 10, 5.4, 0, 0.8, 1)
      .obj('chest', 12.2, 5.4, 5, 0.75).obj('rock', 13.1, 8.9, 40, 0.6, 1).obj('rock', 10.9, 7.4, 200, 0.6, 2).obj('rock', 12.7, 6.9, 100, 0.55, 0)
      // Columns the fight can move around.
      .obj('rock-column', 13.6, 11.2, 20, 0.85).obj('rock-column', 18.1, 11.1, 130, 0.8).obj('rock-column', 13.9, 5, 250, 0.7)
      .obj('stalagmites', 20.1, 5.9, 0, 0.8, 0).obj('stalagmites', 17.9, 5, 70, 0.7, 2).obj('stalagmites', 6.9, 10.9, 10, 0.6, 1).obj('stalagmites', 4.2, 13.9, 0, 0.6, 2)
      .obj('rubble', 5.4, 14.7, 0, 0.7, 0).obj('rubble', 5.5, 8.4, 110, 0.7, 2).obj('rubble', 20.6, 10.2, 220, 0.7, 1)
      // The dead end.
      .obj('bones', 24.9, 4.3, 30, 0.9, 0).obj('bones', 23.8, 4.7, 160, 0.7, 2).obj('cobweb', 25.4, 3.9, 90, 0.8)
      // The crystal cave.
      .obj('crystals', 25.6, 14.9, 0, 1, 0).obj('crystals', 24.7, 14.2, 200, 0.75, 1).obj('crystals', 21.3, 17.1, 40, 0.9, 1).obj('crystals', 21, 15.1, 300, 0.7, 0)
      .obj('mushrooms', 22.3, 14.6, 0, 0.8, 0).obj('mushrooms', 25.5, 16.6, 90, 0.8, 1).obj('mushrooms', 22.3, 17.5, 180, 0.7, 2).obj('mushrooms', 23.4, 12.2, 0, 0.5, 1)
      .light(12, 8, 6, '#ffb870')
      .light(25.6, 14.9, 4.5, CRYSTAL).light(21.3, 17.1, 4, CRYSTAL).light(22.3, 14.6, 2.5, CRYSTAL)
      .light(1, 15.4, 4.5, '#dfe8ff')
      .doc,
};
