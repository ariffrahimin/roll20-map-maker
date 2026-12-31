import { areaBoxes, areaCorners, placedArea } from '../../model/areas';
import { boxBetween, itemsInBox, type Box } from '../../model/boxSelect';
import { batch, replaceArea, replaceWall, setPathPoints, updateLight, updateObject } from '../../model/commands';
import { landing, outlineOf, turnClip, type Clip } from '../../model/clipboard';
import { clampToMap, movedBy, partOnMap, segmentsOf, snapPoint } from '../../model/geometry';
import type { Command } from '../../model/history';
import { isOpeningId, openingById, setWalls, slideOpeningTo } from '../../model/openings';
import { clampPathPoint } from '../../model/pathStyles';
import { placeTexts } from '../../model/textCommands';
import { namesOf, notesOf } from '../../model/texts';
import type { AssetId, Light, MapDoc, MapName, MapNote, MapPath, PlacedObject, ScatterArea, Vec2, Wall } from '../../model/types';
import { clampDelta } from '../../model/wallEdit';
import { isOpen, refusal, type Refusal, roofsLayer, wallsLayer } from '../../model/layers';
import type { House } from '../../model/house';
import { alongWith, cornersOf } from '../../model/placeHouse';
import { movedWall, placeItems, type Placed } from '../../model/placeItems';
import { andThen, moveBy, putBox, putOutline, putPoint, turnBox, type Corner, type Placement, type TurnWay } from '../../model/placement';
import { ROOF_OVERHANG } from '../../model/roofs';
import { emptyMask } from '../../model/scatterMask';
import { roomOutline, roomShape, type RoomOutline } from '../../model/roomClip';
import { pickRooms, roomsAt, roomsBeside } from '../../model/roomPick';
import { unitEdges } from '../../model/roomWalls';
import { sideOf } from '../../model/roomSide';
import { pruneSelection } from '../../model/selection';
import { blockBox, NO_ROOM, onMap, turnItems, turnOnMap, type Turned } from '../../model/turnItems';
import { wholeRooms, type WholeRooms } from '../../model/wholeRooms';
import { hitAt, hitsAt, lockedAt, type Hit } from '../hit';
import { actOnPicked, houseToMove, turnPicked, turnsOnce } from '../picked';
import { Placing, TURNS } from './placing';
import { SideDrag } from './sideDrag';
import { newId, type HandPicture, type Tool, type ToolContext, type ToolPointer } from './tool';

const snapHalf = (v: number) => Math.round(v * 2) / 2;
const halves = (d: Vec2): Vec2 => ({ x: snapHalf(d.x), y: snapHalf(d.y) });
/** The step by half squares that goes no further than `d`. */
const withinHalves = (d: Vec2): Vec2 => ({ x: Math.trunc(d.x * 2) / 2 + 0, y: Math.trunc(d.y * 2) / 2 + 0 });
/** The one that goes at least as far. */
const beyondHalves = (d: Vec2): Vec2 => { const far = (v: number) => (Math.sign(v) * Math.ceil(Math.abs(v) * 2)) / 2 + 0; return { x: far(d.x), y: far(d.y) }; };
/** Pointer travel, in screen pixels, below which a press is a click and nothing moves. */
export const DRAG_MIN = 4;

/** The dragged things as they were at some moment, by id. */
interface Held { objects: Map<string, PlacedObject>; lights: Map<string, Light>; paths: Map<string, MapPath>; walls: Map<string, Wall>; texts: Map<string, MapName | MapNote> }

const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

/** The walls that meet at a corner being dragged, as stored when that began. */
interface Reshape { kind: 'corner'; refs: { wallId: string; index: number }[]; orig: Map<string, Wall> }

/** A door, window or opening being slid: its id and the map's walls when that began, and as they are now. */
interface Slide { kind: 'slide'; id: string; walls: Wall[]; now: { walls: Wall[]; id: string } }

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

/** What comes out of `from`, kept, so that it is worked out once and only as far as it is asked for. */
function kept<T>(from: Iterator<T>): Iterable<T> {
  const had: T[] = [];
  return {
    *[Symbol.iterator]() {
      for (let i = 0; ; i++) {
        if (i === had.length) {
          const { value, done } = from.next();
          if (done) return;
          had.push(value);
        }
        yield had[i];
      }
    },
  };
}

const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);

/** The next thing down after the topmost one of `hits` that is among `picked`, and the top one after the last; null when there is nothing. */
function beneath(hits: Iterable<Hit>, picked: string[]): string | null {
  const ids = [...new Set([...hits].map((hit) => hit.id))];
  return ids.length ? ids[(Math.max(0, ids.findIndex((id) => picked.includes(id))) + 1) % ids.length] : null;
}

const putCorners = (p: Placement, corners: Corner[]): Corner[] => corners.map((c) => ({ ...c, ...putPoint(p, c) }));

/** The pointer over a room's side that runs that way. */
const ACROSS = { v: 'ew-resize', h: 'ns-resize' };

