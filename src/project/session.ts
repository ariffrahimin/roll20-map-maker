import { History, HISTORY_MAX_BYTES, nextRevision, type Command, type SavePoint } from '../model/history';
import type { StoredAsset } from '../assets/types';
import { floorOrder, floorShift, insertLevel, tidyFloors, type FloorWay } from '../model/floors';
import type { AssetId, FloorOf, MapDoc } from '../model/types';
import { SCREEN_PX_PER_SQUARE, type MapView } from '../render/viewport';
import { newMapId, type ArchiveMap, type LoadedArchive, type ProjectArchive } from './projectArchive';
import { ProjectFormatError, carriedArt, floorInEntries, mapEntries, readMapEntries, withFloor } from './projectFile';

/** The editor the session swaps maps into; the App satisfies it. Whatever it holds is the open map. */
export interface EditorHost {
  doc: MapDoc;
  history: History;
  setDoc(doc: MapDoc, history?: History, view?: MapView | null): void;
  currentView(): MapView;
  /** Finishes what is half drawn, as far as it can stand on its own, into the open map's history. */
  finishPending(): void;
  /**
   * Fires when the open map's undo history changes ('history'), or when another map is swapped in or the open one's
   * size changes ('doc').
   */
  on(event: 'history' | 'doc', cb: () => void): () => void;
}

export interface SessionMap {
  readonly id: string;
  readonly name: string;
  readonly openable: boolean;
  readonly problem?: string;
  /** The building it belongs to, if it is a floor. */
  readonly floor?: FloorOf;
}

/** The state of a project when a save took its snapshot; see `ProjectSession.markSaved`. */
export interface ProjectSavePoint {
  readonly project: number;
  readonly maps: ReadonlyMap<History, SavePoint>;
}

/** A map the session holds. The open map's doc, history and view live in the host instead. */
interface Entry {
  id: string;
  name: string;
  doc: MapDoc | null;
  history: History | null;
  view: MapView | null;
  raw?: Record<string, Uint8Array>;
  problem?: string;
  /** Of a map that can't be read; the others' is in their doc. */
  floor?: FloorOf;
}

/** Runs `swap`, which puts another map in the host. If that throws, the host gets back the map, undo steps and view it had, after `restore`. */
function orPutBack(host: EditorHost, swap: () => void, restore: () => void = () => {}): void {
  const { doc, history } = host, view = host.currentView();
  try {
    swap();
  } catch (e) {
    restore();
    try {
      // The App has put its own map back already.
      if (host.doc !== doc || host.history !== history) host.setDoc(doc, history, view);
    } catch {
      // What was wrong with the new map is what has to be told.
    }
    throw e;
  }
}

function putFloor(doc: MapDoc, floor: FloorOf | undefined): void {
  if (floor) doc.floor = floor;
  else delete doc.floor;
}

/** Makes these maps, highest first, the floors of one new building; one alone stays a map of its own. */
function build(docs: MapDoc[], ground: number): void {
  if (docs.length < 2) return;
  const building = newMapId();
  docs.forEach((d, i) => { d.floor = { building, level: ground - i, ...(i < ground && { open: true as const }) }; });
}

export class ProjectSession {
  private entries: Entry[];
  private active: string;
  /** Map ids, least recently open first. */
  private recency: string[];
  private changed: boolean;
  /** Counts project changes (list, names), so a save point can tell whether one came after it. */
  private projectEdits = 0;
  /** Revision of the last project change. */
  private projectRevision = nextRevision();
  private listeners = new Set<() => void>();
  private unhook: (() => void) | null = null;

  /**
   * @param fileImages The opened file's images as stored in it, including ones this machine can't read,
   *   so a save keeps them even though the library doesn't hold them.
   */
  private constructor(private host: EditorHost, public name: string, entries: Entry[], active: string, public path: string | null, changed: boolean, private fileAssets: ReadonlySet<AssetId>, readonly fileImages: ReadonlyMap<AssetId, StoredAsset>) {
    this.entries = entries;
    this.active = active;
    this.recency = [active];
    this.changed = changed;
  }

