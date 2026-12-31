import { caveFloorPatch } from '../model/caveFloor';
import { caveShape } from '../model/caveShape';
import { caveWithout, stampCave } from '../model/caves';
import { placeOpening, setCave, setGroundSlot, setRooms, setSegmentKind } from '../model/commands';
import { distToSegment, openingSpan, segmentsOf } from '../model/geometry';
import { hideFromPlayers } from '../model/gmLayer';
import { ensureGround, roofsLayer } from '../model/layers';
import { createMap, getWeight, maskSize, setWeights, writeGroundRect } from '../model/mapDoc';
import { PATH_STYLES } from '../model/pathStyles';
import type { RoofMaterial } from '../model/roofs';
import { planRoomChange } from '../model/rooms';
import { applyEdgeChanges } from '../model/roomWalls';
import { CELLS_PER_SQUARE, emptyMask } from '../model/scatterMask';
import { fillSquares, rectSquares, type Square } from '../model/squares';
import { addTexts } from '../model/textCommands';
import { NEW_NAME, nextNumbers } from '../model/texts';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type MapDoc, type NameLook, type PaintLayer, type PathStyle, type ScatterPreset, type WallKind, type WallStyle, type WallThickness } from '../model/types';
import { floorSlotFor } from '../model/floorSlot';
import { SEGMENT_HIT } from '../editor/tools/wallTool';

export type Pt = [number, number];
type RoomLook = { floor?: string | null; style?: WallStyle; thickness?: WallThickness; roof?: RoofMaterial | null };

/** A bare name is a starter piece; an id with a colon ('pack:haunted-valley:coffin') stays as it is. */
const starter = (name: string) => (name.includes(':') ? name : `starter:${name}`);
const vec = (pts: Pt[]) => pts.map(([x, y]) => ({ x, y }));

/**
 * Builds a map in code with the same model operations the Rooms, Walls, Paths and Scatter tools use.
 * Asset and texture names are bare starter names ('tavern', 'grass'). Ids come from a counter, so the
 * same calls always give the same map.
 */
export class MapBuilder {
  readonly doc: MapDoc;
  private n = 0;

  constructor(name: string, width: number, height: number, base: string) {
    this.doc = createMap({ name, width, height, baseTexture: starter(base) });
  }

  private id(prefix: string): string {
    return `${prefix}${this.n++}`;
  }

  private get base(): PaintLayer {
    return this.doc.layers[0] as PaintLayer;
  }

  /** The base layer's slot holding the texture, assigning an empty one if needed. */
  private slotFor(texture: string): number {
    const asset = starter(texture);
    const ground = ensureGround(this.doc, this.base);
    const f = floorSlotFor(this.doc, asset, ground);
    if (!f) throw new Error(`No free ground slot for ${asset}`);
    if (f.assign) setGroundSlot(f.slot, asset, this.base.id).do(this.doc);
    return f.slot;
  }

  private fill(squares: Square[], texture: string): void {
    fillSquares(this.doc, squares, this.slotFor(texture), ensureGround(this.doc, this.base));
  }

  /** Paints squares x0..x1-1, y0..y1-1 of the base layer solid with a starter texture. */
  paint(x0: number, y0: number, x1: number, y1: number, texture: string): this {
    if (x1 > x0 && y1 > y0) this.fill(rectSquares({ x: x0, y: y0 }, { x: x1 - 1, y: y1 - 1 }), texture);
    return this;
  }

  /** Paints every square whose centre satisfies inside(cx, cy). */
  paintWhere(texture: string, inside: (x: number, y: number) => boolean): this {
    const squares: Square[] = [];
    for (let y = 0; y < this.doc.height; y++) for (let x = 0; x < this.doc.width; x++) if (inside(x + 0.5, y + 0.5)) squares.push({ x, y });
    if (squares.length) this.fill(squares, texture);
    return this;
  }

