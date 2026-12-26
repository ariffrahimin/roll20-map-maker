import { caveFloorPatch } from '../../model/caveFloor';
import { caveShape } from '../../model/caveShape';
import { stampCave, tidyCave } from '../../model/caves';
import { batch, paintGround, setCave, setGroundSlot } from '../../model/commands';
import type { Command } from '../../model/history';
import { ensureGround } from '../../model/layers';
import type { GroundRect } from '../../model/mapDoc';
import { emptyMask, isEmpty, maskBounds } from '../../model/scatterMask';
import { inMap, squareAt } from '../../model/squares';
import type { AssetId, PaintLayer, Vec2 } from '../../model/types';
import { floorSlotFor } from '../../model/floorSlot';
import { stepped, type ToolContext, type ToolPointer } from './tool';

/** What the Rooms tool's panel sets for caves. */
export interface CaveSettings {
  /** The texture a new cave's floor gets; null for none. */
  caveFloor: AssetId | null;
  /** Brush diameter in squares. */
  caveWidth: number;
}

export const CAVE_WIDTH = { min: 1, max: 6, step: 0.5 };

type Stroke = {
  /** Cells brushed so far, outside rooms. */
  cells: Uint8Array;
  /** Alt: put rock back. */
  fillIn: boolean;
  /** Where a new cave's floor goes; null when none is painted. */
  paint: PaintLayer | null;
  last: Vec2;
  inRoom: boolean;
};

/**
 * Digs caves and, with Alt, fills rock back in. Each stroke is one undo step, made on release: the natural edge
 * is worked out once, and until then the brushed cells show as a plain outline.
 */
export class CaveBrush {
  private stroke: Stroke | null = null;
  private pointer: Vec2 | null = null;

  constructor(private ctx: ToolContext, private settings: CaveSettings) {}

  onPointerDown(e: ToolPointer): void {
    this.hover(e.grid);
    if (e.button !== 0) return;
    // A stroke whose release never arrived (e.g. lost to Alt+Tab) is dropped.
    this.drop();
    // The cave shows on the walls layer, its floor on the paint layer used last: both must be open.
    const floor = !e.alt && this.settings.caveFloor !== null;
    const paint = floor ? this.ctx.useLayer('paint', { select: false }) : null;
    if ((floor && !paint) || !this.ctx.useLayer('walls', { select: false })) return;
    const doc = this.ctx.doc, s = squareAt(e.grid);
    this.stroke = {
      cells: emptyMask(doc), fillIn: e.alt, paint: paint?.kind === 'paint' ? paint : null, last: e.grid,
      inRoom: inMap(doc, s) && !!doc.rooms?.ids[s.y * doc.width + s.x],
    };
    this.lineTo(e.grid);
  }

  onPointerMove(e: ToolPointer): void {
    this.hover(e.grid);
    if (this.stroke) this.lineTo(e.grid);
  }

  onPointerUp(): void {
    const s = this.stroke;
    this.drop();
    if (s) this.apply(s);
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') return this.drop();
    const action = this.ctx.keyAction(k);
    if (action !== 'smaller' && action !== 'bigger') return false;
    this.settings.caveWidth = stepped(this.settings.caveWidth, action, CAVE_WIDTH);
    if (this.pointer) this.hover(this.pointer);
    this.ctx.settingsChanged();
    return true;
  }

  /** Drops an unfinished stroke. Returns true when there was one. */
  drop(): boolean {
    if (!this.stroke) return false;
    this.stroke = null;
    this.ctx.setPreviewCells(null);
    return true;
  }

  /** Drops an unfinished stroke and takes the brush circle away. */
  cancel(): void {
    this.drop();
    this.leave();
  }

  /** The pointer left the map, and the circle goes with it. */
  leave(): void {
    this.pointer = null;
    this.ctx.setPreviewCircle(null);
  }

  /** Rock over everything outside caves and rooms, or only around caves: its own undo step. */
  fillMap(on: boolean): void {
    const doc = this.ctx.doc;
    if (!!doc.cave?.fill === on || !this.ctx.useLayer('walls', { select: false })) return;
    const mask = doc.cave?.mask ?? emptyMask(doc);
    this.ctx.history.apply(setCave(on ? { mask, fill: true } : tidyCave({ mask }), on ? 'Fill map with rock' : 'Rock around caves only'));
    this.ctx.refresh();
  }

  private hover(p: Vec2): void {
    this.pointer = p;
    this.ctx.setPreviewCircle({ x: p.x, y: p.y, r: this.settings.caveWidth / 2 });
  }

  private lineTo(p: Vec2): void {
    const s = this.stroke!;
    stampCave(this.ctx.doc, s.cells, s.last, p, this.settings.caveWidth, 1);
    s.last = p;
    this.ctx.setPreviewCells(s.cells);
  }

  private apply(s: Stroke): void {
    const doc = this.ctx.doc;
    if (isEmpty(s.cells)) {
      if (s.inRoom && !s.fillIn) this.ctx.notify('Caves stop at room walls. Erase the room to dig there.');
      return;
    }
    const mask = doc.cave?.mask.slice() ?? emptyMask(doc), value = s.fillIn ? 0 : 1;
    let changed = false;
    for (let i = 0; i < mask.length; i++) if (s.cells[i] && mask[i] !== value) { mask[i] = value; changed = true; }
    if (!changed) return;
    const next = tidyCave({ ...doc.cave, mask });
    const cmds: Command[] = [];
    let rect: GroundRect | null = null;
    if (s.paint && this.settings.caveFloor) {
      const ground = ensureGround(doc, s.paint), f = floorSlotFor(doc, this.settings.caveFloor, ground);
      const p = f && caveFloorPatch(doc, ground, f.slot, caveShape(doc), caveShape({ ...doc, cave: next }), maskBounds(doc, s.cells)!);
      if (f && p) {
        if (f.assign) cmds.push(setGroundSlot(f.slot, this.settings.caveFloor, s.paint.id));
        cmds.push(paintGround(p.rect, p.before, p.after, s.paint.id));
        rect = p.rect;
      }
    }
    cmds.push(setCave(next));
    this.ctx.history.apply(batch(s.fillIn ? 'Fill in cave' : 'Dig cave', cmds));
    if (rect) this.ctx.markGroundDirty(rect, s.paint!.id);
    this.ctx.refresh();
  }
}
