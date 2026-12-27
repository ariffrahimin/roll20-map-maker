import { addPath, setPathPoints } from '../../model/commands';
import { smoothPath } from '../../model/pathGeometry';
import { clampPathPoint, defaultPathSettings, MAX_PATH_POINTS, PATH_STYLES, pathHitExtent } from '../../model/pathStyles';
import { pruneSelection } from '../../model/selection';
import type { AssetId, MapPath, PathSettings, Vec2 } from '../../model/types';
import { hitPath } from '../hit';
import { CLICK_SLOP, newId, type Tool, type ToolContext, type ToolPointer } from './tool';

/** Screen pixels: how close a press must be to a handle to grab it. */
const HANDLE_HIT = 8;
/** Screen pixels: a path is hit anywhere on its drawn extent, but never less than this. */
const MIN_HIT = 4;
/** Squares: a last point this close to the one before (a double-click's second click) is dropped. */
const DUPLICATE = 0.05;
const PREVIEW_ID = 'preview';

type Drag = {
  /** The path as stored when the press began: put back on Esc, and the "before" of the step. */
  orig: MapPath;
  /** The points the drag starts from (with the inserted point, for an insert). */
  base: Vec2[];
  /** Which of `base` moves. */
  point: number;
  press: { grid: Vec2; screen: Vec2 };
  moved: boolean;
  /** Pressed with Alt on a handle: released without moving, it removes the point. */
  alt?: boolean;
};

const same = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;
const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p, i) => same(p, b[i]));

