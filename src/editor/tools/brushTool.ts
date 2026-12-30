import { paintCoverage, paintGround, paintWeights } from '../../model/commands';
import { maskSize, readGroundRect, writeGroundRect, type GroundRect } from '../../model/mapDoc';
import { gridKey } from '../../model/origin';
import { dragBox } from '../../model/roomBox';
import { blockSquares, eraseSquares, fillSquares, floodSquares, inMap, lineSquares, rectSquares, squareAt, type Square } from '../../model/squares';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type GroundState, type MapDoc, type PaintLayer, type Vec2 } from '../../model/types';
import { isClick, showBox, stepped, type Tool, type ToolContext, type ToolPointer } from './tool';
import { isOpenGround } from '../../model/floors';
import { baseLayer, ensureGround } from '../../model/layers';

export type PaintMode = 'squares' | 'soft';
export type SquareShape = 'pencil' | 'rect' | 'fill';
/** The soft brush's radius in squares. */
export const SOFT_RADIUS = { min: 0.25, max: 10, step: 0.25 };

/**
 * Paints a ground slot, either by whole grid squares (pencil, rectangle, fill) or with a soft
 * round brush. One stroke, rectangle or fill is one undo step.
 */
export class BrushTool implements Tool {
  readonly id = 'brush';
  slot = 1;
  mode: PaintMode = 'squares';
  shape: SquareShape = 'pencil';
  squareSize: 1 | 2 | 3 = 1;
  /** Squares, see `SOFT_RADIUS`. */
  radius = 1.5;
  strength = 0.5;
  hardness = 0.3;
  /** The paint layer the last stroke went on (null before the first). */
  layerId: string | null = null;
  /** Lower coverage instead of painting; on an open floor's base, open it again. Ignored on any other base layer. */
  erase = false;

  private stroke: { layer: PaintLayer; ground: GroundState; base: boolean; open: boolean; before: [Uint8ClampedArray, Uint8ClampedArray]; bounds: GroundRect | null; last: Vec2; lastSquare: BrushTool['lastSquare'] } | null = null;
  /** Where the rectangle being dragged starts. */
  private rectStart: Vec2 | null = null;
  /** Last square the pencil painted, for Shift-click lines; tied to the map it was painted on, at its size then. */
  private lastSquare: { doc: MapDoc; grid: string; square: Square } | null = null;
  /** Where the brush shows; null while the pointer isn't over the map. */
  private at: Vec2 | null = null;

  constructor(private ctx: ToolContext) {}

  /** Whether there is something to paint with on this layer: its slot holds a texture. Erasing needs none. */
  hasTexture(layer: PaintLayer): boolean {
    const open = !!layer.ground && isOpenGround(this.ctx.doc, layer.ground);
    if (this.erase && (open || layer !== baseLayer(this.ctx.doc))) return true;
    return !!layer.ground?.slots[this.slot] && !(open && this.slot === 0);
  }

  onPointerDown(e: ToolPointer): void {
    this.press(e);
    this.showBrush(e.grid);
  }

  private press(e: ToolPointer): void {
    if (e.button !== 0) return;
    const doc = this.ctx.doc;
    const layer = this.ctx.useLayer('paint');
    if (layer?.kind !== 'paint') return;
    this.layerId = layer.id;
    if (!this.hasTexture(layer)) return this.ctx.needTexture();
    const ground = ensureGround(doc, layer);
    this.stroke = { layer, ground, base: layer === baseLayer(doc), open: isOpenGround(doc, ground), before: copyWeights(ground), bounds: null, last: e.grid, lastSquare: this.lastSquare };
    if (this.mode === 'soft') {
      this.dab(e.grid);
      return;
    }
    const sq = squareAt(e.grid);
    if (this.shape === 'pencil') {
      const last = this.lastSquare?.doc === doc && this.lastSquare.grid === gridKey(doc) ? this.lastSquare.square : null;
      if (inMap(this.ctx.doc, sq)) this.pencilLine(e.shift && last ? last : sq, sq);
    } else if (this.shape === 'rect') {
      this.rectStart = e.grid;
      showBox(this.ctx, this.rectTo(e.grid), e.grid);
    } else {
      this.paintSquares(floodSquares(this.ctx.doc, sq, this.stroke.ground));
      this.commitPending();
    }
  }

  onPointerLeave(): void {
    this.showBrush(null);
  }

  /** Outlines the squares that Pencil paints with the pointer at `at`, or the circle of Soft brush there. */
  private showBrush(at: Vec2 | null): void {
    this.at = at;
    this.ctx.setPreviewCircle(at && this.mode === 'soft' ? { x: at.x, y: at.y, r: this.radius } : null);
    // A rectangle being dragged shows itself.
    if (this.rectStart) return;
    const [first, ...more] = at && this.mode === 'squares' && this.shape === 'pencil' ? this.pencilAt(squareAt(at)) : [], last = more.at(-1) ?? first;
    this.ctx.setPreviewRect(first ? { x: first.x, y: first.y, w: last.x - first.x + 1, h: last.y - first.y + 1 } : null, 'brush');
  }

