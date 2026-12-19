import { addObject, batch, deleteArea, deleteLight, deleteObjects, deletePath, deleteWall, reorderObject, setPathPoints, updateObject } from '../../model/commands';
import { segmentsOf } from '../../model/geometry';
import type { Command } from '../../model/history';
import { pathIndexFor } from '../../model/pathGeometry';
import { clampPathPoint } from '../../model/pathStyles';
import type { ScatterInstance } from '../../model/scatterPlace';
import type { AssetId, MapPath, PlacedObject, ScatterArea, Vec2 } from '../../model/types';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';
import { SEGMENT_HIT, distToSegment } from './wallTool';

const snapHalf = (v: number) => Math.round(v * 2) / 2;
const norm360 = (a: number) => ((a % 360) + 360) % 360;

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

export function hitObject(ctx: ToolContext, p: Vec2): PlacedObject | null {
  let best: PlacedObject | null = null;
  ctx.doc.objects.forEach((o) => {
    if (covers(ctx, o, p) && (!best || o.z >= best.z)) best = o;
  });
  return best;
}

/** The area owning a prop under `p` (later areas draw on top, so they win), or null. */
export function hitAreaProp(ctx: ToolContext, p: Vec2, instancesOf: (areaId: string) => ScatterInstance[]): ScatterArea | null {
  const areas = ctx.doc.scatter ?? [];
  for (let i = areas.length - 1; i >= 0; i--) {
    if (instancesOf(areas[i].id).some((inst) => covers(ctx, inst, p))) return areas[i];
  }
  return null;
}

/** The topmost path under `p`: anywhere on the drawn path (ragged edge included), and never less than 4 screen pixels. */
export function hitPath(ctx: ToolContext, p: Vec2): MapPath | null {
  return pathIndexFor(ctx.doc).hit(p, 4 / ctx.pxPerSquare());
}

const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);

/** Place objects from the asset panel, or select, move, rotate, scale, flip, reorder and delete them. */
export class SelectTool implements Tool {
  readonly id = 'select';
  /** When set, a click places this asset; Shift+click keeps placing it. */
  placeAsset: AssetId | null = null;
  /** Called when place mode ends on its own (after placing, or Escape). */
  onPlacingChange: () => void = () => {};
  private drag: {
    start: Vec2;
    origin: Map<string, Vec2>;
    /** Selected paths as stored when the drag began. */
    paths: Map<string, MapPath>;
    /** The delta the paths were last moved by. */
    pathDelta: Vec2;
    free: boolean;
    moved: boolean;
  } | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    // A move whose release never arrived (e.g. lost to Alt+Tab) ends here, as its own step.
    if (this.drag) this.commitPending();
    if (e.button !== 0) return;
    if (this.placeAsset) {
      const pos = e.alt ? e.grid : { x: snapHalf(e.grid.x), y: snapHalf(e.grid.y) };
      const z = this.ctx.doc.objects.reduce((m, o) => Math.max(m, o.z + 1), 0);
      const o: PlacedObject = { id: newId(), asset: this.placeAsset, pos, rotation: 0, scale: 1, flipX: false, z };
      this.ctx.history.apply(addObject(o));
      if (!e.shift) this.stopPlacing();
      this.ctx.select([o.id]);
      this.ctx.refresh();
      return;
    }
    const hit = hitObject(this.ctx, e.grid);
    const cur = this.ctx.selected();
    if (hit) {
      this.grab(e.shift ? toggle(cur, hit.id) : cur.includes(hit.id) ? cur : [hit.id], e);
      return;
    }
    const wall = this.ctx.doc.walls.find((w) => segmentsOf(w).some((s) => distToSegment(e.grid, s.a, s.b) <= SEGMENT_HIT));
    if (wall) {
      this.ctx.select([wall.id]);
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
    if (!e.shift) this.ctx.select([]);
  }

  /** Selects `ids` and starts dragging the objects and paths among them. */
  private grab(ids: string[], e: ToolPointer): void {
    this.ctx.select(ids);
    const origin = new Map<string, Vec2>();
    for (const o of this.ctx.doc.objects) if (ids.includes(o.id)) origin.set(o.id, { ...o.pos });
    const paths = new Map<string, MapPath>();
    for (const p of this.ctx.doc.paths ?? []) if (ids.includes(p.id)) paths.set(p.id, p);
    this.drag = { start: e.grid, origin, paths, pathDelta: { x: 0, y: 0 }, free: e.alt, moved: false };
  }

