import { paintGround } from './commands';
import type { Command } from './history';
import { paintLayers, type Refusal, refusal } from './layers';
import { maskSize, readGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import { gridSteps, moveBy, putSquare, type Placement } from './placement';
import { dominantSlot, type Square } from './squares';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type GroundState, type MapDoc, type PaintLayer } from './types';

const PX = MASK_PX_PER_SQUARE;
/** No texture: an upper paint layer that shows what is below. */
const EMPTY = -1;
const STAY = moveBy({ x: 0, y: 0 });

/** A visible paint layer, with the slots (or EMPTY) that lie beside the squares, and the one there is most of. */
type Around = { layer: PaintLayer; slots: number[]; look: number };

/** Index of the first weight of row `y` (0 to PX) of mask pixels of a square, in a mask this wide. */
const rowAt = (maskWidth: number, s: Square, y: number): number => ((s.y * PX + y) * maskWidth + s.x * PX) * 4;

/**
 * Moves the paint of `squares` (each once, on the map before and after) as `p` says, on every visible layer
 * that shows in them, and those from a floor hidden under it up. The paint in a square turns with it, but
 * textures run as they do everywhere on the map. Each layer keeps its own paint, so no texture needs a free
 * place. The squares left behind get what lies around them. `ground` is what is painted.
 */
export function placeFloor(doc: MapDoc, squares: Square[], p: Placement): { commands: Command[]; ground: { rect: GroundRect; layer: string }[] } | Refusal {
  const to = squares.map((s) => putSquare(p, s));
  const beside = outside(doc, squares);
  const layers = paintLayers(doc).filter((l) => !l.hidden).map((layer) => around(doc, layer, beside));
  const from = lowestFloor(doc, layers, squares, lowestShown(doc, layers, squares));

  const old = rectOf(squares), next = rectOf(to);
  const rects = overlap(old, next) ? [rectOf([...squares, ...to])] : [old, next];
  const commands: Command[] = [], ground: { rect: GroundRect; layer: string }[] = [];
  for (const { layer, look } of layers.slice(from)) {
    if (!layer.ground) continue;
    const patches = rects.map((rect) => ({ rect, before: readGroundRect(doc, rect, layer.ground), after: patchOf(doc, layer.ground!, rect, squares, to, p, look) }))
      .filter((x) => x.before.some((map, m) => !sameBytes(map, x.after[m])));
    // A locked layer that would stay as it is isn't in the way.
    if (patches.length && layer.locked) return refusal(layer)!;
    for (const x of patches) {
      commands.push(paintGround(x.rect, x.before, x.after, layer.id));
      ground.push({ rect: x.rect, layer: layer.id });
    }
  }
  return { commands, ground };
}

/** Gives the squares what lies around them on every visible layer, as those have it that `placeFloor` leaves: on an open floor they are open again. */
export function clearFloor(doc: MapDoc, squares: Square[]): Command[] | Refusal {
  const beside = outside(doc, squares), rect = rectOf(squares), commands: Command[] = [];
  for (const layer of paintLayers(doc)) {
    if (layer.hidden || !layer.ground) continue;
    const before = readGroundRect(doc, rect, layer.ground), after = patchOf(doc, layer.ground, rect, squares, [], STAY, around(doc, layer, beside).look);
    if (before.every((map, m) => sameBytes(map, after[m]))) continue;
    if (layer.locked) return refusal(layer)!;
    commands.push(paintGround(rect, before, after, layer.id));
  }
  return commands;
}

/** The squares that touch the outside of `squares`, once for each side. Squares of rooms only when there are no others. */
function outside(doc: MapDoc, squares: Square[]): Square[] {
  const { width: w, height: h } = doc, inside = new Uint8Array(w * h), rooms: Square[] = [], open: Square[] = [];
  for (const s of squares) inside[s.y * w + s.x] = 1;
  for (const { x, y } of squares) {
    for (const n of [{ x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }, { x: x - 1, y }]) {
      if (n.x < 0 || n.y < 0 || n.x >= w || n.y >= h || inside[n.y * w + n.x]) continue;
      (doc.rooms?.ids[n.y * w + n.x] ? rooms : open).push(n);
    }
  }
  return open.length ? open : rooms;
}

/** What the layer has in the squares `beside`; `look` is the most frequent (ties: empty, then the lowest slot). */
function around(doc: MapDoc, layer: PaintLayer, beside: Square[]): Around {
  const g = layer.ground;
  if (!g) return { layer, slots: [EMPTY], look: EMPTY };
  const count = new Array<number>(GROUND_SLOTS + 1).fill(0);
  for (const s of beside) count[dominantSlot(doc, s, g) + 1]++;
  if (!beside.length) count[layer === doc.layers[0] ? g.slots.findIndex((s) => s !== null) + 1 : 0] = 1;
  return { layer, slots: count.flatMap((n, i) => (n ? [i - 1] : [])), look: count.indexOf(Math.max(...count)) - 1 };
}