  /** A new project with one map, or with the floors of a building, highest first, open at the one at `ground`. */
  static blank(host: EditorHost, name: string, maps: MapDoc | MapDoc[], ground = 0): ProjectSession {
    const docs = Array.isArray(maps) ? maps : [maps], first = docs[ground];
    build(docs, ground);
    host.setDoc(first, new History(first), null);
    const entries = docs.map((doc): Entry => (doc === first ? { id: newMapId(), name: doc.name, doc: null, history: null, view: null } : { id: newMapId(), name: doc.name, doc, history: new History(doc), view: null }));
    return new ProjectSession(host, name, entries, entries[ground].id, null, true, new Set(), new Map());
  }

  /**
   * Opens the project on the first of its maps that can be shown. Those before it become unreadable ones, also in `a`,
   * where the caller finds which to name. When none can be shown it throws, and the host keeps what it had.
   */
  static fromArchive(host: EditorHost, a: LoadedArchive, path: string | null): ProjectSession {
    const readable = a.maps.filter((m) => m.doc);
    if (!readable.length) throw new ProjectFormatError('None of the maps in this project can be read.');
    let why: unknown;
    for (const first of readable) {
      const doc = first.doc!;
      try {
        orPutBack(host, () => host.setDoc(doc, new History(doc), null));
      } catch (e) {
        why ??= e;
        Object.assign(first, { name: doc.name, doc: null, raw: mapEntries(doc), problem: 'This map can’t be shown.' });
        continue;
      }
      const entries = a.maps.map((m): Entry => ({
        id: m.id,
        name: m.doc ? m.doc.name : m.name,
        doc: m === first ? null : m.doc,
        history: m !== first && m.doc ? new History(m.doc) : null,
        view: null,
        raw: m.raw,
        problem: m.problem,
        ...(m.raw && !m.doc && { floor: floorInEntries(m.raw) }),
      }));
      const s = new ProjectSession(host, a.name, entries, first.id, path, false, a.fileAssets, a.userAssets);
      s.settle();
      return s;
    }
    throw why;
  }

  get maps(): readonly SessionMap[] {
    return this.entries.map((e) => ({ id: e.id, name: e.id === this.active ? this.host.doc.name : e.doc ? e.doc.name : e.name, openable: this.isOpenable(e), problem: e.problem, floor: this.floorOf(e) }));
  }

  /** The maps of a map's building, highest first; none when it is a map of its own. */
  building(id = this.active): readonly SessionMap[] {
    const maps = this.maps, building = maps.find((m) => m.id === id)?.floor?.building;
    return building === undefined ? [] : maps.filter((m) => m.floor?.building === building);
  }

  /** The open map's building as far as it can be read, highest floor first. */
  floorDocs(): readonly MapDoc[] {
    return this.building().flatMap((m) => this.docOf(this.find(m.id)) ?? []);
  }

  /** A map of the project; null when it can't be read. */
  mapDoc(id: string): MapDoc | null {
    return this.docOf(this.find(id));
  }

  private docOf(e: Entry): MapDoc | null {
    return e.doc ?? (e.id === this.active ? this.host.doc : null);
  }

  private floorOf(e: Entry): FloorOf | undefined {
    const doc = this.docOf(e);
    return doc ? doc.floor : e.floor;
  }

  private setFloor(e: Entry, floor: FloorOf | undefined): void {
    const doc = this.docOf(e), was = this.floorOf(e);
    if (was?.building === floor?.building && was?.level === floor?.level && was?.open === floor?.open) return;
    if (!doc) {
      e.floor = floor;
      e.raw = withFloor(e.raw!, floor);
    } else putFloor(doc, floor);
  }

  /** Puts each building's floors together and in order, numbers them, and ends buildings of one map. */
  private settle(): void {
    const now = () => this.entries.map((e) => ({ id: e.id, floor: this.floorOf(e) }));
    const tidy = tidyFloors(now());
    for (const e of this.entries) this.setFloor(e, tidy.get(e.id));
    this.entries = floorOrder(now()).map((id) => this.find(id));
  }