  onPointerMove(e: ToolPointer): void {
    if (!this.drag) return;
    const dx = e.grid.x - this.drag.start.x, dy = e.grid.y - this.drag.start.y;
    if (!this.drag.moved && Math.hypot(dx, dy) < 0.05) return;
    this.drag.moved = true;
    for (const o of this.ctx.doc.objects) {
      const from = this.drag.origin.get(o.id);
      if (!from) continue;
      o.pos = this.drag.free || e.alt ? { x: from.x + dx, y: from.y + dy } : { x: snapHalf(from.x + dx), y: snapHalf(from.y + dy) };
    }
    // Paths move by the (snapped) delta, as new objects: layers and the path index see the change by reference.
    const free = this.drag.free || e.alt;
    const d = { x: free ? dx : snapHalf(dx), y: free ? dy : snapHalf(dy) };
    if (this.drag.paths.size && (d.x !== this.drag.pathDelta.x || d.y !== this.drag.pathDelta.y)) {
      this.drag.pathDelta = d;
      this.putPaths((orig) => (d.x === 0 && d.y === 0 ? orig : { ...orig, points: orig.points.map((q) => clampPathPoint({ x: q.x + d.x, y: q.y + d.y }, this.ctx.doc.width, this.ctx.doc.height)) }));
    }
    this.ctx.refresh();
  }

  /** Replaces each dragged path in the map with `f` of its stored version. */
  private putPaths(f: (orig: MapPath) => MapPath): void {
    const paths = this.ctx.doc.paths ?? [];
    for (let i = 0; i < paths.length; i++) {
      const orig = this.drag!.paths.get(paths[i].id);
      if (orig) paths[i] = f(orig);
    }
  }

  onPointerUp(_e: ToolPointer): void {
    this.commitPending();
  }

  commitPending(): boolean {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return false;
    const cmds: Command[] = [];
    for (const o of this.ctx.doc.objects) {
      const from = d.origin.get(o.id);
      if (!from) continue;
      const to = o.pos;
      o.pos = from;
      if (to.x !== from.x || to.y !== from.y) cmds.push(updateObject(o.id, { pos: to }));
    }
    const paths = this.ctx.doc.paths ?? [];
    for (let i = 0; i < paths.length; i++) {
      const orig = d.paths.get(paths[i].id);
      if (!orig) continue;
      const to = paths[i].points;
      paths[i] = orig;
      if (to !== orig.points) cmds.push(setPathPoints(orig.id, orig.points, to));
    }
    // A drag that ends where it began (after snapping) records nothing.
    if (cmds.length) this.ctx.history.apply(batch(d.paths.size ? 'Move' : 'Move objects', cmds));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    if (this.drag) {
      for (const o of this.ctx.doc.objects) {
        const from = this.drag.origin.get(o.id);
        if (from) o.pos = from;
      }
      this.putPaths((orig) => orig);
      this.drag = null;
      this.ctx.refresh();
    }
    this.placeAsset = null;
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      if (this.placeAsset) this.stopPlacing();
      else this.ctx.select([]);
      return true;
    }
    const ids = this.ctx.selected();
    if (ids.length === 0) return false;
    const objs = this.ctx.doc.objects.filter((o) => ids.includes(o.id));
    const mod = k.ctrlKey || k.metaKey;
    const each = (label: string, patch: (o: PlacedObject) => Partial<PlacedObject>) => {
      if (objs.length === 0) return false;
      this.ctx.history.apply(batch(label, objs.map((o) => updateObject(o.id, patch(o)))));
      this.ctx.refresh();
      return true;
    };
    switch (k.key) {
      case 'r': case 'R':
        return each('Rotate', (o) => ({ rotation: norm360(o.rotation + (k.shiftKey ? -15 : 15)) }));
      case ']':
        if (mod) return this.reorder(objs, 'up');
        return each('Scale', (o) => ({ scale: Math.min(20, o.scale * 1.1) }));
      case '[':
        if (mod) return this.reorder(objs, 'down');
        return each('Scale', (o) => ({ scale: Math.max(0.1, o.scale * 0.9) }));
      case 'f': case 'F':
        return each('Flip', (o) => ({ flipX: !o.flipX }));
      case 'Delete': case 'Backspace': {
        const cmds = [];
        if (objs.length) cmds.push(deleteObjects(objs.map((o) => o.id)));
        for (const w of this.ctx.doc.walls) if (ids.includes(w.id)) cmds.push(deleteWall(w.id));
        for (const l of this.ctx.doc.lights) if (ids.includes(l.id)) cmds.push(deleteLight(l.id));
        for (const a of this.ctx.doc.scatter ?? []) if (ids.includes(a.id)) cmds.push(deleteArea(a.id));
        for (const p of this.ctx.doc.paths ?? []) if (ids.includes(p.id)) cmds.push(deletePath(p.id));
        if (!cmds.length) return false;
        this.ctx.history.apply(batch('Delete', cmds));
        this.ctx.select([]);
        this.ctx.refresh();
        return true;
      }
    }
    return false;
  }

  /** Ends place mode and tells the app, so the art panel and hint update. */
  stopPlacing(): void {
    if (!this.placeAsset) return;
    this.placeAsset = null;
    this.onPlacingChange();
  }

  private reorder(objs: PlacedObject[], dir: 'up' | 'down'): boolean {
    if (!objs.length) return false;
    this.ctx.history.apply(batch('Reorder', objs.map((o) => reorderObject(o.id, dir))));
    this.ctx.refresh();
    return true;
  }
}
