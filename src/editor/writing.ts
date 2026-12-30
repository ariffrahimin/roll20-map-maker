import type { History } from '../model/history';
import { addTexts, deleteTexts, updateName, updateNote } from '../model/textCommands';
import { cutText, NAME_MAX, NOTE_MAX, TITLE_MAX, type TextKind } from '../model/texts';
import type { MapDoc, MapName, MapNote, TextList } from '../model/types';
import type { ToolContext } from './tools/tool';

type Item = MapName | MapNote;
const listOf = (doc: MapDoc, kind: TextKind): TextList<Item> | undefined => doc[kind];
const put = (doc: MapDoc, kind: TextKind, list: TextList<Item> | undefined): void => {
  if (list) Object.assign(doc, { [kind]: list }); else delete doc[kind];
};

/** Shows a name or note with other values, outside the history: whoever does it puts the list back that this returns. Undefined when it is gone. */
export function showText(doc: MapDoc, id: string, patch: Partial<MapName & MapNote>): { kind: TextKind; list: TextList<Item> } | undefined {
  for (const kind of ['names', 'notes'] as const) {
    const list = listOf(doc, kind);
    if (!list?.items.some((x) => x.id === id)) continue;
    put(doc, kind, { ...list, items: list.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    return { kind, list };
  }
  return undefined;
}

/** Puts back a list that `showText` changed. */
export const putBack = (doc: MapDoc, { kind, list }: { kind: TextKind; list: TextList<Item> }): void => put(doc, kind, list);

/** What is being typed. `before` is the list as the history knows it. */
interface Typed { id: string; kind: TextKind; fresh: boolean; before: TextList<Item> | undefined; doc: MapDoc; history: History }

/** Without the blanks round it; the lines within a note stay as they are. */
const tidy = <T extends Item>(x: T): T => ('title' in x ? { ...x, title: x.title.trim(), text: x.text.trimEnd() } : { ...x, text: x.text.trim() });

/**
 * A name or note while it is typed: the map shows each letter, the history gets one step when it ends. It ends by itself
 * before any other step, so that each can be undone on its own.
 */
export class Writing {
  private now: Typed | null = null;
  private letters = 0;

  /** `onUnsaved` is called when `unsaved` changes. */
  constructor(private ctx: Pick<ToolContext, 'doc' | 'history' | 'refresh' | 'select' | 'selected'>, private onUnsaved: () => void = () => {}) {}

  get id(): string | null {
    return this.now?.id ?? null;
  }

  /** Whether it was just set down and is not in the history yet: its look can then be changed with `show` too. */
  get fresh(): boolean {
    return !!this.now?.fresh;
  }

  /** Grows with everything shown: the recovery copy goes by it. */
  get count(): number {
    return this.letters;
  }

  /** Whether the map shows something that the history doesn't know of and that a file would keep. */
  get unsaved(): boolean {
    const { now } = this, item = this.item();
    if (!now || !item) return false;
    if (now.fresh) return now.kind === 'notes' || !!item.text.trim();
    return !same(item, now.before!.items.find((x) => x.id === now.id)!);
  }

  private item(): Item | undefined {
    return this.now ? listOf(this.now.doc, this.now.kind)?.items.find((x) => x.id === this.now!.id) : undefined;
  }

  /** Sets a new one down and begins with it. */
  add(kind: TextKind, item: Item): void {
    this.land();
    const { doc } = this.ctx, before = listOf(doc, kind);
    put(doc, kind, { ...before, items: [...(before?.items ?? []), item] });
    this.begin({ id: item.id, kind, fresh: true, before });
    this.letters++;
    this.ctx.refresh();
  }

  /** Goes on with one that is on the map. */
  edit(id: string): void {
    if (this.id === id) return;
    this.land();
    const { doc } = this.ctx, kind = (['names', 'notes'] as const).find((k) => listOf(doc, k)?.items.some((x) => x.id === id));
    if (kind) this.begin({ id, kind, fresh: false, before: listOf(doc, kind) });
  }

  private begin(t: Omit<Typed, 'doc' | 'history'>): void {
    const { doc, history } = this.ctx;
    this.now = { ...t, doc, history };
    history.before = () => this.land();
  }

  show(patch: Partial<Omit<MapName, 'id'>> & Partial<Omit<MapNote, 'id' | 'number'>>): void {
    const { now, unsaved } = this;
    if (!now) return;
    const cut = { ...patch };
    if (cut.text !== undefined) cut.text = cutText(cut.text, now.kind === 'names' ? NAME_MAX : NOTE_MAX);
    if (cut.title !== undefined) cut.title = cutText(cut.title, TITLE_MAX);
    if (!showText(now.doc, now.id, cut)) return;
    this.letters++;
    this.ctx.refresh();
    if (this.unsaved !== unsaved) this.onUnsaved();
  }

  /** Records it as one step. A name left empty goes; what didn't change is no step. */
  land(): void {
    const { now, unsaved } = this, shown = this.item();
    this.now = null;
    if (!now) return;
    now.history.before = null;
    if (!shown) return;
    const item = tidy(shown), empty = !('title' in item) && !item.text;
    put(now.doc, now.kind, now.before);
    if (now.fresh) {
      if (!empty) now.history.apply('title' in item ? addTexts([], [item]) : addTexts([item], []));
    } else if (empty) now.history.apply(deleteTexts([now.id], 'Delete name'));
    else if (!same(item, tidy(now.before!.items.find((x) => x.id === now.id)!))) {
      now.history.apply('title' in item ? updateNote(now.id, { title: item.title, text: item.text }) : updateName(now.id, { text: item.text }));
    }
    if (unsaved) this.onUnsaved();
    if (empty) this.ctx.select(this.ctx.selected().filter((id) => id !== now.id));
    this.ctx.refresh();
  }

  /** Takes back a name just set down that has no letter yet: for Undo, which then does nothing else. */
  dropEmpty(): boolean {
    if (!this.now?.fresh || this.unsaved) return false;
    this.land();
    return true;
  }
}

const same = (a: Item, b: Item): boolean => a.text === b.text && ('title' in a ? a.title === (b as MapNote).title : true);