  get activeId(): string {
    return this.active;
  }

  /** Moves on every change to any map or to the project, never back: equal revisions mean nothing changed. */
  get revision(): number {
    return Math.max(this.projectRevision, ...this.histories().map((h) => h.revision));
  }

  get dirty(): boolean {
    return this.changed || this.host.history.dirty || this.entries.some((e) => e.history?.dirty);
  }

  /** The user and pack pictures that any map of the project uses. */
  usedArt(): Set<AssetId> {
    return new Set([this.host.doc, ...this.entries.flatMap((e) => (e.id !== this.active && e.doc ? [e.doc] : []))].flatMap(carriedArt));
  }

  /** Images in the original file that must be kept while a map can't be read. */
  get keepAssets(): ReadonlySet<AssetId> {
    return this.entries.some((e) => !this.isOpenable(e)) ? this.fileAssets : new Set();
  }

  private isOpenable(e: Entry): boolean {
    return e.id === this.active || e.doc !== null;
  }

  private find(id: string): Entry {
    const e = this.entries.find((x) => x.id === id);
    if (!e) throw new Error(`No map ${id}`);
    return e;
  }

  /** Opens a map as it was left, or, going from floor to floor, at the place that is in view now. */
  switchTo(id: string, at: 'its view' | 'same place' = 'its view'): void {
    if (id === this.active) return;
    const target = this.find(id);
    if (!target.doc) throw new Error('This map can’t be opened.');
    this.host.finishPending();
    this.swap(() => {
      this.stash();
      if (at === 'same place') target.view = this.sameView(target.doc!);
      this.show(target);
    });
    this.touch();
  }

  /** The view of the open map, on another floor's squares. */
  private sameView(to: MapDoc): MapView {
    const { zoom, offset } = this.host.currentView(), d = floorShift(this.host.doc, to), px = zoom * SCREEN_PX_PER_SQUARE;
    return { zoom, offset: { x: offset.x - d.x * px, y: offset.y - d.y * px } };
  }

  /** Runs a change to the list that opens another map. If that map can't be shown, the list, the open map and its undo steps stay as they were. */
  private swap(change: () => void): void {
    const { active, recency } = this, list = [...this.entries], held = list.map((e) => ({ ...e })), docs = list.map((e) => this.docOf(e)), floors = docs.map((d) => d?.floor);
    try {
      orPutBack(this.host, change, () => {
        list.forEach((e, i) => Object.assign(e, held[i]));
        this.entries = list;
        this.active = active;
        this.recency = recency;
        docs.forEach((d, i) => { if (d) putFloor(d, floors[i]); });
      });
    } catch (e) {
      // Who follows the list may have seen it half changed.
      this.emit();
      throw e;
    }
  }

  /** Moves the host's open map into its entry. */
  private stash(): void {
    const cur = this.find(this.active);
    cur.doc = this.host.doc;
    cur.history = this.host.history;
    cur.view = this.host.currentView();
    cur.name = this.host.doc.name;
  }

  /** Puts an entry's map in the host and makes it the open one. */
  private show(e: Entry): void {
    const { doc, history, view } = e;
    e.doc = null;
    e.history = null;
    e.view = null;
    this.active = e.id;
    this.recency = this.recency.filter((x) => x !== e.id).concat(e.id);
    this.host.setDoc(doc!, history ?? undefined, view);
  }

  addMap(doc: MapDoc): string {
    return this.append(doc, this.entries.length);
  }