/** Place objects from the asset panel, or select, move, turn, mirror, scale, reorder and delete them. */
export class SelectTool implements Tool {
  readonly id = 'select';
  /** The object in the hand. */
  private placing: Placing;
  /** Copied rooms, turned as they will land, waiting for a click that says where. `land` puts them there, or returns false. */
  setDown: { clip: Clip; at: Vec2; land: (clip: Clip, at: Vec2) => boolean; picture?: Omit<HandPicture, 'turned'> } | null = null;
  /** Whole rooms being dragged, with everything picked along with them. The map stays as it is until they land. */
  carry: {
    ids: string[];
    /** Room ids of the rooms that `ids` hold whole. */
    rooms: number[];
    /** How they are turned, where they came from; they land turned like this and then moved by `d`. */
    turn: Placement;
    /** The step they would land at, in whole squares. */
    d: Vec2;
    /** The rooms' outline, turned, and the whole squares that have to stay on the map: also those with the middle of a picked object, light, name or note. */
    outline: RoomOutline;
    box: Box;
    /** What a turn goes by, not turned: the squares it turns about, and the middles of the picked objects, lights, names and notes. */
    block: { box: Box; middles: Vec2[] };
    /** The house's other floors, which stay out of sight until it lands, and their corners, not turned: each keeps to its own map. */
    house: House | null;
    corners: Corner[];
    /** Where the pointer is, and where it went down. */
    at: Vec2;
    start: Vec2;
  } | null = null;
  /** Called when place mode starts, or ends on its own (after placing, or Escape), and when setting rooms down starts or ends. */
  onPlacingChange: () => void = () => {};
  private drag: {
    ids: string[];
    /** Where the pointer is, and where it would be for a step of 0, 0. */
    at: Vec2;
    start: Vec2;
    /** The things as they were when the drag began, and as they are, turned meanwhile, for a step of 0, 0. */
    before: Held;
    from: Held;
    /**
     * The scatter areas among them, by id. The map keeps them as they are until the drag ends, whatever else happens to them
     * meanwhile, and only their drawing moves: placing their trees takes too long for every step.
     */
    areas: ReadonlySet<string>;
    /** Where a step of 0, 0 puts them from where they lie, and once they were turned what is drawn for them, `off` from there so that the map has room for all of it. */
    turned: Placement;
    drawn?: { as: ReadonlyMap<string, ScatterArea>; off: Vec2 };
    /** The corners of the boxes around them for a step of 0, 0, once they are asked for. */
    corners?: Vec2[];
    /** The step they were last moved by. */
    delta: Vec2;
    /** After a turn: they stay as the turn left them until the pointer asks for another step than this one. */
    rest?: Vec2;
    alt: boolean;
    moved: boolean;
    /** A press on rooms picked whole: without a drag it is an ordinary click. */
    click?: ToolPointer;
  } | null = null;
  /** Reshaping walls at a corner, or sliding a door or window. */
  private edit: { start: Vec2; what: Reshape | Slide } | null = null;

  /** A press on empty ground, or on what doesn't move until it is picked, which becomes a selection box once it moves. */
  private box: {
    /** Without Shift or Alt. */
    plain: boolean;
    start: Vec2;
    /** Where the pointer last was; a cancelled press reports no usable place of its own. */
    to: Vec2;
    /** The selection before the press, and what the box adds to (nothing without Shift). */
    before: string[];
    base: string[];
    /** The path or scatter area that was pressed: a click picks it. */
    on: string | null;
    moved: boolean;
  } | null = null;
  /** The press that is held, unless it set something down: where it began, and with Alt what was picked before it. */
  private down: { at: ToolPointer; under: string[] | null; moved: boolean } | null = null;
  /** The pointer over the map; null when it is elsewhere. */
  private at: ToolPointer | null = null;
  /** What was under it, topmost first, and the place, zoom and state of the map that is true for. */
  private under: { x: number; y: number; zoom: number; revision: number; hits: Iterable<Hit> } | null = null;
  /** The rooms that are picked whole, and the selection and state of the map that is true for. */
  private whole: { ids: string[]; revision: number; rooms: WholeRooms | null } | null = null;
  /** How the pointer looked last: it stays like that while a button is held. */
  private look = 'default';
  /** How many presses in a row were plain clicks: a double-click counts only after two. */
  private clicks = 0;

  /** A room's side being dragged by its wall. */
  readonly side: SideDrag;

  constructor(private ctx: ToolContext) {
    this.side = new SideDrag(ctx);
    this.placing = new Placing(ctx);
  }

  /** When set, a click places this asset; Shift+click keeps placing it. */
  get placeAsset(): AssetId | null {
    return this.placing.asset;
  }
  set placeAsset(asset: AssetId | null) {
    this.placing.arm(asset);
  }

