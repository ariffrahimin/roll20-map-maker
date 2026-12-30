import { isOpen, refusal } from '../../model/layers';
import { updateName, updateNote } from '../../model/textCommands';
import { namesOf, NEW_NAME, nextNumbers, textRow, type TextKind } from '../../model/texts';
import { tidyAngle } from '../../model/placement';
import { resizedName, TURN_STEP } from '../../model/turnItems';
import type { NameLook, TextList, Vec2 } from '../../model/types';
import { textAt } from '../hit';
import { putBack, showText } from '../writing';
import { isClick, newId, type Tool, type ToolContext, type ToolPointer } from './tool';

/** Click to set a name or a note down and type it; click one to pick it, drag it to move it. */
export class TextTool implements Tool {
  readonly id = 'text';
  /** What a click sets down. */
  kind: 'name' | 'note' = 'name';
  /** What the next name has. */
  look: NameLook = { ...NEW_NAME };
  /** The name picked last: the next one gets what it has now. */
  private last: string | null = null;
  private press: { start: Vec2; on: { id: string; from: Vec2; before: { kind: TextKind; list: TextList<unknown> } | null } | null } | null = null;
  private over = false;

  constructor(private ctx: ToolContext) {}

  /** Changes what the next name gets. */
  setLook(patch: Partial<NameLook>): void {
    this.last = null;
    this.look = { ...this.look, ...patch };
  }

  onPointerDown(e: ToolPointer): void {
    if (e.button !== 0) return;
    // The release of an earlier drag can get lost, as when another window came in front.
    if (this.press) this.commitPending();
    this.ctx.writing.land();
    const hit = textAt(this.ctx, e.grid);
    this.press = { start: e.grid, on: hit && { id: hit.item.id, from: hit.item.pos, before: null } };
    if (!hit) return;
    this.kind = hit.kind === 'names' ? 'name' : 'note';
    this.ctx.select([hit.item.id]);
    this.sync();
  }

  onPointerMove(e: ToolPointer): void {
    const { press } = this, on = press?.on;
    this.over = !!on || !!textAt(this.ctx, e.grid);
    if (!on || (!on.before && isClick(this.ctx, press!.start, e.grid))) return;
    const shown = showText(this.ctx.doc, on.id, { pos: { x: on.from.x + e.grid.x - press!.start.x, y: on.from.y + e.grid.y - press!.start.y } });
    if (!shown) return;
    on.before ??= shown;
    this.ctx.refresh();
  }

  onPointerUp(e: ToolPointer): void {
    const { press } = this;
    if (!press) return;
    if (press.on) return void this.commitPending();
    this.press = null;
    const { x, y } = e.grid, { doc } = this.ctx;
    // Now, and not at the press: until then the browser takes the cursor out of a field.
    if (isClick(this.ctx, press.start, e.grid) && x >= 0 && y >= 0 && x <= doc.width && y <= doc.height) this.setDown({ x, y });
  }

  private setDown(pos: Vec2): void {
    const { ctx } = this, { doc } = ctx, kind = this.kind === 'name' ? 'names' : 'notes';
    const closed = refusal(textRow(doc, kind));
    if (closed) return ctx.notify(closed.notice, closed.blocked);
    this.sync();
    const id = newId();
    ctx.writing.add(kind, kind === 'names' ? { id, pos, text: '', ...this.look } : { id, pos, number: nextNumbers(doc, 1)[0], title: '', text: '' });
    ctx.select([id]);
    ctx.editText(id);
  }

  onDoubleClick(e: ToolPointer): void {
    const hit = textAt(this.ctx, e.grid);
    if (hit) this.ctx.editText(hit.item.id);
  }

  onPointerLeave(): void {
    this.over = false;
  }

  cursor(): string {
    return this.over ? 'move' : 'crosshair';
  }

  sync(): void {
    const { ctx } = this, picked = ctx.selected();
    const one = picked.length === 1 && namesOf(ctx.doc).some((n) => n.id === picked[0]);
    if (one) this.last = picked[0];
    const n = isOpen(textRow(ctx.doc, 'names')) && namesOf(ctx.doc).find((x) => x.id === this.last);
    if (n) this.look = { letters: n.letters, size: n.size, color: n.color, rotation: n.rotation };
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      if (!this.press) return false;
      this.cancel();
      return true;
    }
    // Before a key takes the last name away.
    this.sync();
    if (this.ctx.selected().length || this.kind === 'note') return false;
    const a = this.ctx.keyAction(k);
    if (a === 'rotate' || a === 'rotate-back') this.setLook({ rotation: tidyAngle(this.look.rotation + (a === 'rotate' ? TURN_STEP : -TURN_STEP)) });
    else if (a === 'bigger' || a === 'smaller') this.setLook({ size: resizedName(this.look.size, a) });
    else return false;
    this.ctx.settingsChanged();
    return true;
  }

  /** Records a drag as one step. */
  commitPending(): boolean {
    const on = this.press?.on, { doc, history } = this.ctx;
    this.press = null;
    if (!on?.before) return false;
    const list = doc[on.before.kind] as TextList<{ id: string; pos: Vec2 }> | undefined, to = list?.items.find((x) => x.id === on.id)?.pos;
    putBack(doc, on.before as Parameters<typeof putBack>[1]);
    if (to) history.apply((on.before.kind === 'names' ? updateName : updateNote)(on.id, { pos: to }));
    this.ctx.refresh();
    return false;
  }

  cancel(): void {
    const before = this.press?.on?.before;
    this.press = null;
    if (!before) return;
    putBack(this.ctx.doc, before as Parameters<typeof putBack>[1]);
    this.ctx.refresh();
  }
}