/** The nearest point to `p` on segment a-b. */
function closest(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/**
 * Draws and edits paths. With no path selected, clicks add points (double-click or Enter
 * finishes, Delete or Undo takes back the last point, Esc cancels). With a path selected, its handles
 * drag points, pressing on its line inserts a point and drags it, and Alt-click removes a point.
 * Each finished path or edit is one undo step.
 */
export class PathTool implements Tool {
  readonly id = 'path';
  /** What a new path gets. */
  settings: PathSettings = defaultPathSettings();

  /** The unfinished path's points. */
  private draft: Vec2[] = [];
  private hover: Vec2 | null = null;
  /** A press that adds a point if it's released as a click. */
  private press: { grid: Vec2; screen: Vec2 } | null = null;
  private drag: Drag | null = null;

  constructor(private ctx: ToolContext) {}

  /** These textures are no longer in the Library: the next path gets the one of the style it is otherwise like. */
  letGoOf(gone: ReadonlySet<AssetId>): void {
    const { width, edges, bank, texture } = this.settings;
    if (!gone.has(texture)) return;
    const like = Object.values(PATH_STYLES).find((s) => s.width === width && s.edges === edges && s.bank === bank);
    this.settings = like ? { ...like } : { ...this.settings, style: 'custom', texture: defaultPathSettings().texture };
  }

  onPointerDown(e: ToolPointer): void {
    // A drag whose release never arrived (e.g. lost to Alt+Tab) ends here, as its own step.
    if (this.drag) this.commitDrag();
    this.press = null;
    if (e.button !== 0) return;
    const press = { grid: e.grid, screen: e.screen };
    if (this.draft.length) {
      this.press = press;
      return;
    }
    const sel = this.selectedPath();
    if (sel) {
      const h = this.handleAt(sel, e.grid);
      if (h >= 0) {
        this.drag = { orig: sel, base: sel.points, point: h, press, moved: false, alt: e.alt };
        return;
      }
      const spot = this.spotOn(sel, e.grid);
      if (spot) {
        this.drag = { orig: sel, ...spot, press, moved: false };
        return;
      }
    }
    const hit = hitPath(this.ctx, e.grid);
    if (hit) {
      this.ctx.select([hit.id]);
      this.showHandles();
      return;
    }
    if (sel) {
      // Empty ground deselects, and a click there starts the next path.
      this.ctx.select([]);
      this.showHandles();
    }
    this.press = press;
  }

  onPointerMove(e: ToolPointer): void {
    const d = this.drag;
    if (d) {
      if (!d.moved && Math.hypot(e.screen.x - d.press.screen.x, e.screen.y - d.press.screen.y) < CLICK_SLOP) return;
      d.moved = true;
      const from = d.base[d.point];
      const points = d.base.slice();
      points[d.point] = this.clamp({ x: from.x + e.grid.x - d.press.grid.x, y: from.y + e.grid.y - d.press.grid.y });
      this.put({ ...d.orig, points });
      return;
    }
    if (this.draft.length) {
      this.hover = e.grid;
      this.showDraft();
    }
  }

  onPointerUp(e: ToolPointer): void {
    if (this.drag) return this.land();
    const p = this.press;
    this.press = null;
    if (!p || Math.hypot(e.screen.x - p.screen.x, e.screen.y - p.screen.y) >= CLICK_SLOP) return;
    if (this.draft.length >= MAX_PATH_POINTS) return;
    // A new path needs its object layer visible and unlocked.
    if (this.draft.length === 0) {
      if (!this.ctx.useLayer('objects')) return;
      this.ctx.select([]);
    }
    this.draft.push(this.clamp(p.grid));
    this.hover = p.grid;
    this.showDraft();
    this.showHandles();
  }

  onDoubleClick(): void {
    if (this.draft.length) this.finish();
  }

  onKey(k: KeyboardEvent): boolean {
    if (this.draft.length) {
      if (k.key === 'Enter') this.finish();
      else if (k.key === 'Escape') this.dropDraft();
      else if (this.ctx.keyAction(k) !== 'delete' || !this.takeBack()) return false;
      return true;
    }
    if (this.drag) {
      if (k.key !== 'Escape') return false;
      const d = this.drag;
      this.drag = null;
      this.put(d.orig);
      return true;
    }
    if (k.key === 'Escape') {
      if (!this.ctx.selected().length) return false;
      this.ctx.select([]);
      this.showHandles();
      return true;
    }
    return false;
  }

  sync(): void {
    this.showHandles();
  }

  get drawing(): boolean {
    return this.draft.length > 0;
  }

  takeBack(): boolean {
    if (!this.draft.length) return false;
    if (this.draft.length === 1) this.dropDraft();
    else {
      this.draft.pop();
      this.showDraft();
    }
    return true;
  }

  /** Finishes an unfinished path (dropped if it has fewer than 2 points) or a drag, then hides the handles. */
  cancel(): void {
    this.commitPending();
    this.ctx.setPreviewPath(null);
    this.ctx.setPathHandles(null);
  }

  /** Commits a drag. An unfinished path is finished too, unless `keepDrawing` (redo must not wipe its own history). */
  commitPending(keepDrawing = false): boolean {
    this.press = null;
    if (this.drag) {
      this.commitDrag();
      return false;
    }
    if (!this.draft.length || keepDrawing) return false;
    return !this.finish();
  }

  land(): void {
    const d = this.drag;
    if (d?.alt && !d.moved) {
      this.drag = null;
      this.removePoint(d.orig, d.point);
    } else this.commitDrag();
  }

  private clamp(p: Vec2): Vec2 {
    return clampPathPoint(p, this.ctx.doc.width, this.ctx.doc.height);
  }

  /** The first selected path, or null. */
  private selectedPath(): MapPath | null {
    const paths = this.ctx.doc.paths;
    if (!paths) return null;
    for (const id of pruneSelection(this.ctx.doc, this.ctx.selected())) {
      const p = paths.find((x) => x.id === id);
      if (p) return p;
    }
    return null;
  }

  private showHandles(): void {
    this.ctx.setPathHandles(this.draft.length ? null : this.selectedPath()?.points ?? null);
  }

  private showDraft(): void {
    if (!this.draft.length) {
      this.ctx.setPreviewPath(null);
      return;
    }
    const tail = this.hover ?? this.draft[this.draft.length - 1];
    this.ctx.setPreviewPath({ ...this.settings, id: PREVIEW_ID, points: [...this.draft, { x: tail.x, y: tail.y }] });
  }

  /** Forgets the unfinished path; nothing is added to the map. */
  dropDraft(): void {
    this.draft = [];
    this.hover = null;
    this.press = null;
    this.ctx.setPreviewPath(null);
  }

  /** Adds the unfinished path as one step and selects it. False if it had too few points and was dropped. */
  private finish(): boolean {
    let points = this.draft;
    this.dropDraft();
    const n = points.length;
    if (n >= 2 && Math.hypot(points[n - 1].x - points[n - 2].x, points[n - 1].y - points[n - 2].y) < DUPLICATE) points = points.slice(0, -1);
    if (points.length < 2) return false;
    const layer = this.ctx.useLayer('objects');
    if (!layer) return false;
    const path: MapPath = { ...this.settings, id: newId(), points, layer: layer.id };
    this.ctx.history.apply(addPath(path));
    this.ctx.select([path.id]);
    this.ctx.refresh();
    this.showHandles();
    return true;
  }

  /** Puts `path` in place of the stored path with its id (a new object, so layers see the change). */
  private put(path: MapPath): void {
    const paths = this.ctx.doc.paths;
    const i = paths?.findIndex((p) => p.id === path.id) ?? -1;
    if (i < 0) return;
    paths![i] = path;
    this.ctx.refresh();
    this.showHandles();
  }

  private commitDrag(): void {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return;
    const now = this.ctx.doc.paths?.find((p) => p.id === d.orig.id);
    if (!now) return;
    // Back to the stored path, then the step does the change (and can undo it).
    this.put(d.orig);
    if (samePoints(d.orig.points, now.points)) return;
    this.ctx.history.apply(setPathPoints(d.orig.id, d.orig.points, now.points));
    this.ctx.refresh();
    this.showHandles();
  }

  private removePoint(path: MapPath, i: number): void {
    if (path.points.length <= 2) return;
    this.ctx.history.apply(setPathPoints(path.id, path.points, path.points.filter((_, k) => k !== i)));
    this.ctx.refresh();
    this.showHandles();
  }

  /** The index of the nearest handle within reach of `p`, or -1. */
  private handleAt(path: MapPath, p: Vec2): number {
    const reach = HANDLE_HIT / this.ctx.pxPerSquare();
    let best = -1, bestD = Infinity;
    path.points.forEach((q, i) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= reach && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  }

  /**
   * Where a press at `p` grabs the path's smooth line: the nearest spot on it, as a new point
   * between the two points it lies between (or that point, if the spot is one). Null when `p`
   * is off the line or the path is full.
   */
  private spotOn(path: MapPath, p: Vec2): { base: Vec2[]; point: number } | null {
    const pts = path.points;
    const line = smoothPath(pts);
    if (!line.length) return null;
    let at = line[0], index = 1, bestD = Math.hypot(p.x - at.x, p.y - at.y);
    // c: the last control point at or before the current sample (the line passes through each).
    let c = 0;
    while (c + 1 < pts.length && same(pts[c + 1], line[0])) c++;
    for (let j = 1; j < line.length; j++) {
      const q = closest(p, line[j - 1], line[j]);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bestD) {
        bestD = d;
        at = q;
        index = c + 1;
      }
      while (c + 1 < pts.length && same(pts[c + 1], line[j])) c++;
    }
    if (bestD > Math.max(pathHitExtent(path), MIN_HIT / this.ctx.pxPerSquare())) return null;
    index = Math.min(index, pts.length - 1);
    if (same(at, pts[index - 1])) return { base: pts, point: index - 1 };
    if (same(at, pts[index])) return { base: pts, point: index };
    if (pts.length >= MAX_PATH_POINTS) return null;
    return { base: [...pts.slice(0, index), at, ...pts.slice(index)], point: index };
  }
}
