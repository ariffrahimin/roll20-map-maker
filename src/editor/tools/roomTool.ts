import { TOOL_ACTIONS } from '../keymap';
import { caveWithout } from '../../model/caves';
import { batch, paintGround, setCave, setGroundSlot, setRooms } from '../../model/commands';
import { clampToMap, snapPoint } from '../../model/geometry';
import { readGroundRect, writeGroundRect, type GroundRect } from '../../model/mapDoc';
import { dragBox } from '../../model/roomBox';
import { planRoomChange, roomsOf } from '../../model/rooms';
import { applyEdgeChanges } from '../../model/roomWalls';
import { DEFAULT_WALL_LOOK, type WallLook } from '../../model/wallLook';
import { fillSquares, inMap, polygonSquares, rectSquares, squareAt, type Square } from '../../model/squares';
import type { Command } from '../../model/history';
import { MASK_PX_PER_SQUARE, type AssetId, type PaintLayer, type RoomState, type Vec2 } from '../../model/types';
import { CaveBrush, type CaveSettings } from './caveBrush';
import { floorSlotFor } from '../../model/floorSlot';
import { isClick, newId, showBox, type Tool, type ToolContext, type ToolPointer } from './tool';
import { ensureGround, roofsLayer } from '../../model/layers';
import { roofCode, withRoofs, type RoofMaterial } from '../../model/roofs';
import { pickedAfter } from '../../model/wholeRooms';

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

export type RoomShape = 'box' | 'shape' | 'cave';

/** What new rooms and caves get at first. */
const FLOOR = 'starter:flagstone', CAVE_FLOOR = 'starter:cave-rock';

/**
 * Drag a box or click an orthogonal outline to make a room: floor plus walls. Alt-drag erases. The Cave shape
 * digs caves instead (see CaveBrush).
 */
export class RoomTool implements Tool, CaveSettings {
  readonly id = 'room';
  floor: AssetId | null = FLOOR;
  /** Style and thickness of the walls rooms are made with. */
  look: WallLook = { ...DEFAULT_WALL_LOOK };
  /** The roof new rooms get; null for none (which also clears roofs a room is drawn over). */
  roof: RoofMaterial | null = null;
  caveFloor: AssetId | null = CAVE_FLOOR;
  caveWidth = 3;

  private shown: RoomShape = 'box';
  private cave: CaveBrush;
  private box: { start: Vec2; erase: boolean } | null = null;
  private points: Vec2[] = [];
  /** Where the pointer last was while drawing an outline. */
  private at: Vec2 = { x: 0, y: 0 };

  /** These textures are no longer in the Library. */
  letGoOf(gone: ReadonlySet<AssetId>): void {
    if (this.floor && gone.has(this.floor)) this.floor = FLOOR;
    if (this.caveFloor && gone.has(this.caveFloor)) this.caveFloor = CAVE_FLOOR;
  }

  constructor(private ctx: ToolContext) {
    this.cave = new CaveBrush(ctx, this);
  }

  get shape(): RoomShape {
    return this.shown;
  }
  /** Changing it drops whatever was half drawn. */
  set shape(s: RoomShape) {
    if (s === this.shown) return;
    this.cancel();
    this.shown = s;
  }

  /** Rock over everything outside caves and rooms, or only around caves. */
  fillMap(on: boolean): void {
    this.cave.fillMap(on);
  }

  onPointerDown(e: ToolPointer): void {
    if (this.shape === 'cave') return this.cave.onPointerDown(e);
    if (e.button !== 0) return;
    // A room's floor and walls go on the paint layer used last and the walls layer: both must be open.
    if (!this.box && this.points.length === 0 && !this.layers()) return;
    if (this.shape === 'box' || e.alt) {
      this.cancel();
      this.box = { start: e.grid, erase: e.alt };
      showBox(this.ctx, this.boxTo(e.grid), e.grid);
      return;
    }
    this.at = e.grid;
    const first = this.points[0];
    const q = this.next();
    if (this.points.length >= 3 && first && q.x === first.x && q.y === first.y) {
      this.finish();
      return;
    }
    const last = this.points[this.points.length - 1];
    if (last && last.x === q.x && last.y === q.y) return;
    if (!last) this.ctx.select([]);
    this.points.push(q);
    this.showOutline();
  }

