import { STARTER_COMPANIONS, STARTER_UNDER } from '../../assets/starterArt';
import { boxBetween, itemsInBox, type Box } from '../../model/boxSelect';
import { addObject, batch, reorderObject, replaceWall, setPathPoints, updateLight, updateObject } from '../../model/commands';
import { landing, outlineOf, turnClip, type Clip } from '../../model/clipboard';
import { deleteItems } from '../../model/deleteItems';
import { clampToMap, movedBy, partOnMap, segmentsOf, snapPoint } from '../../model/geometry';
import type { Command } from '../../model/history';
import { buildPathIndex, type PathIndex } from '../../model/pathGeometry';
import { clampPathPoint } from '../../model/pathStyles';
import type { ScatterInstance } from '../../model/scatterPlace';
import type { AssetId, Light, MapDoc, MapPath, PlacedObject, ScatterArea, Vec2, Wall } from '../../model/types';
import { clampDelta, cornerAt, slideOpening } from '../../model/wallEdit';
import { blockedReason, isOpen, itemLayer, layerIndex, openInOrder, roofsLayer, wallsLayer } from '../../model/layers';
import { movedWall, placeItems } from '../../model/placeItems';
import { andThen, moveBy, putBox, putOutline, putPoint, turnBox, type Placement, type TurnWay } from '../../model/placement';
import { roofAt, ROOF_OVERHANG } from '../../model/roofs';
import { roomOutline, roomShape, type RoomOutline } from '../../model/roomClip';
import { rugZ, topZ } from '../../model/rugs';
import { pruneSelection } from '../../model/selection';
import { blockBox, NO_ROOM, onMap, turnItems, turnOnMap, type Turned } from '../../model/turnItems';
import { lookOf, wallWidth } from '../../model/wallLook';
import { wholeRooms, type WholeRooms } from '../../model/wholeRooms';
import type { ActionId } from '../keymap';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';
import { SEGMENT_HIT, distToSegment } from './wallTool';

const snapHalf = (v: number) => Math.round(v * 2) / 2;
/** Pointer travel, in screen pixels, below which a press on empty ground or on picked rooms is a click. */
const DRAG_MIN = 4;
/** The keys that turn and mirror. */
const TURNS: Partial<Record<ActionId, TurnWay>> = { rotate: 'right', 'rotate-back': 'left', flip: 'mirror' };

/** Size in squares of an object, from its asset metadata (1 square if unknown). */
function footprint(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale'>): { w: number; h: number } {
  const m = ctx.lib.get(o.asset);
  return m ? { w: (m.width / m.pxPerSquare) * o.scale, h: (m.height / m.pxPerSquare) * o.scale } : { w: o.scale, h: o.scale };
}

/** True when `p` lies inside the object's rotated footprint. */
function covers(ctx: ToolContext, o: Pick<PlacedObject, 'asset' | 'scale' | 'pos' | 'rotation'>, p: Vec2): boolean {
  const { w, h } = footprint(ctx, o);
  const a = (-o.rotation * Math.PI) / 180;
  const dx = p.x - o.pos.x, dy = p.y - o.pos.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}

/** The topmost object under `p` on a visible, unlocked layer: the higher layer wins, then the higher z. */
export function hitObject(ctx: ToolContext, p: Vec2): PlacedObject | null {
  let best: PlacedObject | null = null, bestLayer = -1;
  for (const o of ctx.doc.objects) {
    const l = itemLayer(ctx.doc, o);
    if (!isOpen(l) || !covers(ctx, o, p)) continue;
    const li = layerIndex(ctx.doc, l!.id);
    if (!best || li > bestLayer || (li === bestLayer && o.z >= best.z)) { best = o; bestLayer = li; }
  }
  return best;
}

/** The area owning a prop under `p` (higher layers, then later areas, draw on top, so they win), or null. */
export function hitAreaProp(ctx: ToolContext, p: Vec2, instancesOf: (areaId: string) => ScatterInstance[]): ScatterArea | null {
  const areas = openInOrder(ctx.doc, ctx.doc.scatter ?? []);
  for (let i = areas.length - 1; i >= 0; i--) {
    if (instancesOf(areas[i].id).some((inst) => covers(ctx, inst, p))) return areas[i];
  }
  return null;
}

const hitIndexes = new WeakMap<MapDoc, { list: MapPath[]; index: PathIndex }>();

