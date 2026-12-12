import type { MapDoc } from './types';

export interface Command {
  label: string;
  do(doc: MapDoc): void;
  undo(doc: MapDoc): void;
}

/** Undo/redo stack over one map. Commands mutate the map in place. */
export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  /** Length of `done` when last saved; -1 when that state can no longer be reached. */
  private savedAt = 0;
  private listeners = new Set<() => void>();

  constructor(private doc: MapDoc, private limit = 200) {}

  apply(c: Command): void {
    c.do(this.doc);
    if (this.savedAt > this.done.length) this.savedAt = -1;
    this.done.push(c);
    this.undone = [];
    if (this.done.length > this.limit) {
      this.done.shift();
      this.savedAt = this.savedAt > 0 ? this.savedAt - 1 : -1;
    }
    this.emit();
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