  /**
   * Puts `doc` directly above or below a map, which becomes a ground floor if it was a map of its own, and opens it: at the
   * place that is in view if that is a floor of the same building, else whole. Above the ground it is open around its house.
   */
  addFloor(beside: string, way: FloorWay, doc: MapDoc): string {
    this.host.finishPending();
    const e: Entry = { id: newMapId(), name: doc.name, doc, history: new History(doc), view: null };
    this.swap(() => {
      this.stash();
      const next = this.find(beside), here = this.floorOf(next) ?? { building: newMapId(), level: 0 };
      this.setFloor(next, here);
      const { level, moved } = insertLevel(here.level, way);
      for (const x of this.entries) {
        const f = this.floorOf(x);
        if (f?.building === here.building) this.setFloor(x, { ...f, level: moved(f.level) });
      }
      if (this.host.doc.floor?.building === here.building) e.view = this.sameView(doc);
      doc.floor = { building: here.building, level, ...(level > 0 && { open: true as const }) };
      this.entries.splice(this.entries.indexOf(next) + 1, 0, e);
      this.settle();
      this.show(e);
    });
    this.touch(true);
    return e.id;
  }

  /** Adds the maps of a new building, highest floor first, and opens the one at `ground`. */
  addBuilding(docs: MapDoc[], ground: number): string {
    this.host.finishPending();
    build(docs, ground);
    const added = docs.map((doc): Entry => ({ id: newMapId(), name: doc.name, doc, history: new History(doc), view: null }));
    this.swap(() => {
      this.stash();
      this.entries.push(...added);
      this.show(added[ground]);
    });
    this.touch(true);
    return added[ground].id;
  }

  /** Applies a step to a map that need not be open; Undo takes it back there. */
  applyTo(id: string, c: Command): void {
    const e = this.find(id), history = id === this.active ? this.host.history : e.history;
    if (!history) throw new Error('This map can’t be opened.');
    history.apply(c);
    this.touch();
  }

  private append(doc: MapDoc, index: number): string {
    this.host.finishPending();
    const e: Entry = { id: newMapId(), name: doc.name, doc, history: new History(doc), view: null };
    this.swap(() => {
      this.stash();
      this.entries.splice(index, 0, e);
      this.show(e);
    });
    this.touch(true);
    return e.id;
  }

  duplicateMap(id: string): string {
    const e = this.find(id);
    if (!this.isOpenable(e)) throw new Error('This map can’t be opened.');
    if (id === this.active) this.host.finishPending();
    const src = id === this.active ? this.host.doc : e.doc!;
    const copy = readMapEntries(mapEntries(src));
    copy.name = `Copy of ${src.name}`;
    // A map of its own, after the whole building it comes from.
    delete copy.floor;
    const building = this.building(id), last = building.length ? this.find(building[building.length - 1].id) : e;
    return this.append(copy, this.entries.indexOf(last) + 1);
  }

  renameMap(id: string, name: string): void {
    const e = this.find(id);
    if (!this.isOpenable(e)) throw new Error('This map can’t be renamed.');
    const doc = id === this.active ? this.host.doc : e.doc!;
    doc.name = name;
    e.name = name;
    this.touch(true);
  }

  deleteMap(id: string): void {
    const e = this.find(id);
    const index = this.entries.indexOf(e);
    if (this.isOpenable(e) && this.entries.filter((x) => this.isOpenable(x)).length <= 1) throw new Error('A project needs at least one map');
    if (id === this.active) {
      // The next one, else the one before it: of its own building as long as there is one.
      const building = this.floorOf(e)?.building, near = [...this.entries.slice(index + 1), ...this.entries.slice(0, index).reverse()].filter((x) => x.doc);
      const next = near.find((x) => building !== undefined && this.floorOf(x)?.building === building) ?? near[0];
      this.host.finishPending();
      this.swap(() => {
        this.entries.splice(index, 1);
        this.recency = this.recency.filter((x) => x !== id);
        this.settle();
        this.show(next);
      });
    } else {
      this.entries.splice(index, 1);
      this.recency = this.recency.filter((x) => x !== id);
      this.settle();
    }
    this.touch(true);
  }