/** The topmost path under `p` on a visible, unlocked layer: anywhere on the drawn path (ragged edge included), and never less than 4 screen pixels. */
export function hitPath(ctx: ToolContext, p: Vec2): MapPath | null {
  const list = openInOrder(ctx.doc, ctx.doc.paths ?? []);
  let c = hitIndexes.get(ctx.doc);
  if (!c || c.list.length !== list.length || !c.list.every((x, i) => x === list[i])) {
    c = { list, index: buildPathIndex(list) };
    hitIndexes.set(ctx.doc, c);
  }
  return c.index.hit(p, 4 / ctx.pxPerSquare());
}

/** The wall segment under `p`: the nearest within reach, a door or window winning a tie (at its end dots). */
export function hitSegment(ctx: ToolContext, p: Vec2): { wall: Wall; index: number } | null {
  if (!isOpen(wallsLayer(ctx.doc))) return null;
  let best: { wall: Wall; index: number } | null = null, bestD = Infinity;
  for (const wall of ctx.doc.walls) {
    // Anywhere on the drawn wall counts, however thick it is.
    const reach = Math.max(SEGMENT_HIT, wallWidth(lookOf(wall)) / 2 + 0.04);
    segmentsOf(wall).forEach((s, index) => {
      const d = distToSegment(p, s.a, s.b);
      if (d > reach) return;
      if (d < bestD - 1e-9 || (d <= bestD + 1e-9 && s.kind !== 'wall' && best && best.wall.kinds[best.index] === 'wall')) { best = { wall, index }; bestD = d; }
    });
  }
  return best;
}

/** The dragged things as they were at some moment, by id. */
interface Held { objects: Map<string, PlacedObject>; lights: Map<string, Light>; paths: Map<string, MapPath>; walls: Map<string, Wall> }

const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

/** How an object lies on the map: all that a drag changes. */
const lying = ({ pos, rotation, flipX }: PlacedObject) => ({ pos, rotation, flipX });

