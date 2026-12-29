import { addWall, placeOpening } from '../../model/commands';
import { clampToMap, snapPoint } from '../../model/geometry';
import { isOpen, wallsLayer } from '../../model/layers';
import { closeOpening, openingId, openingSpot, segmentsNear } from '../../model/openings';
import type { Vec2, WallKind } from '../../model/types';
import { DEFAULT_WALL_LOOK, lookOf, wallWidth, type WallLook } from '../../model/wallLook';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';

/** Squares: how close a click must be to a wall, at any zoom. */
export const SEGMENT_HIT = 0.2;
/** Screen pixels a click may be away from a wall to put a door in it, but never more than so many squares. */
const DOOR_HIT = 10, DOOR_HIT_MAX = 0.45;
/** Screen pixels: how close a click must be to the first point to close the wall there, but never more than so many squares. */
const FIRST_HIT = 8, FIRST_HIT_MAX = 0.45;

/** What to do with a door, window or opening chosen. */
export const CLICK_A_WALL: Record<Exclude<WallKind, 'wall'>, string> = {
  door: 'Click a wall to put a door in it', window: 'Click a wall to put a window in it', opening: 'Click a wall to make an opening',
  secret: 'Click a wall to hide a door in it',
};

const same = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/**
 * Click to add points; Enter, a double-click or a click on the first point finishes, Esc cancels. With Door, Window or
 * Opening chosen, a click puts one in the wall under it instead; with Wall, a click on one closes it.
 */
export class WallTool implements Tool {
  readonly id = 'wall';
  /** May change while a wall is being drawn: that one stays plain wall. */
  kind: WallKind = 'wall';
  /** Style and thickness of the walls drawn next. */
  look: WallLook = { ...DEFAULT_WALL_LOOK };
  private points: Vec2[] = [];
  /** The pointer, for what a click there would do; null when it isn't over the map. */
  private at: ToolPointer | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    this.at = e;
    if (e.button !== 0) return;
    if (!this.points.length) {
      if (!this.ctx.useLayer('walls')) return;
      if (this.convert()) return;
      if (this.kind !== 'wall') {
        if (!segmentsNear(this.ctx.doc.walls, e.grid, this.reach).length) this.ctx.notify(CLICK_A_WALL[this.kind]);
        return;
      }
      this.ctx.select([]);
    }
    const p = this.next()!, last = this.points[this.points.length - 1];
    if (last && same(last, p)) return;
    const closes = this.points.length >= 3 && same(this.points[0], p);
    this.points.push(p);
    if (closes) this.finish();
    else this.show();
  }

  onPointerMove(e: ToolPointer): void {
    this.at = e;
    this.show();
  }

  onPointerUp(_e: ToolPointer): void {}

  onPointerLeave(): void {
    this.at = null;
    this.show();
  }

  onDoubleClick(): void {
    this.finish();
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Enter') {
      this.finish();
      return true;
    }
    if (k.key === 'Escape') return this.commitPending();
    return this.ctx.keyAction(k) === 'delete' && this.takeBack();
  }

  get drawing(): boolean {
    return this.points.length > 0;
  }

  takeBack(): boolean {
    if (!this.points.length) return false;
    this.points.pop();
    this.show();
    return true;
  }

  sync(): void {
    this.show();
  }

  cancel(): void {
    this.at = null;
    this.commitPending();
  }

  commitPending(keepDrawing = false): boolean {
    if (keepDrawing) return false;
    const dropped = this.points.length > 0;
    this.points = [];
    this.show();
    return dropped;
  }

  /** Makes a wall of what is drawn; a single point goes on waiting for the next. */
  finishPending(): void {
    if (this.points.length > 1) this.finish();
  }

  private finish(): void {
    const pts = this.points;
    this.commitPending();
    // The layer may have been locked or hidden since the first point.
    if (pts.length < 2 || !this.ctx.useLayer('walls', { select: false })) return;
    this.ctx.history.apply(addWall({ id: newId(), points: pts, kinds: new Array(pts.length - 1).fill('wall'), style: this.look.style, thickness: this.look.thickness }));
    this.ctx.refresh();
  }

  /** Squares: how far from a wall a click still finds it. */
  private get reach(): number {
    return Math.min(DOOR_HIT_MAX, Math.max(SEGMENT_HIT, DOOR_HIT / this.ctx.pxPerSquare()));
  }

  /** Where a click at the pointer puts the next point; null when the pointer isn't over the map. */
  private next(): Vec2 | null {
    if (!this.at) return null;
    const { grid, alt } = this.at, [first] = this.points;
    if (this.points.length >= 3 && Math.hypot(grid.x - first.x, grid.y - first.y) <= Math.min(FIRST_HIT_MAX, FIRST_HIT / this.ctx.pxPerSquare())) return { ...first };
    return clampToMap(snapPoint(grid, { free: this.ctx.free(alt) }), this.ctx.doc);
  }

  /** The stretch of wall that a click at the pointer changes. */
  private spot(): ReturnType<typeof openingSpot> {
    return this.at && !this.points.length && isOpen(wallsLayer(this.ctx.doc)) ? openingSpot(this.ctx.doc, this.at.grid, this.reach, this.kind) : null;
  }

  /** Shows what a click at the pointer does: a wall's next point, or the wall, door, window or opening it makes. */
  private show(): void {
    const { points, ctx } = this, next = this.next(), spot = this.spot();
    if (points.length) ctx.setPreviewWall(next && !same(points[points.length - 1], next) ? [...points, next] : [...points], 'wall');
    else {
      // A closed door is as wide as the wall it was in.
      const wall = spot && this.kind === 'wall' ? ctx.doc.walls.find((w) => w.id === spot.wallId) : undefined;
      ctx.setPreviewWall(spot && [spot.a, spot.b], this.kind, wall && wallWidth(lookOf(wall)));
    }
    ctx.setPreviewDot(points.length || (this.kind === 'wall' && !spot && isOpen(wallsLayer(ctx.doc))) ? next : null);
  }

  /** Does what is shown where the pointer is over a wall; false when a click there changes none. */
  private convert(): boolean {
    const spot = this.spot(), { ctx, kind } = this;
    if (!spot) return false;
    const { wallId, index, a, b } = spot, id = openingId({ id: wallId, points: [a, b] }, 0);
    ctx.applyPlaced({
      command: kind === 'wall' ? closeOpening(ctx.doc, id, newId)! : placeOpening(wallId, index, a, b, kind),
      ids: kind === 'wall' ? [] : [id],
      ground: [],
    });
    this.show();
    return true;
  }
}
