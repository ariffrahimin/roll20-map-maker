import type { MapDoc } from './types';

export interface Command {
  label: string;
  do(doc: MapDoc): void;
  undo(doc: MapDoc): void;
  /** Memory this step holds (e.g. paint before/after copies), counted against the history's byte budget. */
  bytes?: number;
}

/** Undo memory budget: big paint strokes on large maps can hold tens of MB each. */
export const HISTORY_MAX_BYTES = 256 * 1024 * 1024;

/** Undo/redo stack over one map. Commands mutate the map in place. */
export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  /** Length of `done` when last saved; -1 when that state can no longer be reached. */
  private savedAt = 0;
  private listeners = new Set<() => void>();

  constructor(private doc: MapDoc, private limit = 200, private maxBytes = HISTORY_MAX_BYTES) {}

  apply(c: Command): void {
    c.do(this.doc);
    if (this.savedAt > this.done.length) this.savedAt = -1;
    this.done.push(c);
    this.undone = [];
    while (this.done.length > 1 && (this.done.length > this.limit || this.bytes > this.maxBytes)) this.trimOldest();
    this.emit();
  }

  /** Memory held by the done steps. */
  get bytes(): number {
    return this.done.reduce((n, x) => n + (x.bytes ?? 0), 0);
  }

  /** Forgets the oldest done step (to free memory); false when there is none. */
  dropOldest(): boolean {
    if (!this.done.length) return false;
    this.trimOldest();
    this.emit();
    return true;
  }

  private trimOldest(): void {
    this.done.shift();
    this.savedAt = this.savedAt > 0 ? this.savedAt - 1 : -1;
  }

  undo(): boolean {
    const c = this.done.pop();
    if (!c) return false;
    c.undo(this.doc);
    this.undone.push(c);
    this.emit();
    return true;
  }

  redo(): boolean {
    const c = this.undone.pop();
    if (!c) return false;
    c.do(this.doc);
    this.done.push(c);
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

  markSaved(): void {
    this.savedAt = this.done.length;
    this.emit();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}