/** The whole squares around `b` and the points. */
function boxAround(b: Box, points: Vec2[]): Box {
  let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  for (const p of points) {
    x0 = Math.min(x0, Math.floor(p.x)); y0 = Math.min(y0, Math.floor(p.y)); x1 = Math.max(x1, Math.ceil(p.x)); y1 = Math.max(y1, Math.ceil(p.y));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);

/** Place objects from the asset panel, or select, move, turn, mirror, scale, reorder and delete them. */
export class SelectTool implements Tool {
  readonly id = 'select';
  /** When set, a click places this asset; Shift+click keeps placing it. */
  placeAsset: AssetId | null = null;
  /** Copied rooms, turned as they will land, waiting for a click that says where. `land` puts them there, or returns false. */
  setDown: { clip: Clip; at: Vec2; land: (clip: Clip, at: Vec2) => boolean } | null = null;
  /** Whole rooms being dragged, with everything picked along with them. The map stays as it is until they land. */
  carry: {
    ids: string[];
    /** Room ids of the rooms that `ids` hold whole. */
    rooms: number[];
    /** How they are turned, where they came from; they land turned like this and then moved by `d`. */
    turn: Placement;
    /** The step they would land at, in whole squares. */
    d: Vec2;
    /** The rooms' outline, turned, and the whole squares that have to stay on the map: also those with the middle of a picked object or light. */
    outline: RoomOutline;
    box: Box;
    /** What a turn goes by, not turned: the squares it turns about, and the middles of the picked objects and lights. */
    block: { box: Box; middles: Vec2[] };
    /** Where the pointer is, and where it went down. */
    at: Vec2;
    start: Vec2;
  } | null = null;
  /** Called when place mode ends on its own (after placing, or Escape), and when setting rooms down starts or ends. */
  onPlacingChange: () => void = () => {};
  private drag: {
    ids: string[];
    /** Where the pointer is, and where it would be for a step of 0, 0. */
    at: Vec2;
    start: Vec2;
    /** The things as they were when the drag began, and as they are, turned meanwhile, for a step of 0, 0. */
    before: Held;
    from: Held;
    /** The step they were last moved by. */
    delta: Vec2;
    /** After a turn: they stay as the turn left them until the pointer asks for another step than this one. */
    rest?: Vec2;
    alt: boolean;
    moved: boolean;
    /** A press on rooms picked whole: without a drag it is an ordinary click. */
    click?: ToolPointer;
  } | null = null;
  /** Reshaping walls at a corner, or sliding a door or window. Walls as stored when it began. */
  private edit: {
    start: Vec2;
    orig: Map<string, Wall>;
    moved: boolean;
    what: { kind: 'corner'; refs: { wallId: string; index: number }[] } | { kind: 'slide'; wallId: string; seg: number };
  } | null = null;

  /** A press on empty ground, which becomes a selection box once it moves. */
  private box: {
    start: Vec2;
    /** Where the pointer last was; a cancelled press reports no usable place of its own. */
    to: Vec2;
    screen: Vec2;
    /** The selection before the press, and what the box adds to (nothing without Shift). */
    before: string[];
    base: string[];
    moved: boolean;
  } | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    // A move whose release never arrived (e.g. lost to Alt+Tab) ends here, as its own step.
    if (this.carry || this.drag || this.edit || this.box) this.commitPending();
    if (e.button !== 0) return;
    if (this.setDown) {
      this.moveSetDown(e.grid);
      if (this.setDown.land(this.setDown.clip, e.grid)) this.stopSetDown();
      return;
    }
    if (this.placeAsset) {
      const pos = this.ctx.free(e.alt) ? e.grid : { x: snapHalf(e.grid.x), y: snapHalf(e.grid.y) };
      const layer = this.ctx.useLayer('objects');
      if (!layer) return;
      const z = STARTER_UNDER.has(this.placeAsset) ? rugZ(this.ctx.doc, layer.id) : topZ(this.ctx.doc);
      const o: PlacedObject = { id: newId(), asset: this.placeAsset, pos, rotation: 0, scale: 1, flipX: false, z, layer: layer.id };
      // A piece with a companion (the windmill's sails) brings it along on top, in the same step.
      const companion = STARTER_COMPANIONS[o.asset];
      const placed = companion ? [o, { ...o, id: newId(), asset: companion, z: z + 1 }] : [o];
      this.ctx.history.apply(placed.length > 1 ? batch('Place', placed.map(addObject)) : addObject(o));
      if (!e.shift) this.stopPlacing();
      this.ctx.select(placed.map((p) => p.id));
      this.ctx.refresh();
      return;
    }
    if (!e.shift && this.onPickedRooms(e.grid)) {
      this.grab(this.ctx.selected(), e);
      this.drag!.click = e;
      return;
    }
    this.press(e);
  }

  /** Whether `p` is on rooms that the selection holds whole: their floor, their roof or a picked wall, but not on an object or a wall that isn't picked. */
  private onPickedRooms(p: Vec2): boolean {
    const doc = this.ctx.doc, cur = this.ctx.selected(), whole = wholeRooms(doc, cur);
    if (!whole) return false;
    const roofs = isOpen(roofsLayer(doc)) ? doc.rooms!.roofs : undefined;
    if (!roofs || !roofAt(doc, p)) {
      const o = hitObject(this.ctx, p);
      if (o) return cur.includes(o.id);
      if (this.cornerUnder(p)?.refs.every((r) => cur.includes(r.wallId))) return true;
      const seg = hitSegment(this.ctx, p);
      if (seg) return cur.includes(seg.wall.id);
    }
    const x = Math.floor(p.x), y = Math.floor(p.y);
    const under = x < 0 || y < 0 || x >= doc.width || y >= doc.height ? 0 : doc.rooms!.ids[y * doc.width + x];
    if (under) return whole.rooms.includes(under);
    // The roof reaches past the walls.
    const near = (v: number, from: number) => v >= from - ROOF_OVERHANG && v <= from + 1 + ROOF_OVERHANG;
    return !!roofs && whole.squares.some((s) => roofs[s.y * doc.width + s.x] && near(p.x, s.x) && near(p.y, s.y));
  }

  /** The wall corner a press at `p` takes hold of, or null. */
  private cornerUnder(p: Vec2): ReturnType<typeof cornerAt> {
    return isOpen(wallsLayer(this.ctx.doc)) ? cornerAt(this.ctx.doc.walls, p, Math.max(0.12, 8 / this.ctx.pxPerSquare())) : null;
  }

  /** Selects what is under a press, and starts what a drag from there does. */
  private press(e: ToolPointer): void {
    const cur = this.ctx.selected();
    // Roofs cover everything under them, so they are hit first. A roof moves only with its whole house (see `onPickedRooms`).
    const roof = isOpen(roofsLayer(this.ctx.doc)) ? roofAt(this.ctx.doc, e.grid) : null;
    if (roof) {
      this.ctx.select(e.shift ? toggle(cur, roof.id) : [roof.id]);
      return;
    }
    const hit = hitObject(this.ctx, e.grid);
    if (hit) {
      this.grab(e.shift ? toggle(cur, hit.id) : cur.includes(hit.id) ? cur : [hit.id], e);
      return;
    }
    const walls = this.ctx.doc.walls;
    const corner = this.cornerUnder(e.grid);
    if (corner) {
      this.ctx.select([corner.refs[0].wallId]);
      const orig = new Map<string, Wall>();
      for (const r of corner.refs) orig.set(r.wallId, walls.find((w) => w.id === r.wallId)!);
      this.edit = { start: e.grid, orig, moved: false, what: { kind: 'corner', refs: corner.refs } };
      return;
    }
    const seg = hitSegment(this.ctx, e.grid);
    if (seg && seg.wall.kinds[seg.index] !== 'wall') {
      this.ctx.select([seg.wall.id]);
      this.edit = { start: e.grid, orig: new Map([[seg.wall.id, seg.wall]]), moved: false, what: { kind: 'slide', wallId: seg.wall.id, seg: seg.index } };
      return;
    }
    if (seg) {
      this.grab(e.shift ? toggle(cur, seg.wall.id) : cur.includes(seg.wall.id) ? cur : [seg.wall.id], e);
      return;
    }
    // Area props draw below objects and walls, so they are hit last. Areas never move.
    const area = hitAreaProp(this.ctx, e.grid, (id) => this.ctx.instancesOf(id));
    if (area) {
      this.ctx.select(e.shift ? toggle(cur, area.id) : [area.id]);
      return;
    }
    // Paths draw below everything else, so they are hit last.
    const path = hitPath(this.ctx, e.grid);
    if (path) {
      this.grab(e.shift ? toggle(cur, path.id) : cur.includes(path.id) ? cur : [path.id], e);
      return;
    }
    this.box = { start: e.grid, to: e.grid, screen: e.screen, before: cur, base: e.shift ? cur : [], moved: false };
    if (!e.shift) this.ctx.select([]);
  }

  private moveBox(e: ToolPointer): void {
    const b = this.box!;
    if (!b.moved && Math.hypot(e.screen.x - b.screen.x, e.screen.y - b.screen.y) < DRAG_MIN) return;
    b.moved = true;
    b.to = e.grid;
    this.ctx.setPreviewRect(boxBetween(b.start, b.to), 'select');
  }

  /** Forgets the box without selecting anything. */
  private dropBox(): void {
    if (this.box?.moved) this.ctx.setPreviewRect(null);
    this.box = null;
  }

  /** Selects `ids` and starts dragging the objects, lights, paths and walls among them. */
  private grab(ids: string[], e: ToolPointer): void {
    this.ctx.select(ids);
    this.hold(ids, e.grid, e.alt);
  }

  /** Starts dragging what `ids` name, by a press at `at`. */
  private hold(ids: string[], at: Vec2, alt: boolean): void {
    const now = this.held(ids);
    this.drag = { ids, at, start: at, before: now, from: now, delta: { x: 0, y: 0 }, alt, moved: false };
  }

  /** The things `ids` name as they are now. Paths and walls change as new objects; the others need a copy. */
  private held(ids: string[]): Held {
    const has = new Set(ids), { doc } = this.ctx;
    const take = <T extends { id: string }>(list: T[], f: (x: T) => T): Map<string, T> => new Map(list.filter((x) => has.has(x.id)).map((x) => [x.id, f(x)]));
    const copy = <T extends { pos: Vec2 }>(x: T): T => ({ ...x, pos: { ...x.pos } });
    return { objects: take(doc.objects, copy), lights: take(doc.lights, copy), paths: take(doc.paths ?? [], (x) => x), walls: take(doc.walls, (x) => x) };
  }

  onPointerMove(e: ToolPointer): void {
    if (this.setDown) return this.moveSetDown(e.grid);
    if (this.carry) return this.moveCarry(e.grid);
    if (this.edit) return this.moveEdit(e);
    if (this.box) return this.moveBox(e);
    if (!this.drag) return;
    this.drag.at = e.grid;
    const dx = e.grid.x - this.drag.start.x, dy = e.grid.y - this.drag.start.y;
    if (!this.drag.moved) {
      const { click } = this.drag;
      if (click ? Math.hypot(e.screen.x - click.screen.x, e.screen.y - click.screen.y) < DRAG_MIN : Math.hypot(dx, dy) < 0.05) return;
      const whole = wholeRooms(this.ctx.doc, this.ctx.selected());
      if (whole) return this.startCarry(whole, this.drag.start, e.grid);
    }
    this.drag.moved = true;
    const d = this.dragStep({ x: dx, y: dy }, this.ctx.free(this.drag.alt || e.alt));
    const { rest, from } = this.drag;
    if (rest && d.x === rest.x && d.y === rest.y) return;
    this.drag.rest = undefined;
    const by = (p: Vec2): Vec2 => movedBy(p, d);
    for (const o of this.ctx.doc.objects) {
      const was = from.objects.get(o.id);
      if (was) o.pos = by(was.pos);
    }
    for (const l of this.ctx.doc.lights) {
      const was = from.lights.get(l.id);
      if (was) l.pos = by(was.pos);
    }
    // Paths and walls change as new objects: layers and the path index see the change by reference.
    if (d.x !== this.drag.delta.x || d.y !== this.drag.delta.y) {
      this.drag.delta = d;
      const still = d.x === 0 && d.y === 0;
      this.putPaths(from.paths, (orig) => (still ? orig : { ...orig, points: orig.points.map((q) => clampPathPoint(by(q), this.ctx.doc.width, this.ctx.doc.height)) }));
      this.putWalls(from.walls, (orig) => (still ? orig : movedWall(orig, moveBy(d))));
    }
    this.ctx.refresh();
  }

  /** The drag turns out to hold rooms whole: from here on their outline moves, and the map is left alone. */
  private startCarry(whole: WholeRooms, start: Vec2, at: Vec2): void {
    const { doc } = this.ctx, ids = this.ctx.selected(), { clip } = roomShape(doc, whole), has = new Set(pruneSelection(doc, ids));
    const walls = doc.walls.filter((w) => has.has(w.id)), segments = walls.flatMap(segmentsOf);
    this.drag = null;
    const middles = [...doc.objects, ...doc.lights].filter((x) => has.has(x.id)).map((x) => x.pos);
    // What lies off the map already must not push the rooms around.
    const box = boxAround(clip, [...segments.flatMap(({ a, b }) => partOnMap(a, b, doc) ?? []), ...onMap(doc, middles)]);
    this.carry = {
      ids, rooms: whole.rooms, turn: moveBy({ x: 0, y: 0 }), d: { x: 0, y: 0 }, outline: roomOutline(clip), box,
      block: { box: blockBox(doc, ids, walls), middles }, at: start, start,
    };
    this.ctx.setPreviewCopy(this.carry.outline, this.carry.turn);
    this.moveCarry(at);
  }

  /** Whole squares, also when other things don't snap, and never over the edge of the map, just as a paste or a turn. */
  private moveCarry(at: Vec2): void {
    const c = this.carry!, b = c.box, { doc } = this.ctx;
    const step = (p: Vec2): Vec2 => ({ x: Math.round(p.x - c.start.x), y: Math.round(p.y - c.start.y) });
    const want = step(at), last = step(c.at);
    c.at = at;
    // A hand that shakes doesn't undo the push that a turn at the edge gave.
    if (want.x === last.x && want.y === last.y) return;
    const corners = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }];
    const d = clampDelta(corners, want, doc.width, doc.height);
    if (d.x === c.d.x && d.y === c.d.y) return;
    c.d = d;
    this.ctx.movePreviewCopy(d);
  }

  /** Turns the outline where it is, as letting go here and then turning would. */
  private turnCarry(way: TurnWay): void {
    const c = this.carry!, { block } = c, now = andThen(c.turn, moveBy(c.d));
    const p = turnOnMap(this.ctx.doc, putBox(now, block.box), block.middles.map((q) => putPoint(now, q)), way);
    if (!p) return this.ctx.notify(NO_ROOM.notice);
    const to = andThen(now, p), here = turnBox(putBox(c.turn, block.box), way);
    c.turn = andThen(c.turn, here);
    c.outline = putOutline(here, c.outline);
    const d = (c.d = { x: to.d.x - c.turn.d.x, y: to.d.y - c.turn.d.y });
    c.box = boxAround(putBox(c.turn, block.box), onMap(this.ctx.doc, block.middles.map((q) => putPoint(to, q))).map((q) => ({ x: q.x - d.x, y: q.y - d.y })));
    this.ctx.setPreviewCopy(c.outline, c.turn);
    this.ctx.movePreviewCopy(c.d);
  }

  /** Lands what was carried; false, after a notice, when it can't land and everything stays as it was. */
  private landCarry({ ids, rooms, turn, d }: NonNullable<SelectTool['carry']>): boolean {
    const p = andThen(turn, moveBy(d));
    if (!p.mirror && !p.quarters && !p.d.x && !p.d.y) return true;
    const { doc } = this.ctx, whole = wholeRooms(doc, ids);
    // The map can change meanwhile, say by locking a layer. Without its rooms only the furniture would move.
    if (whole?.rooms.join() !== rooms.join()) {
      this.ctx.notify(blockedReason(wallsLayer(doc)) ?? 'The rooms changed while you dragged them, so nothing moved');
      return false;
    }
    const placed = placeItems(doc, ids, p, newId);
    return !placed || this.ctx.applyPlaced(placed);
  }

  /** Takes the outline away; what it stood for, or null when nothing was being carried. */
  private endCarry(): SelectTool['carry'] {
    const c = this.carry;
    if (!c) return null;
    this.carry = null;
    this.ctx.setPreviewCopy(null);
    return c;
  }

  /**
   * The step everything dragged moves by for the pointer movement `d`: one step for all, so a group
   * keeps its arrangement. Walls go by whole squares and stay on the map; anything else by half
   * squares, except that one object alone lands on the half-square grid. `free` doesn't snap.
   */
  private dragStep(d: Vec2, free: boolean): Vec2 {
    const { objects, lights, paths, walls } = this.drag!.from;
    if (walls.size) {
      const raw = free ? d : { x: Math.round(d.x), y: Math.round(d.y) };
      return clampDelta([...walls.values()].flatMap((w) => w.points), raw, this.ctx.doc.width, this.ctx.doc.height);
    }
    if (free) return d;
    if (objects.size === 1 && !lights.size && !paths.size) {
      const [{ pos: from }] = objects.values();
      return { x: snapHalf(from.x + d.x) - from.x, y: snapHalf(from.y + d.y) - from.y };
    }
    return { x: snapHalf(d.x), y: snapHalf(d.y) };
  }

  /** Live reshape or slide: the map holds the edited walls until release. */
  private moveEdit(e: ToolPointer): void {
    const ed = this.edit!;
    const dx = e.grid.x - ed.start.x, dy = e.grid.y - ed.start.y;
    if (!ed.moved && Math.hypot(dx, dy) < 0.05) return;
    ed.moved = true;
    const what = ed.what;
    if (what.kind === 'corner') {
      const p = clampToMap(snapPoint(e.grid, { free: this.ctx.free(e.alt) }), this.ctx.doc);
      this.putWalls(ed.orig, (orig) => {
        const idx = what.refs.filter((r) => r.wallId === orig.id).map((r) => r.index);
        if (idx.every((i) => orig.points[i].x === p.x && orig.points[i].y === p.y)) return orig;
        const { room: _room, ...rest } = orig;
        return { ...rest, points: orig.points.map((q, i) => (idx.includes(i) ? { ...p } : q)), kinds: [...orig.kinds] };
      });
    } else {
      this.putWalls(ed.orig, (orig) => {
        const next = slideOpening(orig, what.seg, { x: dx, y: dy }, this.ctx.free(e.alt));
        return samePoints(next.points, orig.points) ? orig : { ...orig, ...next };
      });
    }
    this.ctx.refresh();
  }

  /** Replaces each wall in `stored` with `f` of its stored version. */
  private putWalls(stored: Map<string, Wall>, f: (orig: Wall) => Wall): void {
    const walls = this.ctx.doc.walls;
    for (let i = 0; i < walls.length; i++) {
      const orig = stored.get(walls[i].id);
      if (orig) walls[i] = f(orig);
    }
  }

  /** Puts the stored walls back; returns a replaceWall command for each one that had changed. */
  private restoreWalls(stored: Map<string, Wall>, label: string): Command[] {
    const cmds: Command[] = [];
    const walls = this.ctx.doc.walls;
    for (let i = 0; i < walls.length; i++) {
      const orig = stored.get(walls[i].id);
      if (!orig || walls[i] === orig) continue;
      cmds.push(replaceWall(walls[i], label));
      walls[i] = orig;
    }
    return cmds;
  }

  /** Replaces each path in `stored` with `f` of its stored version. */
  private putPaths(stored: Map<string, MapPath>, f: (orig: MapPath) => MapPath): void {
    const paths = this.ctx.doc.paths ?? [];
    for (let i = 0; i < paths.length; i++) {
      const orig = stored.get(paths[i].id);
      if (orig) paths[i] = f(orig);
    }
  }

  onPointerUp(_e: ToolPointer): void {
    const b = this.box;
    if (b) {
      this.dropBox();
      if (b.moved) this.ctx.select([...new Set([...b.base, ...itemsInBox(this.ctx.doc, boxBetween(b.start, b.to))])]);
      return;
    }
    const click = this.drag?.click;
    if (click) {
      this.drag = null;
      this.press(click);
      this.dropBox();
    }
    this.commitPending();
  }

  commitPending(): boolean {
    this.dropBox();
    const carried = this.endCarry();
    if (carried) return !this.landCarry(carried);
    const ed = this.edit;
    this.edit = null;
    if (ed) {
      const label = ed.what.kind === 'corner' ? 'Reshape wall'
        : `Move ${ed.orig.get(ed.what.wallId)!.kinds[ed.what.seg]}`;
      const cmds = this.restoreWalls(ed.orig, label);
      if (cmds.length) this.ctx.history.apply(batch(label, cmds));
      this.ctx.refresh();
      return false;
    }
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return false;
    const cmds: Command[] = [];
    for (const o of this.ctx.doc.objects) {
      const was = d.before.objects.get(o.id);
      if (!was) continue;
      const { pos, rotation, flipX } = o;
      Object.assign(o, lying(was));
      const turned = rotation !== was.rotation || flipX !== was.flipX;
      if (turned || pos.x !== was.pos.x || pos.y !== was.pos.y) cmds.push(updateObject(o.id, turned ? { pos, rotation, flipX } : { pos }));
    }
    for (const l of this.ctx.doc.lights) {
      const was = d.before.lights.get(l.id);
      if (!was) continue;
      const to = l.pos;
      l.pos = was.pos;
      if (to.x !== was.pos.x || to.y !== was.pos.y) cmds.push(updateLight(l.id, { pos: to }));
    }
    const paths = this.ctx.doc.paths ?? [];
    for (let i = 0; i < paths.length; i++) {
      const orig = d.before.paths.get(paths[i].id);
      if (!orig) continue;
      const to = paths[i].points;
      paths[i] = orig;
      if (!samePoints(to, orig.points)) cmds.push(setPathPoints(orig.id, orig.points, to));
    }
    cmds.push(...this.restoreWalls(d.before.walls, 'Move wall'));
    // A drag that ends where it began (after snapping) records nothing.
    if (cmds.length) this.ctx.history.apply(batch(d.before.paths.size || d.before.walls.size || d.before.lights.size ? 'Move' : 'Move objects', cmds));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    this.dropBox();
    this.putBack();
    this.placeAsset = null;
    this.stopSetDown();
  }

  /** Puts everything being dragged or reshaped back where it was; false when there was nothing. */
  private putBack(): boolean {
    if (this.endCarry()) return true;
    if (!this.drag && !this.edit) return false;
    if (this.drag) {
      const { before } = this.drag;
      for (const o of this.ctx.doc.objects) {
        const was = before.objects.get(o.id);
        if (was) Object.assign(o, lying(was));
      }
      for (const l of this.ctx.doc.lights) {
        const was = before.lights.get(l.id);
        if (was) l.pos = was.pos;
      }
      this.putPaths(before.paths, (orig) => orig);
      this.putWalls(before.walls, (orig) => orig);
    }
    if (this.edit) this.putWalls(this.edit.orig, (orig) => orig);
    this.drag = this.edit = null;
    this.ctx.refresh();
    return true;
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      if (this.stopSetDown()) return true;
      if (this.placeAsset) this.stopPlacing();
      else if (this.box) {
        const { before } = this.box;
        this.dropBox();
        this.ctx.select(before);
      } else if (!this.putBack()) this.ctx.select([]);
      return true;
    }
    const action = this.ctx.keyAction(k), way = action && TURNS[action];
    // A key held down goes on turning things by 15 degrees. A house would spin, one undo step for each quarter.
    if (way) return (k.repeat && this.turnsOnce(way)) || this.turn(way);
    // The panel is about the rooms being set down, not about what is still selected. What is being carried only turns.
    if (this.setDown || this.carry) return false;
    // A drag ends here, as its own step: Undo then brings things back to where the drag had them.
    if (action === 'delete') this.commitPending();
    // Items on hidden or locked layers are never changed, even if still selected.
    const ids = pruneSelection(this.ctx.doc, this.ctx.selected());
    if (ids.length === 0) return false;
    const objs = this.ctx.doc.objects.filter((o) => ids.includes(o.id));
    const each = (label: string, patch: (o: PlacedObject) => Partial<PlacedObject>) => {
      if (objs.length === 0) return false;
      this.ctx.history.apply(batch(label, objs.map((o) => updateObject(o.id, patch(o)))));
      this.ctx.refresh();
      return true;
    };
    switch (action) {
      case 'forward':
        return this.reorder(objs, 'up');
      case 'backward':
        return this.reorder(objs, 'down');
      case 'bigger':
        return each('Scale', (o) => ({ scale: Math.min(20, o.scale * 1.1) }));
      case 'smaller':
        return each('Scale', (o) => ({ scale: Math.max(0.1, o.scale * 0.9) }));
      case 'delete': {
        const del = deleteItems(this.ctx.doc, ids, newId);
        if (!del) return false;
        if ('notice' in del) {
          this.ctx.notify(del.notice);
          return true;
        }
        this.ctx.history.apply(del);
        this.ctx.select([]);
        this.ctx.refresh();
        return true;
      }
    }
    return false;
  }

  /**
   * Turns or mirrors the outline that is being set down or dragged, or else what is selected. A drag goes on
   * afterwards. False when there is nothing to turn.
   */
  turn(way: TurnWay): boolean {
    if (this.setDown) this.turnSetDown(way);
    else if (this.carry) this.turnCarry(way);
    else {
      const plan = () => turnItems(this.ctx.doc, this.ctx.selected(), way, newId), { drag, box } = this;
      let turned = plan();
      if (!turned) return false;
      if (!('notice' in turned)) {
        if (drag?.moved) {
          this.turnDrag(turned);
          return true;
        }
        // A corner or a door being moved ends here, as its own step.
        if (this.edit) {
          this.commitPending();
          turned = plan() ?? turned;
        }
      }
      if (!this.ctx.applyPlaced(turned)) return true;
      const ids = this.ctx.selected();
      if (drag) this.hold(ids, drag.start, drag.alt);
      if (box) box.before = box.base = ids;
    }
    return true;
  }

  /** Whether a turn is a big step: a mirror, or a quarter, as for everything with a wall. */
  private turnsOnce(way: TurnWay): boolean {
    if (way === 'mirror' || this.setDown || this.carry) return true;
    const picked = new Set(pruneSelection(this.ctx.doc, this.ctx.selected()));
    return this.ctx.doc.walls.some((w) => picked.has(w.id));
  }

  /** Turns what is being dragged where it is now. It is one step with the drag, recorded when that ends. */
  private turnDrag(turned: Exclude<Turned, { notice: string }>): void {
    const d = this.drag!, { pushed } = turned;
    turned.command.do(this.ctx.doc);
    d.from = this.held(d.ids);
    // Back under the pointer at its next step, also when the edge of the map had stopped it or pushed it back.
    d.start = { x: d.start.x + d.delta.x + pushed.x, y: d.start.y + d.delta.y + pushed.y };
    d.delta = { x: 0, y: 0 };
    d.rest = this.dragStep({ x: d.at.x - d.start.x, y: d.at.y - d.start.y }, this.ctx.free(d.alt));
    this.ctx.refresh();
  }

  /** Ends place mode and tells the app, so the art panel and hint update. */
  stopPlacing(): void {
    if (!this.placeAsset) return;
    this.placeAsset = null;
    this.onPlacingChange();
  }

  /** Shows the outline of copied rooms under the pointer, first at `at`, until a click says where they go. */
  startSetDown(clip: Clip, at: Vec2, land: (clip: Clip, at: Vec2) => boolean): void {
    this.stopPlacing();
    this.setDown = { clip, at, land };
    this.ctx.setPreviewCopy(outlineOf(clip));
    this.moveSetDown(at);
    this.onPlacingChange();
  }

  private moveSetDown(at: Vec2): void {
    const s = this.setDown!, d = landing(this.ctx.doc, s.clip, at);
    s.at = at;
    if (!('notice' in d)) this.ctx.movePreviewCopy(d);
  }

  /** Turns the rooms being set down under the pointer. The clip they came from stays as it is. */
  private turnSetDown(way: TurnWay): void {
    const s = this.setDown!, clip = turnClip(s.clip, way);
    if ('notice' in landing(this.ctx.doc, clip, s.at)) return this.ctx.notify(NO_ROOM.notice);
    s.clip = clip;
    this.ctx.setPreviewCopy(outlineOf(clip));
    this.moveSetDown(s.at);
  }

  /** Drops the outline without pasting anything; false when there was none. */
  stopSetDown(): boolean {
    if (!this.setDown) return false;
    this.setDown = null;
    this.ctx.setPreviewCopy(null);
    this.onPlacingChange();
    return true;
  }

  private reorder(objs: PlacedObject[], dir: 'up' | 'down'): boolean {
    if (!objs.length) return false;
    this.ctx.history.apply(batch('Reorder', objs.map((o) => reorderObject(o.id, dir))));
    this.ctx.refresh();
    return true;
  }
}