  onPointerMove(e: ToolPointer): void {
    if (this.shape === 'cave') this.cave.onPointerMove(e);
    else if (this.box) showBox(this.ctx, this.boxTo(e.grid), e.grid);
    else if (this.points.length) {
      this.at = e.grid;
      this.showOutline();
    }
  }

  onPointerUp(e: ToolPointer): void {
    if (this.shape === 'cave') return this.cave.onPointerUp();
    const b = this.box, squares = b && this.boxTo(e.grid);
    if (!b) return;
    this.box = null;
    showBox(this.ctx, null);
    if (squares) this.apply(rectSquares(squares.from, squares.to), b.erase ? 'erase' : 'add');
  }

  onPointerLeave(): void {
    this.cave.leave();
  }

  onDoubleClick(): void {
    this.finish();
  }

  onKey(k: KeyboardEvent): boolean {
    if (this.shape === 'cave') return this.cave.onKey(k);
    if (k.key === 'Enter' && this.points.length) {
      this.finish();
      return true;
    }
    if (k.key === 'Escape' && (this.box || this.points.length)) {
      this.cancel();
      return true;
    }
    const action = this.ctx.keyAction(k);
    // A wall that is picked must not turn or go while a room is dragged out against it: the room would have a gap there.
    if (this.box && action && TOOL_ACTIONS.has(action)) return true;
    return action === 'delete' && this.takeBack();
  }

  /** Whether a room's box is being dragged out. */
  get dragging(): boolean {
    return this.box !== null;
  }

  get drawing(): boolean {
    return this.points.length > 0;
  }

  takeBack(): boolean {
    if (!this.points.length) return false;
    this.points.pop();
    this.showOutline();
    return true;
  }

  cancel(): void {
    this.cave.cancel();
    this.box = null;
    this.points = [];
    showBox(this.ctx, null);
    this.ctx.setPreviewWall(null, 'wall');
  }

  commitPending(keepDrawing = false): boolean {
    // Undo and save come through here mid-hover: the cave's brush circle stays.
    if (this.shape === 'cave') return this.cave.drop();
    if (keepDrawing) return false;
    const dropped = this.box !== null || this.points.length > 0;
    this.cancel();
    return dropped;
  }

  land(): void {
    if (this.shape === 'cave') this.cave.onPointerUp();
  }

  /** A cave being dug is made. An outline is no room yet: it stays, to go on with. */
  finishPending(): void {
    this.land();
    if (!this.points.length) this.commitPending();
  }

  /** The corner a click at the pointer adds: from the second one on, only along the axis with the larger movement. */
  private next(): Vec2 {
    const p = clampToMap(snapPoint(this.at, { free: false }), this.ctx.doc);
    const last = this.points[this.points.length - 1];
    if (!last) return p;
    return Math.abs(p.x - last.x) >= Math.abs(p.y - last.y) ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
  }

  private showOutline(): void {
    const next = this.next(), last = this.points[this.points.length - 1];
    this.ctx.setPreviewWall(!last ? null : last.x === next.x && last.y === next.y ? [...this.points] : [...this.points, next], 'wall');
  }

  /** The box dragged to `end`: what is shown, and what letting go there makes or erases. A click erases its square and makes nothing: null. */
  private boxTo(end: Vec2): { from: Square; to: Square } | null {
    const { start, erase } = this.box!;
    if (isClick(this.ctx, start, end)) return erase ? { from: squareAt(end), to: squareAt(end) } : null;
    return dragBox(this.ctx.doc, start, end, true);
  }

  private finish(): void {
    const pts = [...this.points];
    this.cancel();
    const distinct = pts.filter((p, i) => pts.findIndex((q) => q.x === p.x && q.y === p.y) === i);
    if (distinct.length < 3) return;
    const first = pts[0], last = pts[pts.length - 1];
    if (first.x !== last.x && first.y !== last.y) pts.push({ x: first.x, y: last.y });
    this.apply(polygonSquares(this.ctx.doc, pts), 'add');
  }

  /** The paint layer for floors and the walls layer, without changing the selected layer; null (after a notice) if either is hidden or locked. */
  private layers(): { paint: PaintLayer } | null {
    const paint = this.ctx.useLayer('paint', { select: false });
    if (paint?.kind !== 'paint' || !this.ctx.useLayer('walls', { select: false })) return null;
    return { paint };
  }

