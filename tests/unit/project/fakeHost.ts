import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc, PlacedObject } from '../../../src/model/types';
import type { EditorHost } from '../../../src/project/session';
import type { MapView } from '../../../src/render/viewport';

export const obj = (id: string): PlacedObject => ({ id, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
export const named = (name: string): MapDoc => {
  const d = createMap({});
  d.name = name;
  return d;
};
/** An editor without a picture. */
export class FakeHost implements EditorHost {
  doc: MapDoc;
  history: History;
  view: MapView = { zoom: 1, offset: { x: 0, y: 0 } };
  calls: { doc: MapDoc; history?: History; view?: MapView | null }[] = [];
  pending: (() => void) | null = null;
  constructor() {
    this.doc = createMap({});
    this.history = new History(this.doc);
    this.watch();
  }
  setDoc(doc: MapDoc, history?: History, view?: MapView | null): void {
    this.calls.push({ doc, history, view });
    this.doc = doc;
    this.history = history ?? new History(doc);
    this.watch();
    if (view) this.view = view;
    this.subs.doc.forEach((cb) => cb());
  }
  currentView(): MapView {
    return this.view;
  }
  private subs = { history: new Set<() => void>(), doc: new Set<() => void>() };
  private unwatch: (() => void) | null = null;
  on(event: 'history' | 'doc', cb: () => void): () => void {
    this.subs[event].add(cb);
    return () => this.subs[event].delete(cb);
  }
  private watch(): void {
    this.unwatch?.();
    this.unwatch = this.history.onChange(() => this.subs.history.forEach((cb) => cb()));
  }
  finishPending(): void {
    const p = this.pending;
    this.pending = null;
    p?.();
  }
}
