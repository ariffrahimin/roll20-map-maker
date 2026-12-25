import { addLight, deleteLight, updateLight } from '../../model/commands';
import { pruneSelection } from '../../model/selection';
import type { Light, Vec2 } from '../../model/types';
import { newId, type Tool, type ToolContext, type ToolPointer } from './tool';

export const LIGHT_HIT = 0.35;
export const DEFAULT_LIGHT = { radius: 6, color: '#ffd9a0', intensity: 0.8 };

/** Click empty ground to add a light, click a light to select it, drag to move it. */
export class LightTool implements Tool {
  readonly id = 'light';
  private drag: { id: string; start: Vec2; from: Vec2; moved: boolean } | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    if (e.button !== 0) return;
    // Adding and moving lights both need the lights layer visible and unlocked.
    if (!this.ctx.useLayer('lights')) return;
    const hit = this.ctx.doc.lights.find((l) => Math.hypot(l.pos.x - e.grid.x, l.pos.y - e.grid.y) <= LIGHT_HIT);
    if (hit) {
      this.ctx.select([hit.id]);
      this.drag = { id: hit.id, start: e.grid, from: { ...hit.pos }, moved: false };
      return;
    }
    const l: Light = { id: newId(), pos: { ...e.grid }, ...DEFAULT_LIGHT };
    this.ctx.history.apply(addLight(l));
    this.ctx.select([l.id]);
    this.ctx.refresh();
  }

  onPointerMove(e: ToolPointer): void {
    if (!this.drag) return;
    const l = this.ctx.doc.lights.find((x) => x.id === this.drag!.id);
    if (!l) return;
    this.drag.moved = true;
    l.pos = { x: this.drag.from.x + e.grid.x - this.drag.start.x, y: this.drag.from.y + e.grid.y - this.drag.start.y };
    this.ctx.refresh();
  }

  onPointerUp(_e: ToolPointer): void {
    this.commitPending();
  }

  commitPending(): boolean {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.moved) return false;
    const l = this.ctx.doc.lights.find((x) => x.id === d.id);
    if (!l) return false;
    const to = l.pos;
    l.pos = d.from;
    this.ctx.history.apply(updateLight(d.id, { pos: to }));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    if (this.drag) {
      const l = this.ctx.doc.lights.find((x) => x.id === this.drag!.id);
      if (l) l.pos = this.drag.from;
      this.drag = null;
      this.ctx.refresh();
    }
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape' && this.drag) {
      this.cancel();
      return true;
    }
    if (this.ctx.keyAction(k) !== 'delete') return false;
    // A drag ends here, as its own step: Undo then brings the light back to where the drag had it.
    this.commitPending();
    const ids = pruneSelection(this.ctx.doc, this.ctx.selected()).filter((id) => this.ctx.doc.lights.some((l) => l.id === id));
    if (!ids.length) return false;
    for (const id of ids) this.ctx.history.apply(deleteLight(id));
    this.ctx.select([]);
    this.ctx.refresh();
    return true;
  }
}
