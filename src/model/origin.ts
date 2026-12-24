import type { MapDoc, Vec2 } from './types';

/** Where the corner the map was made with lies now, in squares. */
export const originOf = (doc: Pick<MapDoc, 'origin'>): Vec2 => doc.origin ?? { x: 0, y: 0 };

/** The map's size and first corner in one word: while it stays the same, a square's number means the same place. */
export function gridKey(doc: Pick<MapDoc, 'width' | 'height' | 'origin'>): string {
  const o = originOf(doc);
  return `${doc.width}x${doc.height}@${o.x},${o.y}`;
}

/** Sets it, leaving the value out when it is 0, 0, as on every map whose left and top never changed. */
export function putOrigin(doc: Pick<MapDoc, 'origin'>, o: Vec2): void {
  if (o.x || o.y) doc.origin = { x: o.x, y: o.y };
  else delete doc.origin;
}
