import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 32, H = 22;

export const greywatchKeep: MapTemplate = {
  id: 'greywatch-keep',
  name: 'Greywatch Keep',
  blurb: 'A walled keep: battlements, four towers, a gatehouse and a flat-roofed hall.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('Greywatch Keep', W, H, 'grass')
      .paint(6, 4, 26, 18, 'cobblestone')
      .path('dirt-road', [[16, 23], [16.4, 20.5], [16, 18]])
      .wall([[9, 4], [23, 4]], 'battlement', 'thick')
      .wall([[6, 7], [6, 15]], 'battlement', 'thick')
      .wall([[26, 7], [26, 15]], 'battlement', 'thick')
      // Up to the gatehouse's paint, which begins a little inside its square.
      .wall([[9, 18], [12.05, 18]], 'battlement', 'thick')
      .wall([[19.95, 18], [23, 18]], 'battlement', 'thick')
      .obj('round-tower', 6, 4).obj('round-tower', 26, 4)
      .obj('square-tower', 6, 18).obj('square-tower', 26, 18)
      .obj('gatehouse', 16, 18.6)
      .room(10, 6, 19, 10, { floor: 'flagstone', style: 'masonry', thickness: 'thick', roof: 'flat' })
      .opening('door', 14.5, 11)
      .room(21, 11, 24, 14, { floor: 'wood-planks', style: 'wood', roof: 'wood' })
      .opening('door', 21, 12.5)
      .obj('well', 9, 13.5).obj('statue', 16, 13.2)
      .obj('crate', 8.2, 15.6, 0, 1, 0).obj('crate', 9.2, 15.9, 15, 1, 1).obj('barrel', 8.1, 16.6, 0, 1, 0)
      .obj('barrel', 20.4, 15.8, 0, 1, 1).obj('torch-stand', 13.6, 16.6).obj('torch-stand', 18.4, 16.6)
      .scatter(
        [['tree', true], ['bush', false], ['rock', false]],
        (x, y) => x < 2.6 || x > 29.4 || (y < 1.1 && x > 9.5 && x < 22.5) || (y > 20 && (x < 11 || x > 21)),
        { preset: 'forest' },
      )
      .doc,
};
