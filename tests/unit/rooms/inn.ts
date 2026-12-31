import { MapBuilder } from '../../../src/templates/builder';
import type { MapDoc } from '../../../src/model/types';
import { house } from '../model/items';

/** A house as it is saved: its ground floor, its upper floor and its cellar, each a map of its own size. */
export function inn(): MapDoc[] {
  const up = new MapBuilder('H, upper floor', 12, 10, 'wood-planks').room(2, 2, 6, 6).doc, cellar = new MapBuilder('H, cellar', 9, 9, 'flagstone').room(1, 1, 4, 4).doc;
  return [
    { ...house(), floor: { building: 'b', level: 0 } },
    { ...up, origin: { x: 1, y: 0 }, floor: { building: 'b', level: 1, open: true } },
    { ...cellar, origin: { x: -2, y: 3 }, floor: { building: 'b', level: -1 } },
  ];
}