  onPointerDown(e: ToolPointer): void {
    // A move whose release never arrived (e.g. lost to Alt+Tab) ends here, as its own step.
    if (this.carry || this.drag || this.edit || this.box || this.side.active) this.commitPending();
    this.at = e;
    this.down = null;
    if (e.button !== 0) return;
    this.clicks = this.setDown || this.placeAsset ? 0 : this.clicks + 1;
    if (this.setDown) {
      return this.landAt(e.grid, e.shift);
    }
    if (this.placeAsset) return this.place(e, e.shift);
    this.down = { at: e, under: e.alt && !e.shift ? this.ctx.selected() : null, moved: false };
    if (!e.shift && this.onPickedRooms(e.grid)) {
      this.grab(this.ctx.selected(), e);
      this.drag!.click = e;
      return;
    }
    this.press(e);
  }

  /** Whether `p` is on rooms that the selection holds whole: their floor, their roof or a picked wall, but not on an object or a wall that isn't picked. */
  private onPickedRooms(p: Vec2, hits: Iterable<Hit> = hitsAt(this.ctx, p)): boolean {
    const doc = this.ctx.doc, cur = this.ctx.selected(), { revision } = this.ctx.history;
    if (this.whole?.ids !== cur || this.whole.revision !== revision) this.whole = { ids: cur, revision, rooms: wholeRooms(doc, cur) };
    const whole = this.whole.rooms;
    if (!whole) return false;
    for (const hit of hits) {
      // Under a roof, and on a road or a scatter area, it is the room that counts.
      if (hit.kind === 'roof' || hit.kind === 'area' || hit.kind === 'path') break;
      if (hit.kind === 'corner') {
        if (hit.refs.every((r) => cur.includes(r.wallId))) return true;
      } else return cur.includes(hit.kind === 'opening' ? openingById(doc, hit.id)!.wallId : hit.id);
    }
    const roofs = isOpen(roofsLayer(doc)) ? doc.rooms!.roofs : undefined;
    const x = Math.floor(p.x), y = Math.floor(p.y);
    const under = x < 0 || y < 0 || x >= doc.width || y >= doc.height ? 0 : doc.rooms!.ids[y * doc.width + x];
    if (under) return whole.rooms.includes(under);
    // The roof reaches past the walls.
    const near = (v: number, from: number) => v >= from - ROOF_OVERHANG && v <= from + 1 + ROOF_OVERHANG;
    return !!roofs && whole.squares.some((s) => roofs[s.y * doc.width + s.x] && near(p.x, s.x) && near(p.y, s.y));
  }

  /** Selects what is under a press, and starts what a drag from there does. */
  private press(e: ToolPointer): void {
    const { doc } = this.ctx, cur = this.ctx.selected(), hit = hitAt(this.ctx, e.grid);
    // A door is only ever picked alone: with Shift it makes way for what is added, and it is its wall that is added.
    const others = cur.filter((id) => !isOpeningId(id));
    /** Picks `id` as well with Shift, alone without, and drags it along with what was picked if it was itself. */
    const take = (id: string) => this.grab(e.shift ? toggle(others, id) : cur.includes(id) ? cur : [id], e);
    switch (hit?.kind) {
      // A roof moves only with its whole house (see `onPickedRooms`).
      case 'roof':
        return this.ctx.select(e.shift ? toggle(others, hit.id) : [hit.id]);
      case 'corner': {
        if (e.shift) return take(hit.id);
        const { refs } = hit;
        this.ctx.select([hit.id]);
        this.edit = { start: e.grid, what: { kind: 'corner', refs, orig: new Map(doc.walls.filter((w) => refs.some((r) => r.wallId === w.id)).map((w) => [w.id, w])) } };
        return;
      }
      case 'opening':
        if (e.shift) return take(openingById(doc, hit.id)!.wallId);
        this.ctx.select([hit.id]);
        this.edit = { start: e.grid, what: { kind: 'slide', id: hit.id, walls: doc.walls, now: { walls: doc.walls, id: hit.id } } };
        return;
      case 'wall':
        if (this.takesSide(e, hit.id) && this.side.start(e, hit.id)) return this.ctx.select([hit.id]);
        return take(hit.id);
      case 'note':
      case 'name':
      case 'light':
      case 'object':
        return take(hit.id);
      case 'path':
      case 'area':
        if (cur.includes(hit.id)) return take(hit.id);
    }
    // Rivers and scatter areas cover a lot of ground: a drag from one is a box, unless it is picked.
    this.box = { start: e.grid, to: e.grid, before: cur, base: e.shift ? others : [], on: hit?.id ?? null, plain: !e.shift && !e.alt, moved: false };
    if (!e.shift) this.ctx.select([]);
  }

  /** Whether a press on that wall takes its whole side along, if it is a room's: not when it goes with other things, or Alt asks for the wall alone. */
  private takesSide(e: ToolPointer, wallId: string): boolean {
    const cur = this.ctx.selected();
    return !e.shift && !e.alt && !(cur.includes(wallId) && cur.length > 1);
  }

  private moveBox(e: ToolPointer): void {
    const b = this.box!;
    b.moved = true;
    b.to = e.grid;
    this.ctx.setPreviewRect(boxBetween(b.start, b.to), 'select');
  }

