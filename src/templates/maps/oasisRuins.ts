import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;
/** The pool's centre. */
const PX = 19, PY = 7;
/** How far (x, y) is from the pool's centre, 1 on an ellipse of radii rx, ry, with a slightly wavy edge. */
const reach = (x: number, y: number, rx: number, ry: number) =>
  Math.hypot((x - PX) / rx, (y - PY) / ry) * (1 + 0.06 * Math.sin(5 * Math.atan2(y - PY, x - PX)));
/** 1 inside, fading to 0 over the last part of the radius. */
const soft = (r: number, fade = 0.15) => Math.max(0, Math.min(1, (1 - r) / fade));

/** Bites of sand taken out of the temple floor's corners. */
const BITES: [number, number, number][] = [[12.7, 15.6, 1.5], [4.3, 8.3, 1.3], [13.1, 8.8, 1.1], [4, 15.2, 0.9]];

export const oasisRuins: MapTemplate = {
  id: 'oasis-ruins',
  name: 'Oasis Ruins',
  blurb: 'Broken walls of an old temple beside a desert pool.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Oasis Ruins', W, H, 'sand')
      .paintSoft('grass', (x, y) => soft(reach(x, y, 6.4, 4.8), 0.25))
      .paintSoft('water', (x, y) => soft(reach(x, y, 4.2, 3), 0.12))
      .scatter([['bush', true], ['rock', false]], (x, y) => reach(x, y, 6.4, 4.8) < 0.9 && reach(x, y, 4.2, 3) > 1.15, { density: 0.7, seed: 5 })
      // The temple: a worn stone floor and its broken walls.
      .paint(4, 8, 13, 16, 'flagstone')
      .paintSoft('sand', (x, y) => Math.max(...BITES.map(([bx, by, r]) => soft(Math.hypot(x - bx, y - by) / r, 0.4))))
      .wall([[4, 12], [4, 8], [6.5, 8]], 'masonry', 'thick')
      .wall([[10, 8], [13, 8], [13, 9.5]], 'masonry', 'thick')
      .wall([[13, 13], [13, 16], [11, 16]], 'masonry', 'thick')
      .wall([[7, 16], [4, 16], [4, 14.5]], 'masonry', 'thick')
      .obj('statue', 8.5, 12)
      .obj('chest', 11.6, 9.4)
      .obj('rock', 7.6, 7.7, 0, 0.55, 0).obj('rock', 8.9, 8.3, 40, 0.45, 1).obj('rock', 13.4, 11.2, 30, 0.55, 1)
      .obj('rock', 3.6, 13.2, 0, 0.5, 0).obj('rock', 9, 16.4, 60, 0.5, 1).obj('rock', 10.1, 15.6, 0, 0.4, 0)
      .path('cobblestone-road', [[-1, 18.4], [6, 18.6], [14, 18], [22, 18.6], [29, 18]])
      .obj('campfire', 14.8, 13.4).obj('rock', 15.8, 14, 20, 0.6, 0)
      .light(14.8, 13.4, 4, '#ffb070')
      .doc,
};
