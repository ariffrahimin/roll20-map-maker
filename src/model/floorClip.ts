import { paintGround, setGroundSlot } from './commands';
import { GAP, floorSlotFor, paintSlots } from './floorSlot';
import type { Command } from './history';
import { baseLayer, paintLayers, type Refusal } from './layers';
import { maskSize, readGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import { putGrid, type Placement } from './placement';
import type { Square } from './squares';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type AssetId, type MapDoc, type PaintLayer } from './types';

export { GAP };

/** What a gap becomes where there can be none: what versions before floors show there. */
const ROCK: AssetId = 'starter:solid-rock';

/** A floor lifted off a map: which textures it has, and how much of each at every mask pixel. */
export interface FloorClip {
  /** In squares. */
  w: number;
  h: number;
  /** One per texture, in the order found from the bottom layer up; GAP for where the floor was open. */
  textures: AssetId[];
  /** Per texture its weights, (w * 16) x (h * 16); at each mask pixel of a copied square they sum to 255. */
  weights: Uint8ClampedArray[];
}

const PX = MASK_PX_PER_SQUARE;

/** Calls `f` with the start of each row of mask pixels of each square: on the map, and in a clip that starts at `at`. */
function eachRow(mapWidth: number, clipWidth: number, squares: Square[], at: Square, f: (onMap: number, inClip: number) => void): void {
  for (const s of squares) {
    for (let y = 0; y < PX; y++) f((s.y * PX + y) * mapWidth + s.x * PX, ((s.y - at.y) * PX + y) * clipWidth + (s.x - at.x) * PX);
  }
}

/**
 * The ground of `squares` as it looks: the visible paint layers over one another, as one floor. The
 * base counts even when it is hidden, so a floor has no holes. `at` is the clip's top-left square.
 */
export function copyFloor(doc: MapDoc, squares: Square[], at: Square, size: { w: number; h: number }): FloorClip {
  const mw = maskSize(doc).w, cw = size.w * PX, n = cw * size.h * PX, base = baseLayer(doc);
  const looks = new Map<AssetId, Float32Array>();
  for (const layer of paintLayers(doc)) {
    const g = layer.ground;
    if (!g || (layer !== base && layer.hidden)) continue;
    if (layer !== base) {
      // What is below shows only as far as this layer leaves it uncovered.
      eachRow(mw, cw, squares, at, (m, c) => {
        for (let x = 0; x < PX; x++) {
          let cover = 0;
          for (let k = 0; k < GROUND_SLOTS; k++) cover += g.weights[k >> 2][(m + x) * 4 + (k & 3)];
          if (cover) for (const look of looks.values()) look[c + x] *= Math.max(0, 255 - cover) / 255;
        }
      });
    }
    paintSlots(doc, g).forEach((asset, k) => {
      if (!asset) return;
      const weights = g.weights[k >> 2], ch = k & 3;
      let look = looks.get(asset);
      eachRow(mw, cw, squares, at, (m, c) => {
        for (let x = 0; x < PX; x++) {
          const w = weights[(m + x) * 4 + ch];
          if (!w) continue;
          if (!look) looks.set(asset, (look = new Float32Array(n)));
          look[c + x] += w;
        }
      });
    });
  }
  // Whole numbers that still sum to 255: what rounding leaves over goes to the heaviest texture.
  const found = [...looks].map(([asset, look]) => ({ asset, look, out: new Uint8ClampedArray(n), used: false }));
  eachRow(mw, cw, squares, at, (_m, c) => {
    for (let i = c; i < c + PX; i++) {
      let top = found[0], sum = 0;
      for (const f of found) {
        f.out[i] = Math.round(f.look[i]);
        sum += f.out[i];
        if (f.look[i] > top.look[i]) top = f;
      }
      top.out[i] += 255 - sum;
      for (const f of found) if (f.out[i]) f.used = true;
    }
  });
  const kept = found.filter((f) => f.used);
  return { ...size, textures: kept.map((f) => f.asset), weights: kept.map((f) => f.out) };
}

