import { addWall, placeOpening, setSegmentKind } from '../../model/commands';
import { clampToMap, distToSegment, openingSpan, segmentsOf, snapPoint } from '../../model/geometry';
import type { Vec2, WallKind } from '../../model/types';
import { DEFAULT_WALL_LOOK, type WallLook } from '../../model/wallLook';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';

/** Squares: how close a click must be to a segment to convert it. */
export const SEGMENT_HIT = 0.2;
/** Squares from an opening's end within which a click starts a wall there instead of closing the opening. */
const OPENING_END = 0.25;

export { distToSegment };

/** Click to add points, Enter or double-click to finish, Esc to cancel. */
export class WallTool implements Tool {
  readonly id = 'wall';
  kind: WallKind = 'wall';
  /** Style and thickness of the walls drawn next. */
  look: WallLook = { ...DEFAULT_WALL_LOOK };
  private points: Vec2[] = [];

  constructor(private ctx: ToolContext) {}

  /** What a new wall is made of. Opening may be chosen while a wall is being drawn; the wall stays a wall. */
  private get drawKind(): WallKind {
    return this.kind === 'opening' ? 'wall' : this.kind;
  }

  onPointerDown(e: ToolPointer): void {
    if (e.button !== 0) return;
    if (this.points.length === 0 && !this.ctx.useLayer('walls')) return;
    if (this.points.length === 0 && this.kind !== 'wall' && this.convertSegment(e.grid)) return;
    if (this.points.length === 0 && this.kind === 'wall' && this.closeOpening(e.grid)) return;
    if (this.points.length === 0 && this.kind === 'opening') {
      // On its own an opening would be an invisible wall.
      this.ctx.notify('Click a wall to make an opening');
      return;
    }
    const p = clampToMap(snapPoint(e.grid, { free: this.ctx.free(e.alt) }), this.ctx.doc);
    const last = this.points[this.points.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) return;
    this.points.push(p);
    this.ctx.setPreviewWall(this.points, this.drawKind);
  }

  onPointerMove(e: ToolPointer): void {
    if (this.points.length === 0) return;
    const p = clampToMap(snapPoint(e.grid, { free: this.ctx.free(e.alt) }), this.ctx.doc);
    this.ctx.setPreviewWall([...this.points, p], this.drawKind);
  }

  onPointerUp(_e: ToolPointer): void {}

  onDoubleClick(): void {
    this.finish();
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Enter') {
      this.finish();
      return true;
    }
    if (k.key === 'Escape') {
      this.cancel();
      return true;
    }
    return false;
  }

  cancel(): void {
    this.points = [];
    this.ctx.setPreviewWall(null, this.kind);
  }

  commitPending(): boolean {
    const dropped = this.points.length > 0;
    this.cancel();
    return dropped;
  }

  /** Makes a wall of what is drawn; a single point goes on waiting for the next. */
  finishPending(): void {
    if (this.points.length > 1) this.finish();
  }

  private finish(): void {
    const pts = this.points;
    this.cancel();
    if (pts.length < 2) return;
    this.ctx.history.apply(addWall({ id: newId(), points: pts, kinds: new Array(pts.length - 1).fill(this.drawKind), style: this.look.style, thickness: this.look.thickness }));
    this.ctx.refresh();
  }

  /** Turns the opening under `p` back into wall; near its ends a new wall starts instead. */
  private closeOpening(p: Vec2): boolean {
    for (const w of this.ctx.doc.walls) {
      const segs = segmentsOf(w);
      for (let i = 0; i < segs.length; i++) {
        const { a, b, kind } = segs[i];
        if (kind !== 'opening' || distToSegment(p, a, b) > SEGMENT_HIT) continue;
        if (Math.min(Math.hypot(p.x - a.x, p.y - a.y), Math.hypot(p.x - b.x, p.y - b.y)) < OPENING_END) continue;
        this.ctx.history.apply(setSegmentKind(w.id, i, 'wall'));
        this.ctx.refresh();
        return true;
      }
    }
    return false;
  }

  private convertSegment(p: Vec2): boolean {
    for (const w of this.ctx.doc.walls) {
      const segs = segmentsOf(w);
      for (let i = 0; i < segs.length; i++) {
        if (distToSegment(p, segs[i].a, segs[i].b) <= SEGMENT_HIT) {
          if (segs[i].kind !== this.kind) {
            const span = openingSpan(segs[i].a, segs[i].b, p);
            this.ctx.history.apply(span ? placeOpening(w.id, i, span.start, span.end, this.kind) : setSegmentKind(w.id, i, this.kind));
          }
          this.ctx.refresh();
          return true;
        }
      }
    }
    return false;
  }
}
