import type { MapDoc, Vec2 } from './types';

/** Where the corner the map was made with lies now, in squares. */
export const originOf = (doc: Pick<MapDoc, 'origin'>): Vec2 => doc.origin ?? { x: 0, y: 0 };

/** Sets it, leaving the value out when it is 0, 0, as on every map whose left and top never changed. */
export function putOrigin(doc: Pick<MapDoc, 'origin'>, o: Vec2): void {
  if (o.x || o.y) doc.origin = { x: o.x, y: o.y };
  else delete doc.origin;
}
