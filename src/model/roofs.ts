import type { MapDoc, RoomState, Vec2 } from './types';

export type RoofMaterial = 'thatch' | 'slate' | 'wood' | 'flat';

/** In the order the Rooms panel offers them; a material's code is its position + 1 (0 = no roof). */
export const ROOF_MATERIALS: readonly RoofMaterial[] = ['thatch', 'slate', 'wood', 'flat'];
export const ROOF_LABELS: Record<RoofMaterial, string> = { thatch: 'Thatch', slate: 'Slate', wood: 'Wood shingles', flat: 'Flat stone' };

/** How far a roof reaches past its rooms' outline, in squares. */
export const ROOF_OVERHANG = 0.25;

export const roofCode = (m: RoofMaterial | null): number => (m ? ROOF_MATERIALS.indexOf(m) + 1 : 0);
export const roofMaterial = (code: number): RoofMaterial | null => ROOF_MATERIALS[code - 1] ?? null;

/** Touching room squares (sharing a side) with the same roof. `id` is `roof:<smallest square index>`. */
export interface RoofGroup {
  id: string;
  material: RoofMaterial;
  /** Square indices (y * width + x), ascending. */
  squares: number[];
}

/** The map's roofs, ordered by their smallest square. */
export function roofGroups(doc: Pick<MapDoc, 'width' | 'height' | 'rooms'>): RoofGroup[] {
  const roofs = doc.rooms?.roofs;
  if (!roofs) return [];
  const { width: w, height: h } = doc;
  const seen = new Uint8Array(w * h);
  const out: RoofGroup[] = [];
  for (let start = 0; start < roofs.length; start++) {
    const code = roofs[start];
    if (!code || seen[start]) continue;
    const squares: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      squares.push(i);
      const x = i % w, y = (i - x) / w;
      const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const n of next) if (n >= 0 && !seen[n] && roofs[n] === code) { seen[n] = 1; stack.push(n); }
    }
    squares.sort((a, b) => a - b);
    out.push({ id: `roof:${start}`, material: roofMaterial(code)!, squares });
  }
  return out;
}

export function roofGroupById(doc: Pick<MapDoc, 'width' | 'height' | 'rooms'>, id: string): RoofGroup | null {
  const m = /^roof:(\d+)$/.exec(id);
  if (!m) return null;
  const start = Number(m[1]);
  return roofGroups(doc).find((g) => g.id === id && g.squares[0] === start) ?? null;
}

/** The roof covering `p`: its squares, grown by the overhang (a square reach, so corners stay square). */
export function roofAt(doc: Pick<MapDoc, 'width' | 'height' | 'rooms'>, p: Vec2): RoofGroup | null {
  const roofs = doc.rooms?.roofs;
  if (!roofs) return null;
  const { width: w, height: h } = doc;
  const r = ROOF_OVERHANG;
  const x0 = Math.max(0, Math.floor(p.x - r - 1)), x1 = Math.min(w - 1, Math.floor(p.x + r));
  const y0 = Math.max(0, Math.floor(p.y - r - 1)), y1 = Math.min(h - 1, Math.floor(p.y + r));
  let hit = -1;
  for (let y = y0; y <= y1 && hit < 0; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (!roofs[i]) continue;
      if (p.x >= x - r && p.x <= x + 1 + r && p.y >= y - r && p.y <= y + 1 + r) { hit = i; break; }
    }
  }
  if (hit < 0) return null;
  return roofGroups(doc).find((g) => g.squares.includes(hit)) ?? null;
}

/** `rooms` with every square of `squares` set to roof code `code`; `roofs` is dropped when nothing has a roof. */
export function withRoofs(rooms: RoomState, squares: number[], code: number): RoomState {
  const roofs = rooms.roofs ? rooms.roofs.slice() : new Uint8Array(rooms.ids.length);
  for (const i of squares) roofs[i] = code;
  const { roofs: _old, ...rest } = rooms;
  return roofs.some((c) => c !== 0) ? { ...rest, roofs } : rest;
}
