import type { Square } from './squares';
import { roofCode, type RoofMaterial } from './roofs';
import type { MapDoc, RoomState } from './types';

/** A unit grid edge: 'h' runs from (x,y) to (x+1,y), 'v' from (x,y) to (x,y+1). */
export type Edge = { dir: 'h' | 'v'; x: number; y: number };

export function emptyRooms(doc: MapDoc): RoomState {
  const { width: w, height: h } = doc;
  return { ids: new Uint16Array(w * h), h: new Uint8Array(w * (h + 1)), v: new Uint8Array((w + 1) * h) };
}

/** The doc's rooms, or a fresh empty state. Never modifies `doc`. */
export const roomsOf = (doc: MapDoc): RoomState => doc.rooms ?? emptyRooms(doc);

/**
 * What making (`add`) or erasing room squares does: the new state and the edges whose
 * room-edge flag flipped. Pure; squares outside the map are ignored. Added squares take `roof`
 * (none by default); erased squares lose theirs.
 */
export function planRoomChange(doc: MapDoc, squares: Square[], mode: 'add' | 'erase', roof: RoofMaterial | null = null): { next: RoomState; added: Edge[]; removed: Edge[] } {
  const { width: w, height: h } = doc;
  const old = roomsOf(doc);
  const next: RoomState = { ids: old.ids.slice(), h: old.h.slice(), v: old.v.slice() };

  const inS = new Uint8Array(w * h);
  const list: number[] = [];
  for (const s of squares) {
    if (s.x < 0 || s.y < 0 || s.x >= w || s.y >= h) continue;
    const i = s.y * w + s.x;
    if (!inS[i]) { inS[i] = 1; list.push(i); }
  }

  let newId = 0;
  const merged = new Set<number>();
  if (mode === 'add') {
    for (const i of list) if (old.ids[i]) merged.add(old.ids[i]);
    if (merged.size) newId = Math.min(...merged);
    else { let m = 0; for (let i = 0; i < old.ids.length; i++) if (old.ids[i] > m) m = old.ids[i]; newId = m + 1; }
    for (let i = 0; i < old.ids.length; i++) if (inS[i] || merged.has(old.ids[i])) next.ids[i] = newId;
  } else {
    for (const i of list) next.ids[i] = 0;
  }

  /** Is the edge of square (x,y) facing (dx,dy) a room edge afterwards? */
  const flag = (x: number, y: number, dx: number, dy: number): number => {
    const ox = x + dx, oy = y + dy;
    if (ox < 0 || oy < 0 || ox >= w || oy >= h) return mode === 'add' ? 1 : 0;
    const oi = oy * w + ox;
    if (inS[oi]) return 0;
    if (mode === 'erase') return next.ids[oi] !== 0 ? 1 : 0;
    const oid = old.ids[oi];
    return oid === 0 || !merged.has(oid) ? 1 : 0;
  };

  const code = mode === 'add' ? roofCode(roof) : 0;
  if (old.roofs || code) {
    const roofs = old.roofs ? old.roofs.slice() : new Uint8Array(w * h);
    for (const i of list) roofs[i] = code;
    if (roofs.some((c) => c !== 0)) next.roofs = roofs;
  }

  for (const i of list) {
    const x = i % w, y = (i - x) / w;
    next.h[y * w + x] = flag(x, y, 0, -1);
    next.h[(y + 1) * w + x] = flag(x, y, 0, 1);
    next.v[y * (w + 1) + x] = flag(x, y, -1, 0);
    next.v[y * (w + 1) + x + 1] = flag(x, y, 1, 0);
  }

  const added: Edge[] = [], removed: Edge[] = [];
  const diff = (dir: 'h' | 'v', a: Uint8Array, b: Uint8Array, stride: number) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      const x = i % stride, y = (i - x) / stride;
      (b[i] ? added : removed).push({ dir, x, y });
    }
  };
  diff('h', old.h, next.h, w);
  diff('v', old.v, next.v, w + 1);
  return { next, added, removed };
}
