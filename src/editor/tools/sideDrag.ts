import { moveSide, sideOf, sideRange, sideShape, type RoomSide } from '../../model/roomSide';
import type { RoomState, Vec2, Wall } from '../../model/types';
import { newId, type ToolContext, type ToolPointer } from './tool';

/** Drags a room's side by one of its walls. The map stays as it is until it lands: an outline and the size show what will be. */
export class SideDrag {
  private held: {
    side: RoomSide;
    /** The wall it is held by, and where along the side. */
    wall: Wall;
    row: number;
    rooms: RoomState;
    start: Vec2;
    /** What is shown: how far the side may go, the step it is at and the size then. Null until it is dragged. */
    shown: { min: number; max: number; by: number; size: string } | null;
  } | null = null;

  constructor(private ctx: ToolContext) {}

  get active(): boolean {
    return this.held !== null;
  }

  /** The way the side runs: 'v' goes left and right. Null when none is held. */
  get dir(): 'h' | 'v' | null {
    return this.held?.side.dir ?? null;
  }

  /** Takes hold of the side that wall stands on; false when it stands on none. */
  start(e: ToolPointer, wallId: string): boolean {
    const { doc } = this.ctx, side = sideOf(doc, wallId);
    if (!side) return false;
    const wall = doc.walls.find((w) => w.id === wallId)!, along = side.dir === 'v' ? 'y' : 'x', ends = wall.points.map((p) => p[along]);
    // A press just past the wall's end still holds that wall.
    const row = Math.max(Math.min(...ends), Math.min(Math.max(...ends) - 1, Math.floor(e.grid[along])));
    this.held = { side, wall, row, rooms: doc.rooms!, start: e.grid, shown: null };
    return true;
  }

  /** The first call is for a pointer that has moved far enough to be dragging. */
  move(e: ToolPointer): void {
    const h = this.held;
    if (!h) return;
    const { doc } = this.ctx, { side, start } = h, across = side.dir === 'v' ? 'x' : 'y';
    if (!this.stands()) return;
    const { min, max } = h.shown ?? sideRange(doc, side), by = Math.max(min, Math.min(max, Math.round(e.grid[across] - start[across])));
    if (by !== h.shown?.by) {
      const { outline, size } = sideShape(doc, side, by, true);
      h.shown = { min, max, by, size: `${size.w} × ${size.h}` };
      this.ctx.setPreviewCopy(outline);
    }
    this.ctx.setPreviewLabel({ text: h.shown!.size, at: e.grid });
  }

  /** Lets the side go where it is shown, if one is held. False, after a notice, when it can't be there and everything stays as it was. */
  land(): boolean {
    const h = this.held, by = h?.shown?.by;
    if (h && by) {
      if (!this.stands()) return false;
      this.drop();
      return this.ctx.applyPlaced(moveSide(this.ctx.doc, h.side, by, newId, h.row));
    }
    this.drop();
    return true;
  }

  /** Lets go without moving anything; false when nothing was held. */
  drop(): boolean {
    const h = this.held;
    if (!h) return false;
    this.held = null;
    if (h.shown) {
      this.ctx.setPreviewCopy(null);
      this.ctx.setPreviewLabel(null);
    }
    return true;
  }

  /** Whether the rooms are as they were when the side was taken hold of. If not, it is dropped with a word: something else changed the map meanwhile. */
  private stands(): boolean {
    const { doc } = this.ctx, h = this.held!;
    if (doc.rooms === h.rooms && doc.walls.includes(h.wall)) return true;
    this.drop();
    this.ctx.notify('The rooms changed while you dragged the wall, so nothing moved');
    return false;
  }
}
