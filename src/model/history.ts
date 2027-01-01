import type { FloorWay } from './floors';
import type { MapDoc } from './types';

export interface Command {
  label: string;
  do(doc: MapDoc): void;
  undo(doc: MapDoc): void;
  /** Memory this step holds (e.g. paint before/after copies), counted against the history's byte budget. */
  bytes?: number;
}

/** What a step does on one map of the project, for a step on several floors. */
export interface FloorStep { id: string; command: Command }
/** A floor that a step adds, with what is done on it first. */
export interface NewFloor { doc: MapDoc; way: FloorWay; command: Command }

/** Undo memory budget: big paint strokes on large maps can hold tens of MB each. */
export const HISTORY_MAX_BYTES = 256 * 1024 * 1024;

let clock = 0;
/** A number no earlier call returned: stamps changes so the newest change anywhere has the largest. */
export const nextRevision = (): number => ++clock;

/** A state of a history, taken when a save takes its snapshot; see `History.markSaved`. */
export interface SavePoint {
  /** The last done step then; null when there was none. */
  readonly top: Command | null;
  /** Steps dropped from the oldest end by then. */
  readonly trimmed: number;
}

/** Undo/redo stack over one map. Commands mutate the map in place. */
export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  /** Length of `done` when last saved; -1 when that state can no longer be reached. */
  private savedAt = 0;
  /** Steps dropped from the oldest end so far. */
  private trimmed = 0;
  private stamp = nextRevision();
  /** The revision at which each step was done, or redone, last. */
  private doneAt = new WeakMap<Command, number>();
  private listeners = new Set<() => void>();
  /** Ends what is still being typed on the map, as a step of its own, before another step is done, undone or redone. */
  before: (() => void) | null = null;
  /** Told of steps that can't be reached any more: 'old' ones dropped from the oldest end, 'undone' ones wiped by a new step. */
  forgot: ((steps: Command[], which: 'old' | 'undone') => void) | null = null;
  /** While above 0, who listens is told later; see `together`. */
  private held = 0;
  private owed = false;

  constructor(readonly doc: MapDoc, private limit = 200, private maxBytes = HISTORY_MAX_BYTES) {}

  /** Runs `work` and only then tells who listens to these histories: nobody sees a step that is done on some of its maps only. */
  static together(histories: readonly History[], work: () => void): void {
    for (const h of histories) h.held++;
    try {
      work();
    } finally {
      for (const h of histories) h.held--;
      for (const h of histories) if (h.owed) h.emit();
    }
  }

  /** Changes on every apply, undo and redo, to a number larger than any revision before it. */
  get revision(): number {
    return this.stamp;
  }

  apply(c: Command): void {
    this.settle();
    c.do(this.doc);
    this.record(c);
  }

  /** Takes in a step that has been done on the map already, for one that is done on several maps before any of them records it. */
  record(c: Command): void {
    this.stamp = nextRevision();
    if (this.savedAt > this.done.length) this.savedAt = -1;
    this.done.push(c);
    this.doneAt.set(c, this.stamp);
    const { undone } = this, old: Command[] = [];
    this.undone = [];
    while (this.done.length > 1 && (this.done.length > this.limit || this.bytes > this.maxBytes)) old.push(this.trimOldest());
    if (undone.length) this.forgot?.(undone, 'undone');
    if (old.length) this.forgot?.(old, 'old');
    this.emit();
  }

  /** Ends what is still being typed; see `before`. Who decides by `top` or `next` calls this first. */
  settle(): void {
    const { before } = this;
    this.before = null;
    before?.();
  }

  /** The last done step; null when there is none. */
  get top(): Command | null {
    return this.done.at(-1) ?? null;
  }

  /** The revision at which `top` was done, or redone; 0 when there is none. */
  get topDoneAt(): number {
    return (this.top && this.doneAt.get(this.top)) ?? 0;
  }

  /** The first of the done steps that are kept; null when there is none. */
  get oldest(): Command | null {
    return this.done[0] ?? null;
  }

  /** The next step Redo would do; null when there is none. */
  get next(): Command | null {
    return this.undone.at(-1) ?? null;
  }

  /** Memory held by the done steps. */
  get bytes(): number {
    return this.done.reduce((n, x) => n + (x.bytes ?? 0), 0);
  }

  /** Forgets the oldest done step (to free memory); false when there is none. */
  dropOldest(): boolean {
    if (!this.done.length) return false;
    const old = this.trimOldest();
    this.forgot?.([old], 'old');
    this.emit();
    return true;
  }

  /** Drops `step` with all older ones, or with all that can only be redone after it. */
  forget(step: Command, which: 'old' | 'undone'): void {
    const count = (which === 'old' ? this.done : this.undone).indexOf(step) + 1;
    if (!count) return;
    const gone = which === 'old' ? Array.from({ length: count }, () => this.trimOldest()) : this.undone.splice(0, count);
    this.forgot?.(gone, which);
    this.emit();
  }

  /** Takes out a done step that changes nothing, wherever it is; the others stay. */
  leaveOut(step: Command): void {
    const at = this.done.indexOf(step);
    if (at < 0) return;
    this.done.splice(at, 1);
    if (this.savedAt > at) this.savedAt--;
    this.emit();
  }

  private trimOldest(): Command {
    this.trimmed++;
    this.savedAt = this.savedAt > 0 ? this.savedAt - 1 : -1;
    return this.done.shift()!;
  }

  undo(): boolean {
    this.settle();
    const c = this.done.pop();
    if (!c) return false;
    c.undo(this.doc);
    this.stamp = nextRevision();
    this.undone.push(c);
    this.emit();
    return true;
  }

  redo(): boolean {
    this.settle();
    const c = this.undone.pop();
    if (!c) return false;
    c.do(this.doc);
    this.stamp = nextRevision();
    this.done.push(c);
    this.doneAt.set(c, this.stamp);
    this.emit();
    return true;
  }

  canUndo(): boolean {
    return this.done.length > 0;
  }

  canRedo(): boolean {
    return this.undone.length > 0;
  }

  get dirty(): boolean {
    return this.savedAt !== this.done.length;
  }

  /** Marks the current state as never saved (e.g. a restored autosave), so no undo makes it look saved. */
  markUnsaved(): void {
    this.savedAt = -1;
    this.emit();
  }

  /** The current state, to mark saved later once the file holding it is written. */
  savePoint(): SavePoint {
    return { top: this.top, trimmed: this.trimmed };
  }

  /** Marks the state at `at` (default: now) as the saved one; steps made since stay unsaved. */
  markSaved(at: SavePoint = this.savePoint()): void {
    this.savedAt = this.positionOf(at);
    this.emit();
  }

  /** The length `done` has in the state `p`; -1 when that state can no longer be reached. */
  private positionOf(p: SavePoint): number {
    if (!p.top) return p.trimmed === this.trimmed ? 0 : -1;
    const i = this.done.indexOf(p.top);
    if (i >= 0) return i + 1;
    // Undone since: reached again by redoing up to and including it.
    const j = this.undone.indexOf(p.top);
    return j >= 0 ? this.done.length + this.undone.length - j : -1;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    this.owed = this.held > 0;
    if (this.owed) return;
    for (const cb of this.listeners) cb();
  }
}