  /** Selects what the box holds, or what was clicked when it never became one. */
  private endBox({ base, on, plain, moved, start, to }: NonNullable<SelectTool['box']>): void {
    this.dropBox();
    if (moved) this.ctx.select([...new Set([...base, ...itemsInBox(this.ctx.doc, boxBetween(start, to))])]);
    else if (on) this.ctx.select(toggle(base, on));
    else if (plain) {
      const locked = lockedAt(this.ctx, start), why = locked && refusal(locked);
      if (why) this.ctx.notify(why.notice, why.blocked);
    }
  }

  /** Undo while a box is being dragged: it goes, and what was picked before it is picked again. */
  takeBack(): boolean {
    if (!this.box?.moved) return false;
    const { before } = this.box;
    this.down = null;
    this.dropBox();
    this.ctx.select(before);
    return true;
  }

  /** Forgets the box without selecting anything. */
  private dropBox(): void {
    if (this.box?.moved) this.ctx.setPreviewRect(null);
    this.box = null;
  }

  /** Selects `ids` and starts dragging the objects, lights, paths, walls, scatter areas, names and notes among them. */
  private grab(ids: string[], e: ToolPointer): void {
    this.ctx.select(ids);
    this.hold(ids, e.grid, e.alt);
  }

  /** Starts dragging what `ids` name, by a press at `at`. */
  private hold(ids: string[], at: Vec2, alt: boolean): void {
    const now = this.held(ids), areas = new Set(this.ctx.doc.scatter?.map((a) => a.id).filter((id) => ids.includes(id)));
    this.drag = { ids, at, start: at, before: now, from: now, areas, turned: moveBy({ x: 0, y: 0 }), delta: { x: 0, y: 0 }, alt, moved: false };
  }

  /** The things `ids` name as they are now. Objects and lights need a copy; the others change as new objects. */
  private held(ids: string[]): Held {
    const has = new Set(ids), { doc } = this.ctx;
    const take = <T extends { id: string }>(list: T[], f: (x: T) => T): Map<string, T> => new Map(list.filter((x) => has.has(x.id)).map((x) => [x.id, f(x)]));
    const copy = <T extends { pos: Vec2 }>(x: T): T => ({ ...x, pos: { ...x.pos } });
    return { objects: take(doc.objects, copy), lights: take(doc.lights, copy), paths: take(doc.paths ?? [], (x) => x), walls: take(doc.walls, (x) => x), texts: take<MapName | MapNote>([...namesOf(doc), ...notesOf(doc)], (x) => x) };
  }

  onPointerMove(e: ToolPointer): void {
    this.at = e;
    const { down } = this;
    if (down && !down.moved) {
      down.moved = Math.hypot(e.screen.x - down.at.screen.x, e.screen.y - down.at.screen.y) >= DRAG_MIN;
      if (!down.moved) return;
      this.clicks = 0;
    }
    if (this.setDown) return this.moveSetDown(e.grid);
    if (this.placeAsset) return this.placing.move(e);
    if (this.carry) return this.moveCarry(e.grid);
    if (this.edit) return this.moveEdit(e);
    if (this.box) return this.moveBox(e);
    if (this.side.active) return this.side.move(e);
    if (!this.drag) return;
    this.drag.at = e.grid;
    const dx = e.grid.x - this.drag.start.x, dy = e.grid.y - this.drag.start.y;
    if (!this.drag.moved) {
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
      this.putTexts(from.texts, (orig) => (still ? orig : { ...orig, pos: by(orig.pos) }));
      this.drawAreas(this.drag);
    }
    this.ctx.refresh();
  }

