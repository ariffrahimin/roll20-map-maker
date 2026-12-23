import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 28, H = 20;
const hall = { floor: 'crypt-floor', style: 'masonry', thickness: 'thick' } as const;
const dug = { floor: 'crypt-floor', style: 'rough', thickness: 'thick' } as const;
const CLOSED = 0, OPEN = 1;
const ROUND = 0, SQUARE = 1;

/**
 * An entry hall with two ways on: north through the trapped corridor, or east past the side tombs.
 * Both end at the burial chamber.
 */
export const sunkenCrypt: MapTemplate = {
  id: 'sunken-crypt',
  name: 'The Sunken Crypt',
  blurb: 'Old tombs under the hill, with a trapped corridor, side tombs and a burial chamber.',
  width: W,
  height: H,
  build: () =>
    new MapBuilder('The Sunken Crypt', W, H, 'solid-rock')
      // The trapped corridor and the tomb passage, each bent (the second room joins the first).
      .room(5, 4, 6, 10, dug).room(5, 4, 16, 5, dug)
      .room(10, 13, 22, 14, dug).room(21, 10, 22, 14, dug)
      // Side tombs, the bone room, the robbed tomb, and the stair to a deeper level.
      .room(11, 15, 13, 17, dug).room(15, 15, 17, 17, dug).room(19, 15, 21, 17, dug)
      .room(11, 8, 15, 12, dug)
      .room(2, 6, 4, 8, dug)
      .room(23, 12, 26, 15, dug)
      .room(2, 11, 9, 17, hall)
      .room(17, 2, 26, 9, hall)
      // Double doors on the main way, single ones to the side rooms.
      .opening('door', 5.5, 11).opening('door', 6.5, 11)
      .opening('door', 17, 4.5).opening('door', 17, 5.5)
      .opening('door', 10, 13.5).opening('door', 10, 14.5)
      .opening('door', 21.5, 10).opening('door', 22.5, 10)
      .opening('door', 12.5, 15).opening('door', 16.5, 15).opening('door', 20.5, 15)
      .opening('door', 13.5, 13).opening('door', 5, 7.5).opening('door', 23, 13.5)
      // Entry hall: the stairs lead up and out through the south wall.
      .obj('stairs-up', 6, 16.7, 180)
      .obj('pillar', 3.5, 12.5, 0, 1, ROUND).obj('pillar', 8.5, 12.5, 0, 1, ROUND)
      .obj('pillar', 3.5, 14.5, 0, 1, ROUND).obj('pillar', 8.5, 14.5, 0, 1, ROUND)
      .obj('broken-pillar', 3.4, 16.3, 25)
      .obj('torch-stand', 2.7, 13.5, 0, 0.8).obj('torch-stand', 9.3, 15.9, 0, 0.8)
      .obj('rubble', 2.75, 17.25, 0, 0.8, 1).obj('cobweb', 9.25, 17.25, 180, 0.9)
      // Trapped corridor.
      .obj('pressure-plate', 6, 8.5).obj('pressure-plate', 8.5, 5)
      .obj('spiked-pit', 12, 5, 0, 0.8)
      .obj('bones', 14.4, 5.2, 40, 0.8, 1).obj('cobweb', 5.75, 4.75, 0, 0.9)
      // Side tombs.
      .obj('sarcophagus', 12.5, 16.7, 0, 0.9, CLOSED)
      .obj('sarcophagus', 16.5, 16.7, 0, 0.9, OPEN).obj('bones', 15.8, 15.9, 200, 0.6, 2)
      .obj('sarcophagus', 20.5, 16.7, 0, 0.9, CLOSED).obj('cobweb', 19.75, 17.25, 270, 0.9)
      // Bone room, with a drain.
      .obj('floor-grate', 13.5, 10.5)
      .obj('bones', 11.8, 8.9, 10, 1, 0).obj('bones', 12.8, 9.2, 120, 0.9, 1).obj('bones', 14.9, 8.9, 250, 1, 2)
      .obj('bones', 11.9, 11.6, 320, 0.8, 2).obj('rubble', 15, 11.9, 60, 0.8, 2).obj('cobweb', 15.25, 8.75, 90, 0.9)
      // Robbed tomb.
      .obj('sarcophagus', 3, 7.3, 0, 0.9, OPEN).obj('chest', 4.2, 6.75, 90, 0.8).obj('rubble', 2.65, 8.35, 200, 0.6, 0)
      // The stair down.
      .obj('spiral-stairs', 25, 14).obj('mushrooms', 26.35, 12.65, 0, 0.6, 0).obj('mushrooms', 23.8, 15.4, 90, 0.5, 2)
      .obj('rubble', 21.8, 12, 90, 0.7, 1)
      // Burial chamber.
      .obj('altar', 22, 3.4)
      .obj('brazier', 20, 3.4).obj('brazier', 24, 3.4)
      .obj('pillar', 19.5, 5.5, 0, 1, SQUARE).obj('pillar', 24.5, 5.5, 0, 1, SQUARE)
      .obj('pillar', 19.5, 8.5, 0, 1, SQUARE).obj('pillar', 24.5, 8.5, 0, 1, SQUARE)
      .obj('sarcophagus', 22, 6.3, 0, 1.3, CLOSED)
      .obj('chest', 26, 3, 90, 0.9).obj('cobweb', 17.75, 2.75, 0, 0.9).obj('cobweb', 26.25, 9.25, 180, 0.9)
      .light(20, 3.4, 5, '#ffb070').light(24, 3.4, 5, '#ffb070')
      .light(2.7, 13.5, 4.5, '#ffc98a').light(9.3, 15.9, 4.5, '#ffc98a')
      .light(26.35, 12.65, 2.5, '#9fd8c8')
      .scatter([['rubble', true], ['bones', false], ['rock', false]], (x, y) => (y > 13.4 && y < 14.6 && x > 17.8 && x < 20) || (x > 15 && x < 16.6 && y > 4.7 && y < 5.3), {
        density: 0.5, sizeMin: 0.5, sizeMax: 0.7, seed: 23,
      })
      .doc,
};