  onPointerMove(e: ToolPointer): void {
    this.showBrush(e.grid);
    if (!this.stroke) return;
    if (this.mode === 'squares') {
      const sq = squareAt(e.grid);
      if (this.shape === 'pencil') {
        const from = squareAt(this.stroke.last);
        if (from.x !== sq.x || from.y !== sq.y) this.pencilLine(from, sq);
        this.stroke.last = e.grid;
      } else if (this.shape === 'rect' && this.rectStart) {
        showBox(this.ctx, this.rectTo(e.grid), e.grid);
      }
      return;
    }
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

  onPointerUp(e: ToolPointer): void {
    if (this.rectStart && this.stroke) {
      // A key may have changed the floor since the press, say by turning a house.
      this.stroke.before = copyWeights(this.stroke.ground);
      const { from, to } = this.rectTo(e.grid);
      this.paintSquares(rectSquares(from, to));
      this.rectStart = null;
      showBox(this.ctx, null);
    }
    this.commitPending();
    this.showBrush(this.at);
  }

  land(): void {
    if (!this.rectStart) this.commitPending();
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') return this.dropStroke();
    const action = this.ctx.keyAction(k);
    if (action !== 'smaller' && action !== 'bigger') return false;
    // Rectangle and Fill have no size, but the keys are the brush's still: what is picked stays as it is.
    if (this.mode === 'soft') this.radius = stepped(this.radius, action, SOFT_RADIUS);
    else if (this.shape === 'pencil') this.squareSize = stepped(this.squareSize, action, { min: 1, max: 3, step: 1 }) as 1 | 2 | 3;
    this.showBrush(this.at);
    this.ctx.settingsChanged();
    return true;
  }

  /** Takes back what the stroke in progress painted; false when there is none. */
  private dropStroke(): boolean {
    const s = this.stroke;
    if (!s) return false;
    if (this.rectStart) this.dropRect();
    this.stroke = null;
    this.lastSquare = s.lastSquare;
    if (!s.bounds) return true;
    writeGroundRect(this.ctx.doc, s.bounds, readGroundRect(this.ctx.doc, s.bounds, { ...s.ground, weights: s.before }), s.ground);
    this.ctx.markGroundDirty(s.bounds, s.layer.id);
    return true;
  }

  /** Records the stroke as one undo step (nothing if it changed nothing). A rectangle still being dragged is dropped instead. */
  commitPending(): boolean {
    if (this.rectStart) {
      this.dropRect();
      return true;
    }
    const s = this.stroke;
    this.stroke = null;
    if (!s || !s.bounds) return false;
    const doc = this.ctx.doc;
    const before = readGroundRect(doc, s.bounds, { ...s.ground, weights: s.before });
    const after = readGroundRect(doc, s.bounds, s.ground);
    if (sameBytes(before[0], after[0]) && sameBytes(before[1], after[1])) return false;
    this.ctx.history.apply(paintGround(s.bounds, before, after, s.layer.id));
    return false;
  }

  cancel(): void {
    this.commitPending();
    this.showBrush(null);
  }

  /** The squares on the map that Pencil paints with the pointer on `s`. A press beside the map paints none, even when the block would reach into it; a stroke that goes there does. */
  private pencilAt(s: Square): Square[] {
    return this.stroke || inMap(this.ctx.doc, s) ? blockSquares(s, this.squareSize).filter((q) => inMap(this.ctx.doc, q)) : [];
  }

  /** Paints the pencil block at every square on the line from `a` to `b`. */
  private pencilLine(a: Square, b: Square): void {
    this.paintSquares(lineSquares(a, b).flatMap((s) => this.pencilAt(s)));
    if (inMap(this.ctx.doc, b)) this.lastSquare = { doc: this.ctx.doc, grid: gridKey(this.ctx.doc), square: b };
  }

  /** The slot the stroke paints: slot 0 is what an open floor is erased to. */
  private get paints(): number {
    return this.erase && this.stroke!.open ? 0 : this.slot;
  }

  private paintSquares(squares: Square[]): void {
    const s = this.stroke!;
    const r = this.erase && !s.base ? eraseSquares(this.ctx.doc, squares, s.ground) : fillSquares(this.ctx.doc, squares, this.paints, s.ground);
    if (!r) return;
    this.growBounds(r);
    this.ctx.markGroundDirty(r, s.layer.id);
  }

  /** The rectangle dragged to `end`: what is shown, and what letting go there paints. A click paints the square it is in. */
  private rectTo(end: Vec2): { from: Square; to: Square } {
    const start = this.rectStart!;
    return isClick(this.ctx, start, end) ? { from: squareAt(end), to: squareAt(end) } : dragBox(this.ctx.doc, start, end);
  }

  private dropRect(): void {
    this.rectStart = null;
    this.stroke = null; // a rectangle paints nothing until release
    showBox(this.ctx, null);
  }

  private growBounds(r: GroundRect): void {
    const s = this.stroke!;
    const b = s.bounds;
    s.bounds = b
      ? { mx: Math.min(b.mx, r.mx), my: Math.min(b.my, r.my), w: Math.max(b.mx + b.w, r.mx + r.w) - Math.min(b.mx, r.mx), h: Math.max(b.my + b.h, r.my + r.h) - Math.min(b.my, r.my) }
      : r;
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
    const s = this.stroke!;
    const [w0, w1] = s.ground.weights;
    const target = this.erase ? 'erase' : this.slot;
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
        const out = s.base ? paintWeights(px, this.paints, amount) : paintCoverage(px, target, amount);
        for (let c = 0; c < 4; c++) {
          w0[i + c] = out[c];
          w1[i + c] = out[c + 4];
        }
      }
    }
    const area = { mx: x0, my: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    this.growBounds(area);
    this.ctx.markGroundDirty(area, s.layer.id);
  }
}

const copyWeights = ({ weights: [a, b] }: GroundState): [Uint8ClampedArray, Uint8ClampedArray] => [a.slice(), b.slice()];

function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