/** The floor turned as `p` says: its shape turns, its textures stay the ones they are. */
export function putFloor(p: Placement, f: FloorClip): FloorClip {
  const [w, h] = p.quarters % 2 ? [f.h, f.w] : [f.w, f.h];
  return { w, h, textures: [...f.textures], weights: f.weights.map((g) => putGrid(p, g, f.w * PX, f.h * PX)) };
}

/** The floor with `to` in place of the textures `gone`. */
export function swapTextures(f: FloorClip, gone: ReadonlySet<AssetId>, to: AssetId): FloorClip {
  if (!f.textures.some((t) => gone.has(t))) return f;
  const textures: AssetId[] = [], weights: Uint8ClampedArray[] = [];
  f.textures.forEach((t, k) => {
    const now = gone.has(t) ? to : t, i = textures.indexOf(now);
    if (i < 0) {
      textures.push(now);
      weights.push(f.weights[k].slice());
    } else f.weights[k].forEach((w, at) => { weights[i][at] += w; });
  });
  return { ...f, textures, weights };
}

/** A lifted floor to paint on `squares`, moved so that its top-left is `at`. */
export interface FloorToPaint { floor: FloorClip; squares: Square[]; at: Square }

/**
 * Commands that paint the floors on `layer` in one go, and the mask area they touch. A notice instead when the layer
 * has no free place for one of the textures. A gap stays one only on the ground of an open floor.
 */
export function pasteFloor(doc: MapDoc, floors: FloorToPaint[], layer: PaintLayer): { commands: Command[]; rect: GroundRect } | Refusal {
  const slots = (layer.ground && paintSlots(doc, layer.ground).slice()) ?? new Array<AssetId | null>(GROUND_SLOTS).fill(null);
  const gaps = slots[0] === GAP, commands: Command[] = [], painted: (FloorToPaint & { places: number[] })[] = [];
  for (const f of floors) {
    const floor = gaps ? f.floor : swapTextures(f.floor, new Set([GAP]), ROCK), places: number[] = [];
    for (const asset of floor.textures) {
      const to = floorSlotFor(doc, asset, { slots });
      if (!to) return { notice: `There is no room on ${layer.name} for the textures of this floor` };
      if (to.assign) commands.push(setGroundSlot(to.slot, asset, layer.id));
      slots[to.slot] = asset;
      places.push(to.slot);
    }
    painted.push({ ...f, floor, places });
  }
  const x = Math.min(...floors.map((f) => f.at.x)), y = Math.min(...floors.map((f) => f.at.y));
  const right = Math.max(...floors.map((f) => f.at.x + f.floor.w)), bottom = Math.max(...floors.map((f) => f.at.y + f.floor.h));
  const rect: GroundRect = { mx: x * PX, my: y * PX, w: (right - x) * PX, h: (bottom - y) * PX };
  const blank = (): GroundPatch => [new Uint8ClampedArray(rect.w * rect.h * 4), new Uint8ClampedArray(rect.w * rect.h * 4)];
  const before = layer.ground ? readGroundRect(doc, rect, layer.ground) : blank();
  const after: GroundPatch = [before[0].slice(), before[1].slice()], first = rect.my * rect.w + rect.mx;
  for (const { floor, squares, at, places } of painted) {
    eachRow(rect.w, floor.w * PX, squares, at, (onMap, c) => {
      const to = onMap - first;
      after[0].fill(0, to * 4, (to + PX) * 4);
      after[1].fill(0, to * 4, (to + PX) * 4);
      floor.weights.forEach((weights, t) => {
        const map = after[places[t] >> 2], ch = places[t] & 3;
        for (let i = 0; i < PX; i++) map[(to + i) * 4 + ch] = weights[c + i];
      });
    });
  }
  commands.push(paintGround(rect, before, after, layer.id));
  return { commands, rect };
}