  /** What a map would change places with: the next floor of its building, or a whole building or map beside it. */
  private beside(id: string, delta: -1 | 1): Entry[] {
    const e = this.find(id), own = this.floorOf(e)?.building, next = this.entries[this.entries.indexOf(e) + delta];
    if (!next) return [];
    const building = this.floorOf(next)?.building;
    if (own !== undefined) return building === own ? [next] : [];
    return building === undefined ? [next] : this.entries.filter((x) => this.floorOf(x)?.building === building);
  }

  /** Whether moving it up or down in the list does anything: a floor stays in its building. */
  canMove(id: string, delta: -1 | 1): boolean {
    return this.beside(id, delta).length > 0;
  }

  moveMap(id: string, delta: -1 | 1): void {
    const e = this.find(id), past = this.beside(id, delta), floor = this.floorOf(e);
    if (!past.length) return;
    if (floor) {
      const other = this.floorOf(past[0])!, { level } = floor;
      this.setFloor(e, { ...floor, level: other.level });
      this.setFloor(past[0], { ...other, level });
      this.settle();
    } else {
      this.entries.splice(this.entries.indexOf(e), 1);
      this.entries.splice(delta < 0 ? this.entries.indexOf(past[0]) : this.entries.indexOf(past[past.length - 1]) + 1, 0, e);
    }
    this.touch(true);
  }

  renameProject(name: string): void {
    this.name = name;
    this.touch(true);
  }

  toArchive(): ProjectArchive {
    return {
      name: this.name,
      maps: this.entries.map((e): ArchiveMap => {
        const doc = e.id === this.active ? this.host.doc : e.doc;
        return doc ? { id: e.id, name: doc.name, doc } : { id: e.id, name: e.name, doc: null, raw: e.raw, problem: e.problem };
      }),
    };
  }

  /** The project as it is now, to mark saved once the file holding it is written. */
  savePoint(): ProjectSavePoint {
    const maps = new Map<History, SavePoint>();
    for (const h of this.histories()) maps.set(h, h.savePoint());
    return { project: this.projectEdits, maps };
  }

  /** Marks the project as saved at `at` (default: now); changes made since stay unsaved. */
  markSaved(path: string | null, at: ProjectSavePoint = this.savePoint()): void {
    this.path = path;
    this.changed = this.projectEdits !== at.project;
    for (const h of this.histories()) {
      const p = at.maps.get(h);
      if (p) h.markSaved(p);
    }
    this.touch();
  }

  markUnsaved(): void {
    this.changed = true;
    this.projectEdits++;
    this.projectRevision = nextRevision();
    this.touch();
  }

  private histories(): History[] {
    return [this.host.history, ...this.entries.flatMap((e) => (e.history ? [e.history] : []))];
  }

  /** Keeps total undo memory within `maxBytes`: least recently used other maps first, the open map last. */
  enforceUndoBudget(maxBytes = HISTORY_MAX_BYTES): void {
    const stored = new Map(this.entries.filter((e) => e.history).map((e) => [e.id, e.history!]));
    const order = this.recency.filter((id) => stored.has(id)).map((id) => stored.get(id)!);
    for (const e of this.entries) if (e.history && !order.includes(e.history)) order.unshift(e.history);
    order.push(this.host.history);
    let total = order.reduce((n, h) => n + h.bytes, 0);
    let dropped = false;
    for (const h of order) {
      while (total > maxBytes) {
        const before = h.bytes;
        if (!h.dropOldest()) break;
        dropped = true;
        total -= before - h.bytes;
      }
    }
    if (dropped) this.emit();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    if (!this.unhook) {
      const offs = (['history', 'doc'] as const).map((e) => this.host.on(e, () => this.emit()));
      this.unhook = () => offs.forEach((off) => off());
    }
    return () => {
      this.listeners.delete(cb);
      if (!this.listeners.size) {
        this.unhook?.();
        this.unhook = null;
      }
    };
  }

  private touch(project = false): void {
    if (project) {
      this.changed = true;
      this.projectEdits++;
      this.projectRevision = nextRevision();
    }
    this.emit();
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb();
  }
}
