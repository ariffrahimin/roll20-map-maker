import { paintGround, paintWeights } from '../../model/commands';
import { maskSize, readGroundRect, type GroundRect } from '../../model/mapDoc';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type MapDoc, type Vec2 } from '../../model/types';
import type { Tool, ToolContext, ToolPointer } from './tool';

/** Paints a ground slot with a soft round brush. One stroke is one undo step. */
export class BrushTool implements Tool {
  readonly id = 'brush';
  slot = 1;
  /** Squares, 0.25..10. */
  radius = 1.5;
  strength = 0.5;
  hardness = 0.3;

  private stroke: { before: [Uint8ClampedArray, Uint8ClampedArray]; bounds: GroundRect | null; last: Vec2 } | null = null;

  constructor(private ctx: ToolContext) {}

  onPointerDown(e: ToolPointer): void {
    if (e.button !== 0) return;
    const w = this.ctx.doc.ground.weights;
    this.stroke = { before: [new Uint8ClampedArray(w[0]), new Uint8ClampedArray(w[1])], bounds: null, last: e.grid };
    this.dab(e.grid);
  }

  onPointerMove(e: ToolPointer): void {
    if (!this.stroke) return;
    const { last } = this.stroke;
    const dist = Math.hypot(e.grid.x - last.x, e.grid.y - last.y);
    const spacing = Math.max(0.05, this.radius * 0.25);
    const steps = Math.floor(dist / spacing);
    for (let i = 1; i <= steps; i++) {
      const t = (i * spacing) / dist;
      this.dab({ x: last.x + (e.grid.x - last.x) * t, y: last.y + (e.grid.y - last.y) * t });
    }
    if (steps > 0) this.stroke.last = { x: last.x + ((e.grid.x - last.x) * steps * spacing) / dist, y: last.y + ((e.grid.y - last.y) * steps * spacing) / dist };
  }

  onPointerUp(_e: ToolPointer): void {
    this.commitPending();
  }

  commitPending(): boolean {
    const s = this.stroke;
    this.stroke = null;
    if (!s || !s.bounds) return false;
    const doc = this.ctx.doc;
    const beforeDoc = { ...doc, ground: { ...doc.ground, weights: s.before } } as MapDoc;
    const before = readGroundRect(beforeDoc, s.bounds);
    const after = readGroundRect(doc, s.bounds);
    this.ctx.history.apply(paintGround(s.bounds, before, after));
    return false;
  }

  cancel(): void {
    this.commitPending();
  }

  private dab(p: Vec2): void {
    const doc = this.ctx.doc;
    const { w: mw, h: mh } = maskSize(doc);
    const r = this.radius;
    const inner = r * this.hardness;
    const x0 = Math.max(0, Math.floor((p.x - r) * MASK_PX_PER_SQUARE));
    const x1 = Math.min(mw - 1, Math.ceil((p.x + r) * MASK_PX_PER_SQUARE));
    const y0 = Math.max(0, Math.floor((p.y - r) * MASK_PX_PER_SQUARE));
    const y1 = Math.min(mh - 1, Math.ceil((p.y + r) * MASK_PX_PER_SQUARE));
    if (x0 > x1 || y0 > y1) return;
    const [w0, w1] = doc.ground.weights;
    const px = new Array<number>(GROUND_SLOTS);
    for (let my = y0; my <= y1; my++) {
      for (let mx = x0; mx <= x1; mx++) {
        const d = Math.hypot((mx + 0.5) / MASK_PX_PER_SQUARE - p.x, (my + 0.5) / MASK_PX_PER_SQUARE - p.y);
        if (d > r) continue;
        let f = 1;
        if (d > inner) {
          const t = (d - inner) / (r - inner);
          f = 1 - t * t * (3 - 2 * t);
        }
        const amount = this.strength * f;
        if (amount <= 0) continue;
        const i = (my * mw + mx) * 4;
        for (let c = 0; c < 4; c++) {
          px[c] = w0[i + c];
          px[c + 4] = w1[i + c];
        }
        const out = paintWeights(px, this.slot, amount);
        for (let c = 0; c < 4; c++) {
          w0[i + c] = out[c];
          w1[i + c] = out[c + 4];
        }
      }
    }
    const s = this.stroke!;
    const b = s.bounds;
    const nb = b
      ? { mx: Math.min(b.mx, x0), my: Math.min(b.my, y0), w: Math.max(b.mx + b.w, x1 + 1) - Math.min(b.mx, x0), h: Math.max(b.my + b.h, y1 + 1) - Math.min(b.my, y0) }
      : { mx: x0, my: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    s.bounds = nb;
    this.ctx.markGroundDirty({ mx: x0, my: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
}
