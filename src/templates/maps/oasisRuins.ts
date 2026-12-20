import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;
/** The pool's centre, and how far a point is from it in pool-shaped units (1 = the water's edge). */
const PX = 19, PY = 7;
const pool = (x: number, y: number, rx: number, ry: number) => ((x - PX) / rx) ** 2 + ((y - PY) / ry) ** 2;

export const oasisRuins: MapTemplate = {
  id: 'oasis-ruins',
  name: 'Oasis Ruins',
  blurb: 'Broken walls of an old temple beside a desert pool.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Oasis Ruins', W, H, 'sand')
      .paintWhere('grass', (x, y) => pool(x, y, 6, 4.6) < 1)
      .paintWhere('water', (x, y) => pool(x, y, 4.2, 3) < 1)
      .scatter([['bush', true], ['rock', false]], (x, y) => pool(x, y, 6, 4.6) < 1 && pool(x, y, 4.6, 3.4) > 1, { density: 0.7, seed: 5 })
      // The temple: a stone floor and its broken walls.
      .paint(4, 8, 13, 16, 'flagstone')
      .wall([[4, 11], [4, 8], [7, 8]])
      .wall([[9.5, 8], [13, 8], [13, 10]])
      .wall([[13, 12.5], [13, 16], [10, 16]])
      .wall([[7, 16], [4, 16], [4, 14]])
      .obj('statue', 8.5, 12)
      .obj('chest', 12, 9.2)
      .obj('rock', 8.2, 7.6, 0, 0.5, 0).obj('rock', 13.5, 11.3, 30, 0.55, 1).obj('rock', 3.4, 12.6, 0, 0.5, 0).obj('rock', 9, 16.5, 60, 0.45, 1)
      .path('cobblestone-road', [[-1, 18.4], [6, 18.6], [14, 18], [22, 18.6], [29, 18]])
      .obj('campfire', 14.6, 12.6).obj('rock', 15.6, 13.2, 20, 0.6, 0)
      .light(14.6, 12.6, 4, '#ffb070')
      .doc,
};