  /** The drag turns out to hold rooms whole: from here on their outline moves, and the map is left alone. */
  private startCarry(whole: WholeRooms, start: Vec2, at: Vec2): void {
    const { doc } = this.ctx, ids = this.ctx.selected(), house = this.ctx.along(), goes = house?.open.ids ?? ids, boards = house?.open.boards ?? [];
    const { clip } = roomShape(doc, whole), has = new Set(pruneSelection(doc, goes));
    const walls = doc.walls.filter((w) => has.has(w.id)), segments = walls.flatMap(segmentsOf);
    this.drag = null;
    const middles = [...doc.objects, ...doc.lights, ...namesOf(doc), ...notesOf(doc)].filter((x) => has.has(x.id)).map((x) => x.pos);
    // What lies off the map already must not push the rooms around.
    const box = boxAround(clip, [...segments.flatMap(({ a, b }) => partOnMap(a, b, doc) ?? []), ...onMap(doc, middles), ...boards.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }])]);
    this.carry = {
      ids, rooms: whole.rooms, turn: moveBy({ x: 0, y: 0 }), d: { x: 0, y: 0 }, outline: roomOutline(clip), box,
      block: { box: blockBox(doc, goes, walls, boards), middles }, house, corners: house ? cornersOf(house) : [], at: start, start,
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
    const corners: Corner[] = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, ...putCorners(c.turn, c.corners)];
    const d = clampDelta(corners, want, doc.width, doc.height);
    if (d.x === c.d.x && d.y === c.d.y) return;
    c.d = d;
    this.ctx.movePreviewCopy(d);
  }

  /** Turns the outline where it is, as letting go here and then turning would. */
  private turnCarry(way: TurnWay): void {
    const c = this.carry!, { block } = c, now = andThen(c.turn, moveBy(c.d));
    const turned = (corners: Corner[]) => turnOnMap(this.ctx.doc, putBox(now, block.box), block.middles.map((q) => putPoint(now, q)), way, putCorners(now, corners));
    const p = turned(c.corners);
    if (!p) {
      const { house } = c, tight = turned([]) && house?.others.find((o) => !turned(cornersOf({ ...house, others: [o] })));
      return this.ctx.notify(tight ? `There is no room for this on ${tight.floor.name}` : NO_ROOM.notice);
    }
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
      const why = refusal(wallsLayer(doc));
      this.ctx.notify(why?.notice ?? 'The rooms changed while you dragged them, so nothing moved', why?.blocked);
      return false;
    }
    const h = houseToMove(this.ctx), placed = placeItems(doc, h?.open.ids ?? ids, p, newId, h?.open);
    return !placed || this.ctx.applyPlaced(h && !('notice' in placed) ? alongWith(placed, h, p, newId) : placed);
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
   * squares, except that one object alone lands on the half-square grid. `free` doesn't snap, but for a room's
   * wall alone, which stays on the squares. Names and notes go along with any of these, and by themselves don't snap.
   * Scatter areas hold everything to half squares, as their trees lie half a square apart; with nothing but paths
   * beside them they stay on the map.
   */
  private dragStep(d: Vec2, free: boolean): Vec2 {
    const { objects, lights, paths, walls, texts } = this.drag!.from, { doc } = this.ctx, areas = this.draggedAreas(this.drag!).length;
    if (walls.size) {
      const [wall] = walls.values(), alone = walls.size + objects.size + lights.size + paths.size + texts.size + areas === 1;
      const raw = free && !(alone && wall.room && unitEdges(wall)) ? d : { x: Math.round(d.x), y: Math.round(d.y) };
      const step = clampDelta([...walls.values()].flatMap((w) => w.points), areas ? halves(raw) : raw, doc.width, doc.height);
      return areas ? withinHalves(step) : step;
    }
    if (areas) {
      if (objects.size + lights.size + texts.size) return halves(d);
      return withinHalves(clampDelta(this.cornersOf(this.drag!), halves(d), doc.width, doc.height));
    }
    if (free || !(objects.size + lights.size + paths.size)) return d;
    if (objects.size === 1 && !lights.size && !paths.size) {
      const [{ pos: from }] = objects.values();
      return { x: snapHalf(from.x + d.x) - from.x, y: snapHalf(from.y + d.y) - from.y };
    }
    return halves(d);
  }

  /** Live reshape or slide: the map holds the edited walls until release. */
  private moveEdit(e: ToolPointer): void {
    const ed = this.edit!;
    const d = { x: e.grid.x - ed.start.x, y: e.grid.y - ed.start.y }, what = ed.what, free = this.ctx.free(e.alt);
    if (what.kind === 'corner') {
      // Snapped, it goes to the grid corner nearest to the pointer; free, it keeps the pointer's distance from the press.
      const [{ wallId, index }] = what.refs, p = clampToMap(free ? movedBy(what.orig.get(wallId)!.points[index], d) : snapPoint(e.grid, { free }), this.ctx.doc);
      this.putWalls(what.orig, (orig) => {
        const idx = what.refs.filter((r) => r.wallId === orig.id).map((r) => r.index);
        if (idx.every((i) => orig.points[i].x === p.x && orig.points[i].y === p.y)) return orig;
        const { room: _room, ...rest } = orig;
        return { ...rest, points: orig.points.map((q, i) => (idx.includes(i) ? { ...p } : q)), kinds: [...orig.kinds] };
      });
    } else this.putSlide(what, slideOpeningTo({ ...this.ctx.doc, walls: what.walls }, what.id, d, free)!);
    this.ctx.refresh();
  }

  /** Shows a door, window or opening where it is slid to, still picked: its id names its place. False when something else changed the walls meanwhile, which then stay. */
  private putSlide(what: Slide, to: Slide['now']): boolean {
    if (this.ctx.doc.walls !== what.now.walls) return false;
    this.ctx.doc.walls = to.walls;
    if (to.id !== what.now.id) this.ctx.select([to.id]);
    what.now = to;
    return true;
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

  /** Gives each name and note in `stored` the place and angle that `f` of its stored version has; a key may have sized it meanwhile. The lists change as new ones: the screen sees that by reference. */
  private putTexts(stored: Held['texts'], f: (orig: MapName | MapNote) => MapName | MapNote): void {
    const { doc } = this.ctx, put = <T extends MapName | MapNote>(x: T): T => {
      const orig = stored.get(x.id), to = orig && f(orig);
      return to ? { ...x, pos: to.pos, ...('rotation' in to && { rotation: to.rotation }) } : x;
    };
    if (namesOf(doc).some((n) => stored.has(n.id))) doc.names = { ...doc.names, items: namesOf(doc).map(put) };
    if (notesOf(doc).some((n) => stored.has(n.id))) doc.notes = { ...doc.notes, items: notesOf(doc).map(put) };
  }

  /** The scatter areas being dragged that are still on the map, as it has them. */
  private draggedAreas({ areas }: NonNullable<SelectTool['drag']>): ScatterArea[] {
    return areas.size ? (this.ctx.doc.scatter ?? []).filter((a) => areas.has(a.id)) : [];
  }

  private cornersOf(d: NonNullable<SelectTool['drag']>): Vec2[] {
    return (d.corners ??= areaCorners([...areaBoxes({ ...this.ctx.doc, scatter: this.draggedAreas(d) }).values()].map((b) => putBox(d.turned, b))));
  }

  /** Shows the dragged scatter areas where the drag has them. */
  private drawAreas({ areas, drawn, delta }: NonNullable<SelectTool['drag']>): void {
    if (!areas.size) return;
    if (drawn) this.ctx.shiftAreas({ ids: areas, by: { x: delta.x - drawn.off.x, y: delta.y - drawn.off.y }, as: drawn.as });
    else this.ctx.shiftAreas(delta.x || delta.y ? { ids: areas, by: delta } : null);
  }

  /** The map as a drag shows it: with the scatter areas where they are drawn. */
  private shown(): MapDoc {
    const { doc } = this.ctx, d = this.drag;
    if (!d?.areas.size) return doc;
    const p = andThen(d.turned, moveBy(d.delta));
    return { ...doc, scatter: (doc.scatter ?? []).flatMap((a) => (d.areas.has(a.id) ? placedArea(doc, a, p) ?? [] : [a])) };
  }

  onAlt(held: boolean, shift = false): void {
    this.placing.setAlt(held);
    if (this.at) this.at = { ...this.at, alt: held, shift };
  }

  onPointerLeave(): void {
    this.placing.hide();
    this.at = this.under = null;
    this.look = 'default';
    this.ctx.setHover(null);
  }

  cursor(): string {
    const { at, ctx } = this, inHand = !!this.setDown || !!this.placeAsset;
    if (!at || at.held || inHand || this.down || this.carry || this.drag || this.edit || this.side.active) {
      ctx.setHover(null);
      if (inHand) this.look = 'crosshair';
      else if (this.side.active) this.look = ACROSS[this.side.dir!];
      else if (this.carry || this.drag || this.edit) this.look = 'move';
      else if (this.box?.moved) this.look = 'default';
      return this.look;
    }
    const hits = this.hitsUnder(at), id = this.wouldPick(at, hits);
    ctx.setHover(id !== null && !ctx.selected().includes(id) ? id : null);
    return (this.look = this.lookOver(at, hits));
  }

  /** What lies under the pointer: worked out anew only when it is at another place, or the zoom or the map changed. */
  private hitsUnder({ grid: { x, y } }: ToolPointer): Iterable<Hit> {
    const { ctx } = this, zoom = ctx.pxPerSquare(), { revision } = ctx.history, u = this.under;
    if (u && u.x === x && u.y === y && u.zoom === zoom && u.revision === revision) return u.hits;
    this.under = { x, y, zoom, revision, hits: kept(hitsAt(ctx, { x, y })) };
    return this.under.hits;
  }

  /** What a click there adds to the selection or picks; null for nothing. */
  private wouldPick(at: ToolPointer, hits: Iterable<Hit>): string | null {
    if (at.alt && !at.shift) return beneath(hits, this.ctx.selected());
    const [hit] = hits;
    if (!hit) return null;
    return at.shift && hit.kind === 'opening' ? openingById(this.ctx.doc, hit.id)!.wallId : hit.id;
  }

  /** How the pointer looks there: as what a drag would do to what is picked or to a room's side, else as for a click. */
  private lookOver(at: ToolPointer, hits: Iterable<Hit>): string {
    if (!at.shift && this.onPickedRooms(at.grid, hits)) return 'move';
    const [hit] = hits;
    if (!hit) return 'default';
    const side = hit.kind === 'wall' && this.takesSide(at, hit.id) ? sideOf(this.ctx.doc, hit.id) : null;
    if (side) return ACROSS[side.dir];
    return !at.shift && hit.kind !== 'roof' && this.ctx.selected().includes(hit.id) ? 'move' : 'pointer';
  }

  onPointerUp(e: ToolPointer): void {
    this.at = e;
    const { down } = this, click = this.drag?.click;
    if (click) {
      this.drag = null;
      this.press(click);
    }
    if (this.box) this.endBox(this.box);
    this.commitPending();
    if (down?.under && !down.moved) this.pickBeneath(down.at.grid, down.under);
  }

  /** Selects the next thing down at `p` after the topmost one that was picked `before`, and the top one after the last. */
  private pickBeneath(p: Vec2, before: string[]): void {
    const id = beneath(hitsAt(this.ctx, p), before);
    if (id !== null) this.ctx.select([id]);
  }

  /** Goes to the text of a name or note; else picks the whole room under the pointer, or every room under a roof. Both clicks have done their own work by now. */
  onDoubleClick(e: ToolPointer): void {
    // Two quick Alt-clicks go two things down.
    if (this.clicks < 2 || e.alt) return;
    const { doc } = this.ctx, hit = hitAt(this.ctx, e.grid);
    if (hit?.kind === 'name' || hit?.kind === 'note') return this.ctx.editText(hit.id);
    if (hit && hit.kind !== 'roof' && !this.isRoomWall(hit)) return;
    const at = roomsAt(doc, e.grid), ids = pickRooms(doc, at.length || !hit ? at : roomsBeside(doc, e.grid));
    if (ids.length) this.ctx.select([...new Set([...(e.shift ? this.ctx.selected().filter((id) => !isOpeningId(id)) : []), ...ids])]);
  }

  private isRoomWall(hit: Hit): boolean {
    const ids = hit.kind === 'corner' ? hit.refs.map((r) => r.wallId) : hit.kind === 'wall' ? [hit.id] : [];
    return this.ctx.doc.walls.some((w) => w.room && ids.includes(w.id));
  }

  commitPending(): boolean {
    this.down = null;
    this.dropBox();
    const carried = this.endCarry();
    if (carried) return !this.landCarry(carried);
    if (this.side.active) return !this.side.land();
    const ed = this.edit;
    this.edit = null;
    if (ed) {
      const { what } = ed;
      if (what.kind === 'corner') {
        const cmds = this.restoreWalls(what.orig, 'Reshape wall');
        if (cmds.length) this.ctx.history.apply(batch('Reshape wall', cmds));
      } else {
        const { now } = what;
        if (this.putSlide(what, what) && now.id !== what.id) this.ctx.applyPlaced({ command: setWalls(now.walls, `Move ${openingById(this.ctx.doc, what.id)!.kind}`), ids: [now.id], ground: [] });
      }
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
    const written = [...namesOf(this.ctx.doc), ...notesOf(this.ctx.doc)].flatMap((x) => {
      const was = d.before.texts.get(x.id), rotation = 'rotation' in x ? x.rotation : undefined;
      const same = !was || (x.pos.x === was.pos.x && x.pos.y === was.pos.y && rotation === ('rotation' in was ? was.rotation : undefined));
      return same ? [] : [[x.id, { pos: x.pos, ...(rotation !== undefined && { rotation }) }] as const];
    });
    this.putTexts(d.before.texts, (orig) => orig);
    if (written.length) cmds.push(placeTexts(new Map(written)));
    if (d.areas.size) this.ctx.shiftAreas(null);
    const gone = new Set<string>(), p = andThen(d.turned, moveBy(d.delta));
    for (const a of this.draggedAreas(d)) {
      const to = placedArea(this.ctx.doc, a, p);
      if (!to) gone.add(a.id);
      if (to !== a) cmds.push(replaceArea(a, to, 'Move'));
    }
    // A drag that ends where it began (after snapping) records nothing.
    if (cmds.length) this.ctx.history.apply(batch(d.before.paths.size || d.before.walls.size || d.before.lights.size || d.before.texts.size || d.areas.size ? 'Move' : 'Move objects', cmds));
    if (gone.size) this.ctx.select(this.ctx.selected().filter((id) => !gone.has(id)));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    this.down = null;
    this.dropBox();
    this.putBack();
    this.placeAsset = null;
    this.stopSetDown();
    this.onPointerLeave();
  }

  /** Puts everything being dragged or reshaped back where it was; false when there was nothing. */
  private putBack(): boolean {
    if (this.endCarry() || this.side.drop()) return true;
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
      this.putTexts(before.texts, (orig) => orig);
      if (this.drag.areas.size) this.ctx.shiftAreas(null);
    }
    const what = this.edit?.what;
    if (what?.kind === 'corner') this.putWalls(what.orig, (orig) => orig);
    else if (what) this.putSlide(what, what);
    this.drag = this.edit = null;
    this.ctx.refresh();
    return true;
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      this.down = null;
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
    // What a key acted on stays picked when it is let go.
    if (action && this.down) this.down.under = null;
    if (action && this.placing.act(action, k.repeat)) return true;
    // A key held down doesn't spin a house, as in `actOnPicked`.
    if (way) return (k.repeat && (!!this.setDown || !!this.carry || turnsOnce(this.ctx, way))) || this.turn(way);
    // The panel is about the rooms being set down, not about what is still selected. What is being carried only turns.
    if (this.setDown || this.carry) return false;
    // A drag ends here, as its own step: Undo then brings things back to where the drag had them.
    // When it can't land, a notice has said why, and that is all.
    return action !== null && actOnPicked(this.ctx, action, false, action === 'delete' ? () => !this.commitPending() : undefined);
  }

  /**
   * Turns or mirrors what is in the hand, the outline that is being set down or dragged, or else what is selected. A drag goes on
   * afterwards. False when there is nothing to turn.
   */
  turn(way: TurnWay): boolean {
    if (this.placing.turn(way)) return true;
    // A room's side being dragged ends here, as its own step.
    if (!this.side.land()) return true;
    if (this.setDown) this.turnSetDown(way);
    else if (this.carry) this.turnCarry(way);
    else {
      const { drag, box } = this;
      if (drag?.moved) {
        // Never a whole house: that is carried.
        const turned = turnItems(this.shown(), this.ctx.selected(), way, newId);
        if (!turned) return false;
        if ('notice' in turned) this.ctx.applyPlaced(turned);
        else this.turnDrag(turned);
        return true;
      }
      let turned: Placed | null = turnPicked(this.ctx, way);
      if (!turned) return false;
      // A corner being moved ends here, as its own step.
      if (this.edit && !('notice' in turned)) {
        this.commitPending();
        turned = turnPicked(this.ctx, way) ?? turned;
      }
      if (!this.ctx.applyPlaced(turned)) return true;
      const ids = this.ctx.selected();
      if (drag) this.hold(ids, drag.start, drag.alt);
      if (box) box.before = box.base = ids;
    }
    return true;
  }

  /** Turns what is being dragged where it is now. It is one step with the drag, recorded when that ends. */
  private turnDrag(turned: Exclude<Turned, Refusal>): void {
    const d = this.drag!, { pushed } = turned, { doc } = this.ctx, { scatter } = doc;
    if (scatter) doc.scatter = [...scatter];
    turned.command.do(doc);
    if (scatter) doc.scatter = scatter;
    if (d.areas.size) this.turnAreas(d, turned);
    d.from = this.held(d.ids);
    // Back under the pointer at its next step, also when the edge of the map had stopped it or pushed it back.
    d.start = { x: d.start.x + d.delta.x + pushed.x, y: d.start.y + d.delta.y + pushed.y };
    d.delta = { x: 0, y: 0 };
    this.drawAreas(d);
    d.rest = this.dragStep({ x: d.at.x - d.start.x, y: d.at.y - d.start.y }, this.ctx.free(d.alt));
    this.ctx.refresh();
  }

  /** Turns the drawing of the dragged scatter areas: whole, also where they lie over the edge of the map now, as they can come back. */
  private turnAreas(d: NonNullable<SelectTool['drag']>, { by, pushed }: Exclude<Turned, Refusal>): void {
    const { doc } = this.ctx;
    // Without a quarter turn they are all over the edge, and other things turned by themselves.
    d.turned = andThen(andThen(d.turned, moveBy(d.delta)), by ?? moveBy(halves(pushed)));
    d.corners = undefined;
    const off = beyondHalves(clampDelta(this.cornersOf(d), { x: 0, y: 0 }, doc.width, doc.height)), p = andThen(d.turned, moveBy(off));
    d.drawn = { off, as: new Map(this.draggedAreas(d).map((a) => [a.id, placedArea(doc, a, p) ?? { ...a, mask: emptyMask(doc) }])) };
  }

  /** Takes `asset` in the hand, upright and at its own size, until a click places it. */
  startPlacing(asset: AssetId): void {
    // As in `onPointerDown`: a drag whose release never arrived ends here.
    this.commitPending();
    // As when a wall is begun: Delete is then not for something picked before.
    this.ctx.select([]);
    this.placeAsset = asset;
    this.onPlacingChange();
  }

  /** Places what is in the hand at `at`. It stays in the hand with `keep`, or, after a notice, when its layer takes nothing. */
  private place(at: Pick<ToolPointer, 'grid' | 'alt'>, keep: boolean): void {
    if (this.placing.place(at) && !keep) this.stopPlacing();
  }

  /** Lets go of what is in the hand at `grid`: it is placed there once, snapped as its preview was. */
  drop(grid: Vec2): void {
    this.place({ grid, alt: this.placing.alt }, false);
    this.stopPlacing();
  }

  /** Ends place mode and tells the app, so the art panel and hint update. */
  stopPlacing(): void {
    if (!this.placeAsset) return;
    this.placeAsset = null;
    this.onPlacingChange();
  }

  /** Shows the outline of copied rooms under the pointer, first at `at`, until a click says where they go; for a saved room, its picture too. */
  startSetDown(clip: Clip, at: Vec2, land: (clip: Clip, at: Vec2) => boolean, picture?: Omit<HandPicture, 'turned'>): void {
    this.stopPlacing();
    this.setDown = { clip, at, land, picture };
    this.showSetDown();
    this.onPlacingChange();
  }

  private showSetDown(): void {
    const { clip, at, picture } = this.setDown!;
    this.ctx.setPreviewCopy(outlineOf(clip));
    this.ctx.setPreviewPicture(picture ? { ...picture, ...(clip.turned && { turned: clip.turned }) } : null);
    this.moveSetDown(at);
  }

  /** Sets down what is in the hand; with `keep` it stays there for another. */
  landAt(at: Vec2, keep = false): void {
    const s = this.setDown;
    if (!s) return;
    this.moveSetDown(at);
    if (s.land(s.clip, at) && !keep) this.stopSetDown();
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
    this.showSetDown();
  }

  /** Drops the outline without pasting anything; false when there was none. */
  stopSetDown(): boolean {
    if (!this.setDown) return false;
    this.setDown = null;
    this.ctx.setPreviewCopy(null);
    this.ctx.setPreviewPicture(null);
    this.onPlacingChange();
    return true;
  }
}