  /**
   * Blends a texture into the base layer by amount(x, y) (0 to 1, x and y in squares) at each mask pixel's centre,
   * for shapes with soft, round edges such as a pool or a rise of ground.
   */
  paintSoft(texture: string, amount: (x: number, y: number) => number): this {
    const slot = this.slotFor(texture);
    const ground = ensureGround(this.doc, this.base);
    const { w: mw, h: mh } = maskSize(this.doc);
    const weights = new Array<number>(GROUND_SLOTS);
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const a = Math.min(1, amount((mx + 0.5) / MASK_PX_PER_SQUARE, (my + 0.5) / MASK_PX_PER_SQUARE));
        if (!(a > 0)) continue;
        let rest = 0;
        for (let s = 0; s < GROUND_SLOTS; s++) {
          weights[s] = s === slot ? 0 : Math.round(getWeight(this.doc, s, mx, my, ground) * (1 - a));
          rest += weights[s];
        }
        weights[slot] = 255 - rest;
        setWeights(this.doc, mx, my, weights, ground);
      }
    }
    return this;
  }

  /** A room over squares x0..x1, y0..y1 inclusive, exactly as the Rooms tool makes it. */
  room(
    x0: number, y0: number, x1: number, y1: number,
    opts: RoomLook = {},
  ): this {
    return this.rooms([[x0, y0, x1, y1]], opts);
  }

  /** One room made of several rectangles of squares (x0, y0, x1, y1, inclusive), such as a cross. */
  rooms(rects: [number, number, number, number][], opts: RoomLook = {}): this {
    const { floor = 'flagstone', style = 'masonry', thickness = 'standard', roof = null } = opts;
    const all = rects.flatMap(([x0, y0, x1, y1]) => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 }));
    const squares = [...new Map(all.map((s) => [`${s.x},${s.y}`, s])).values()];
    const { next, added, removed } = planRoomChange(this.doc, squares, 'add', roof);
    if (floor) this.fill(squares, floor);
    setRooms(next, applyEdgeChanges(this.doc.walls, added, removed, () => this.id('w'), { style, thickness })).do(this.doc);
    setCave(caveWithout(this.doc, squares)).do(this.doc);
    return this;
  }

  /** Shows the rooms inside; their roofs are there to be switched on. */
  hideRoofs(): this {
    roofsLayer(this.doc).hidden = true;
    return this;
  }

  private brush(points: Pt[], width: number, value: 0 | 1): void {
    const doc = this.doc, mask = doc.cave?.mask.slice() ?? emptyMask(doc), pts = vec(points);
    pts.forEach((p, i) => stampCave(doc, mask, pts[Math.max(0, i - 1)], p, width, value));
    doc.cave = { ...doc.cave, mask };
  }

  /** Digs a cave along the points, as the Rooms tool's Cave brush does. */
  cave(points: Pt[], width: number, floor: string | null = 'cave-rock'): this {
    const doc = this.doc, before = caveShape(doc);
    this.brush(points, width, 1);
    if (!floor) return this;
    const all = { x: 0, y: 0, w: doc.width * CELLS_PER_SQUARE, h: doc.height * CELLS_PER_SQUARE };
    const ground = ensureGround(doc, this.base);
    const p = caveFloorPatch(doc, ground, this.slotFor(floor), before, caveShape(doc), all);
    if (p) writeGroundRect(doc, p.rect, p.after, ground);
    return this;
  }

  /** Fills rock back in along the points, as Alt-dragging the Cave brush does. */
  rock(points: Pt[], width: number): this {
    this.brush(points, width, 0);
    return this;
  }

  /** Rock over everything outside caves and rooms. */
  fillRock(): this {
    this.doc.cave = { mask: this.doc.cave?.mask ?? emptyMask(this.doc), fill: true };
    return this;
  }

  /** Turns the wall segment within SEGMENT_HIT of (x, y) into a door, window or opening, as the Walls tool does; throws if no wall is there. */
  opening(kind: Exclude<WallKind, 'wall'>, x: number, y: number): this {
    const p = { x, y };
    for (const w of this.doc.walls) {
      const segs = segmentsOf(w);
      for (let i = 0; i < segs.length; i++) {
        if (distToSegment(p, segs[i].a, segs[i].b) > SEGMENT_HIT) continue;
        if (segs[i].kind !== kind) {
          const span = openingSpan(segs[i].a, segs[i].b, p);
          (span ? placeOpening(w.id, i, span.start, span.end, kind) : setSegmentKind(w.id, i, kind)).do(this.doc);
        }
        return this;
      }
    }
    throw new Error(`No wall at (${x}, ${y}) for a ${kind}`);
  }

  wall(points: Pt[], style: WallStyle = 'masonry', thickness: WallThickness = 'standard'): this {
    this.doc.walls.push({ id: this.id('w'), points: vec(points), kinds: new Array(points.length - 1).fill('wall'), style, thickness });
    return this;
  }

  obj(asset: string, x: number, y: number, rotation = 0, scale = 1, variant?: number): this {
    this.doc.objects.push({
      id: this.id('o'), asset: starter(asset), pos: { x, y }, rotation, scale, flipX: false, z: this.doc.objects.length,
      ...(variant === undefined ? {} : { variant }),
    });
    return this;
  }

  light(x: number, y: number, radius: number, color = '#ffd9a0'): this {
    this.doc.lights.push({ id: this.id('l'), pos: { x, y }, radius, color, intensity: 1 });
    return this;
  }

  /** What `lay` puts down is for the GM only, on one layer called "GM only". */
  gmOnly(lay: (b: this) => unknown): this {
    const ids = () => [...this.doc.objects, ...(this.doc.scatter ?? []), ...(this.doc.paths ?? [])].map((x) => x.id), before = new Set(ids());
    lay(this);
    const hide = hideFromPlayers(this.doc, ids().filter((id) => !before.has(id)), () => this.id('g'));
    if ('notice' in hide) throw new Error(hide.notice);
    hide.do(this.doc);
    return this;
  }

  /** A note for the GM, with the next number. */
  note(x: number, y: number, title: string, text: string): this {
    addTexts([], [{ id: this.id('n'), pos: { x, y }, number: nextNumbers(this.doc, 1)[0], title, text }]).do(this.doc);
    return this;
  }

  /** A name for everyone to read; it looks as the Text tool's first one does, but for what `look` says. */
  label(x: number, y: number, text: string, look: Partial<NameLook> = {}): this {
    addTexts([{ id: this.id('n'), pos: { x, y }, text, ...NEW_NAME, ...look }], []).do(this.doc);
    return this;
  }

  /** A scatter area over the cells whose centre satisfies inside(x, y) (x, y in squares). */
  scatter(
    picks: [asset: string, more: boolean][], inside: (x: number, y: number) => boolean,
    opts: { preset?: ScatterPreset; density?: number; sizeMin?: number; sizeMax?: number; seed?: number } = {},
  ): this {
    const { preset = 'custom', density = 1, sizeMin = 0.8, sizeMax = 1.25, seed = 7 } = opts;
    const N = CELLS_PER_SQUARE, cols = this.doc.width * N, rows = this.doc.height * N;
    const mask = new Uint8Array(cols * rows);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) if (inside((cx + 0.5) / N, (cy + 0.5) / N)) mask[cy * cols + cx] = 1;
    (this.doc.scatter ??= []).push({
      id: this.id('s'), preset, picks: picks.map(([a, more]) => ({ asset: starter(a), more })), density, sizeMin, sizeMax, seed, mask,
    });
    return this;
  }

  /** A path with its style's settings, overridden by `opts`; 'custom' starts from the Dirt road's. */
  path(style: PathStyle, points: Pt[], opts: { width?: number; edges?: number; texture?: string; bank?: boolean } = {}): this {
    const d = PATH_STYLES[style === 'custom' ? 'dirt-road' : style];
    (this.doc.paths ??= []).push({
      id: this.id('p'), points: vec(points), style,
      texture: opts.texture ? starter(opts.texture) : d.texture,
      width: opts.width ?? d.width, edges: opts.edges ?? d.edges, bank: opts.bank ?? d.bank,
    });
    return this;
  }
}
