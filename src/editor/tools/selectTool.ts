import { addObject, batch, deleteLight, deleteObjects, deleteWall, reorderObject, updateObject } from '../../model/commands';
import { segmentsOf } from '../../model/geometry';
import type { AssetId, PlacedObject, Vec2 } from '../../model/types';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';
import { SEGMENT_HIT, distToSegment } from './wallTool';

const snapHalf = (v: number) => Math.round(v * 2) / 2;
const norm360 = (a: number) => ((a % 360) + 360) % 360;

/** Size in squares of an object, from its asset metadata (1 square if unknown). */
function footprint(ctx: ToolContext, o: PlacedObject): { w: number; h: number } {
  const m = ctx.lib.get(o.asset);
  return m ? { w: (m.width / m.pxPerSquare) * o.scale, h: (m.height / m.pxPerSquare) * o.scale } : { w: o.scale, h: o.scale };
}

export function hitObject(ctx: ToolContext, p: Vec2): PlacedObject | null {
  let best: PlacedObject | null = null;
  ctx.doc.objects.forEach((o) => {
    const { w, h } = footprint(ctx, o);
    const a = (-o.rotation * Math.PI) / 180;
    const dx = p.x - o.pos.x, dy = p.y - o.pos.y;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2 && (!best || o.z >= best.z)) best = o;
  });
  return best;
}

/** Place objects from the asset panel, or select, move, rotate, scale, flip, reorder and delete them. */
export class SelectTool implements Tool {
  readonly id = 'select';
  /** When set, a click places this asset. */
  placeAsset: AssetId | null = null;
  private drag: { start: Vec2; origin: Map<string, Vec2>; free: boolean; moved: boolean } | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    if (e.button !== 0) return;
    if (this.placeAsset) {
      const pos = e.alt ? e.grid : { x: snapHalf(e.grid.x), y: snapHalf(e.grid.y) };
      const z = this.ctx.doc.objects.reduce((m, o) => Math.max(m, o.z + 1), 0);
      const o: PlacedObject = { id: newId(), asset: this.placeAsset, pos, rotation: 0, scale: 1, flipX: false, z };
      this.ctx.history.apply(addObject(o));
      this.ctx.select([o.id]);
      this.ctx.refresh();
      return;
    }
    const hit = hitObject(this.ctx, e.grid);
    const cur = this.ctx.selected();
    if (hit) {
      const ids = e.shift ? (cur.includes(hit.id) ? cur.filter((i) => i !== hit.id) : [...cur, hit.id]) : cur.includes(hit.id) ? cur : [hit.id];
      this.ctx.select(ids);
      const origin = new Map<string, Vec2>();
      for (const o of this.ctx.doc.objects) if (ids.includes(o.id)) origin.set(o.id, { ...o.pos });
      this.drag = { start: e.grid, origin, free: e.alt, moved: false };
      return;
    }
    const wall = this.ctx.doc.walls.find((w) => segmentsOf(w).some((s) => distToSegment(e.grid, s.a, s.b) <= SEGMENT_HIT));
    if (wall) {
      this.ctx.select([wall.id]);
      return;
    }
    if (!e.shift) this.ctx.select([]);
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
    this.ctx.refresh();
  }

  onPointerUp(_e: ToolPointer): void {
    this.commitPending();
  }

  commitPending(): boolean {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return false;
    const cmds = [];
    for (const o of this.ctx.doc.objects) {
      const from = d.origin.get(o.id);
      if (!from) continue;
      const to = o.pos;
      o.pos = from;
      cmds.push(updateObject(o.id, { pos: to }));
    }
    this.ctx.history.apply(batch('Move objects', cmds));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    if (this.drag) {
      for (const o of this.ctx.doc.objects) {
        const from = this.drag.origin.get(o.id);
        if (from) o.pos = from;
      }
      this.drag = null;
      this.ctx.refresh();
    }
    this.placeAsset = null;
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      if (this.placeAsset) this.placeAsset = null;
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
        if (!cmds.length) return false;
        this.ctx.history.apply(batch('Delete', cmds));
        this.ctx.select([]);
        this.ctx.refresh();
        return true;
      }
    }
    return false;
  }

  private reorder(objs: PlacedObject[], dir: 'up' | 'down'): boolean {
    if (!objs.length) return false;
    this.ctx.history.apply(batch('Reorder', objs.map((o) => reorderObject(o.id, dir))));
    this.ctx.refresh();
    return true;
  }
}