/**
 * Index of the lowest layer to take along, where `shown` is the lowest that shows. One that is hidden under
 * the floors above it goes only when it has a floor of its own: a square whose main texture lies nowhere
 * beside the rooms. A shore or a path that runs on under the house stays.
 */
function lowestFloor(doc: MapDoc, layers: Around[], squares: Square[], shown: number): number {
  const i = layers.slice(0, shown).findIndex((l) => hasOwn(doc, l, squares));
  return i < 0 ? shown : i;
}

/** Whether one of the squares has a main texture that the layer has nowhere beside them. */
const hasOwn = (doc: MapDoc, { layer: { ground: g }, slots }: Around, squares: Square[]): boolean => !!g && squares.some((s) => !slots.includes(dominantSlot(doc, s, g)));

/** The hidden layers with paint of their own in `squares`, which `placeFloor` leaves behind. An open square is no paint. */
export function hiddenFloors(doc: MapDoc, squares: Square[]): PaintLayer[] {
  const hidden = paintLayers(doc).filter((l) => l.hidden && l.ground);
  if (!hidden.length) return [];
  const beside = outside(doc, squares);
  return hidden.filter((layer) => { const l = around(doc, layer, beside); return hasOwn(doc, { ...l, slots: [EMPTY, ...l.slots] }, squares); });
}

/** Index of the highest layer that, with those above it, covers the squares fully: nothing below it shows. 0 when none does. */
function lowestShown(doc: MapDoc, layers: Around[], squares: Square[]): number {
  // With the base alone there is nothing to find out.
  if (!layers.slice(1).some((l) => l.layer.ground)) return 0;
  const mw = maskSize(doc).w;
  /** Mask pixels, by the index of their first weight, where what is below still shows. */
  let open: number[] = [];
  for (const s of squares) for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) open.push(rowAt(mw, s, y) + x * 4);
  for (let i = layers.length - 1; i > 0; i--) {
    const g = layers[i].layer.ground;
    if (!g) continue;
    const [a, b] = g.weights;
    open = open.filter((p) => a[p] + a[p + 1] + a[p + 2] + a[p + 3] + b[p] + b[p + 1] + b[p + 2] + b[p + 3] < 255);
    if (!open.length) return i;
  }
  return 0;
}

/** The area with `look` on the old squares and what those had on the new ones, if there are any. */
function patchOf(doc: MapDoc, g: GroundState, rect: GroundRect, squares: Square[], to: Square[], p: Placement, look: number): GroundPatch {
  const mw = maskSize(doc).w, out = readGroundRect(doc, rect, g);
  const has = (s: Square) => s.x * PX >= rect.mx && s.y * PX >= rect.my && s.x * PX < rect.mx + rect.w && s.y * PX < rect.my + rect.h;
  const turns = p.mirror || p.quarters > 0, { first, right, down } = gridSteps(p, PX, PX, rect.w);
  const inRect = (s: Square): Square => ({ x: s.x - rect.mx / PX, y: s.y - rect.my / PX });
  // Where the squares lie over themselves, what lands covers the look anyway.
  const covered = new Set(to.map((s) => s.y * doc.width + s.x)), left = squares.filter((s) => has(s) && !covered.has(s.y * doc.width + s.x));
  out.forEach((map, m) => {
    for (const s of left) {
      for (let y = 0; y < PX; y++) {
        const at = rowAt(rect.w, inRect(s), y);
        map.fill(0, at, at + PX * 4);
        if (look >> 2 === m) for (let i = at + (look & 3); i < at + PX * 4; i += 4) map[i] = 255;
      }
    }
    squares.forEach((s, k) => {
      if (!to.length || !has(to[k])) return;
      const from = g.weights[m], corner = rowAt(rect.w, inRect(to[k]), 0);
      for (let y = 0; y < PX; y++) {
        let i = rowAt(mw, s, y);
        // Whole rows at a time where nothing turns: much quicker.
        if (!turns) { map.set(from.subarray(i, i + PX * 4), corner + y * rect.w * 4); continue; }
        for (let x = 0, at = corner + (first + y * down) * 4; x < PX; x++, i += 4, at += right * 4) {
          map[at] = from[i]; map[at + 1] = from[i + 1]; map[at + 2] = from[i + 2]; map[at + 3] = from[i + 3];
        }
      }
    });
  });
  return out;
}

/** The mask area around the squares. */
export function rectOf(squares: Square[]): GroundRect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of squares) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + 1); y1 = Math.max(y1, s.y + 1); }
  return { mx: x0 * PX, my: y0 * PX, w: (x1 - x0) * PX, h: (y1 - y0) * PX };
}

const overlap = (a: GroundRect, b: GroundRect): boolean => a.mx < b.mx + b.w && b.mx < a.mx + a.w && a.my < b.my + b.h && b.my < a.my + a.h;

export function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