  /** The rooms with the chosen roof on `squares` and nothing else changed, when all of them on the map are in rooms already; null otherwise. */
  private roofed(squares: Square[]): RoomState | null {
    const doc = this.ctx.doc, on = squares.filter((s) => inMap(doc, s)).map((s) => s.y * doc.width + s.x);
    return this.roof && doc.rooms && on.every((i) => doc.rooms!.ids[i]) ? withRoofs(doc.rooms, on, roofCode(this.roof)) : null;
  }

  /**
   * One undo step: floor, slot and room change together. Nothing is recorded when nothing changes. With a roof chosen,
   * finished rooms get that roof and stay as they are.
   */
  private apply(squares: Square[], mode: 'add' | 'erase'): void {
    const doc = this.ctx.doc;
    if (!squares.some((s) => inMap(doc, s))) return;
    const layers = this.layers();
    if (!layers) return;
    const { paint } = layers;
    const roofed = mode === 'add' ? this.roofed(squares) : null;
    const { next, added, removed } = roofed ? { next: roofed, added: [], removed: [] } : planRoomChange(doc, squares, mode, this.roof);
    const old = roomsOf(doc);
    const roofsChanged = !same(next.roofs ?? new Uint8Array(next.ids.length), old.roofs ?? new Uint8Array(old.ids.length));
    const roomsChanged = roofsChanged || !same(next.ids, old.ids) || !same(next.h, old.h) || !same(next.v, old.v);
    // Roofs are drawn on the Roofs layer: a locked one refuses the change, a hidden one takes it out of sight.
    const roofs = roofsChanged ? roofsLayer(doc) : null;
    if (roofs?.locked) {
      this.ctx.notify(`${roofs.name} is locked`, roofs.id);
      return;
    }
    const cmds: Command[] = [];
    let rect: GroundRect | null = null;
    if (mode === 'add' && !roofed) {
      const ground = this.floor ? ensureGround(doc, paint) : null;
      const f = this.floor && ground ? floorSlotFor(doc, this.floor, ground) : null;
      if (this.floor && ground && f) {
        // Paint on the map to learn what changes, then put it back: the command redoes it.
        const bounds = this.boundsOf(squares);
        if (bounds) {
          const before = readGroundRect(doc, bounds, ground);
          fillSquares(doc, squares, f.slot, ground);
          const after = readGroundRect(doc, bounds, ground);
          writeGroundRect(doc, bounds, before, ground);
          if (!same(before[0], after[0]) || !same(before[1], after[1])) {
            rect = bounds;
            if (f.assign) cmds.push(setGroundSlot(f.slot, this.floor, paint.id));
            cmds.push(paintGround(bounds, before, after, paint.id));
          } else if (f.assign) {
            cmds.push(setGroundSlot(f.slot, this.floor, paint.id));
          }
        }
      }
    }
    if (!roomsChanged && cmds.length === 0) return;
    const walls = roofed ? doc.walls : applyEdgeChanges(doc.walls, added, removed, newId, this.look);
    cmds.push(setRooms(next, walls));
    // A room takes the place of any cave under it, for good: erasing the room leaves rock.
    const cave = mode === 'add' && !roofed ? caveWithout(doc, squares) : doc.cave;
    if (cave !== doc.cave) cmds.push(setCave(cave));
    // A picked house stays picked whole, also where this room changes its walls.
    this.ctx.applyPlaced({
      command: batch(roofed ? 'Make roof' : mode === 'add' ? 'Make room' : 'Erase rooms', cmds),
      ids: pickedAfter(doc, this.ctx.selected(), next, walls),
      ground: rect ? [{ rect, layer: paint.id }] : [],
      ...(roofs?.hidden && { roofsHidden: true as const }),
    });
  }

  /** Mask area covering the in-map squares, or null if none. */
  private boundsOf(squares: Square[]): GroundRect | null {
    const doc = this.ctx.doc;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of squares) {
      if (!inMap(doc, s)) continue;
      if (s.x < x0) x0 = s.x;
      if (s.x > x1) x1 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.y > y1) y1 = s.y;
    }
    if (x0 === Infinity) return null;
    const px = MASK_PX_PER_SQUARE;
    return { mx: x0 * px, my: y0 * px, w: (x1 - x0 + 1) * px, h: (y1 - y0 + 1) * px };
  }
}
