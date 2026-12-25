import { caveWithout } from '../../model/caves';
import { batch, paintGround, setCave, setGroundSlot, setRooms } from '../../model/commands';
import { clampToMap } from '../../model/geometry';
import { readGroundRect, writeGroundRect, type GroundRect } from '../../model/mapDoc';
import { planRoomChange, roomsOf } from '../../model/rooms';
import { applyEdgeChanges } from '../../model/roomWalls';
import { DEFAULT_WALL_LOOK, type WallLook } from '../../model/wallLook';
import { fillSquares, inMap, polygonSquares, rectSquares, squareAt, type Square } from '../../model/squares';
import type { Command } from '../../model/history';
import { MASK_PX_PER_SQUARE, type AssetId, type PaintLayer, type RoomState, type Vec2 } from '../../model/types';
import { CaveBrush, type CaveSettings } from './caveBrush';
import { floorSlotFor } from '../../model/floorSlot';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';
import { ensureGround, roofsLayer } from '../../model/layers';
import { roofCode, withRoofs, type RoofMaterial } from '../../model/roofs';
import { pickedAfter } from '../../model/wholeRooms';

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

export type RoomShape = 'box' | 'shape' | 'cave';

/**
 * Drag a box or click an orthogonal outline to make a room: floor plus walls. Alt-drag erases. The Cave shape
 * digs caves instead (see CaveBrush).
 */
export class RoomTool implements Tool, CaveSettings {
  readonly id = 'room';
  floor: AssetId | null = 'starter:flagstone';
  /** Style and thickness of the walls rooms are made with. */
  look: WallLook = { ...DEFAULT_WALL_LOOK };
  /** The roof new rooms get; null for none (which also clears roofs a room is drawn over). */
  roof: RoofMaterial | null = null;
  caveFloor: AssetId | null = 'starter:cave-rock';
  caveWidth = 3;

  private shown: RoomShape = 'box';
  private cave: CaveBrush;
  private box: { start: Square; erase: boolean } | null = null;
  private points: Vec2[] = [];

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
      this.box = { start: squareAt(e.grid), erase: e.alt };
      this.showBox(this.box.start);
      return;
    }
    const p = this.snap(e.grid);
    const first = this.points[0];
    const q = this.orthogonal(p);
    if (this.points.length >= 3 && first && q.x === first.x && q.y === first.y) {
      this.finish();
      return;
    }
    const last = this.points[this.points.length - 1];
    if (last && last.x === q.x && last.y === q.y) return;
    this.points.push(q);
    this.ctx.setPreviewWall(this.points, 'wall');
  }

  onPointerMove(e: ToolPointer): void {
    if (this.shape === 'cave') this.cave.onPointerMove(e);
    else if (this.box) this.showBox(squareAt(e.grid));
    else if (this.points.length) this.ctx.setPreviewWall([...this.points, this.orthogonal(this.snap(e.grid))], 'wall');
  }

  onPointerUp(e: ToolPointer): void {
    if (this.shape === 'cave') return this.cave.onPointerUp();
    const b = this.box;
    if (!b) return;
    this.box = null;
    this.ctx.setPreviewRect(null);
    this.apply(rectSquares(b.start, squareAt(e.grid)), b.erase ? 'erase' : 'add');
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
    return false;
  }

  cancel(): void {
    this.cave.cancel();
    this.box = null;
    this.points = [];
    this.ctx.setPreviewRect(null);
    this.ctx.setPreviewWall(null, 'wall');
  }

  commitPending(): boolean {
    // Undo and save come through here mid-hover: the cave's brush circle stays.
    if (this.shape === 'cave') return this.cave.drop();
    const dropped = this.box !== null || this.points.length > 0;
    this.cancel();
    return dropped;
  }

  /** An outline is no room yet: it stays, to go on with. */
  finishPending(): void {
    if (!this.points.length) this.commitPending();
  }

  private snap(p: Vec2): Vec2 {
    return clampToMap({ x: Math.round(p.x), y: Math.round(p.y) }, this.ctx.doc);
  }

  /** From the second corner on, keeps only the axis with the larger movement. */
  private orthogonal(p: Vec2): Vec2 {
    const last = this.points[this.points.length - 1];
    if (!last) return p;
    return Math.abs(p.x - last.x) >= Math.abs(p.y - last.y) ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
  }

  private showBox(end: Square): void {
    const doc = this.ctx.doc, a = this.box!.start;
    const x0 = Math.max(0, Math.min(a.x, end.x)), y0 = Math.max(0, Math.min(a.y, end.y));
    const x1 = Math.min(doc.width - 1, Math.max(a.x, end.x)), y1 = Math.min(doc.height - 1, Math.max(a.y, end.y));
    this.ctx.setPreviewRect(x0 > x1 || y0 > y1 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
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
      this.ctx.notify(`${roofs.name} is locked`);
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
