import { History, HISTORY_MAX_BYTES, nextRevision, type Command, type FloorStep, type NewFloor, type SavePoint } from '../model/history';
import type { AssetMeta, StoredAsset } from '../assets/types';
import { floorOrder, floorShift, insertLevel, tidyFloors, type FloorWay } from '../model/floors';
import type { AssetId, FloorOf, MapDoc } from '../model/types';
import { SCREEN_PX_PER_SQUARE, type MapView } from '../render/viewport';
import { newMapId, type ArchiveMap, type LoadedArchive, type ProjectArchive } from './projectArchive';
import { ProjectFormatError, carriedArt, floorInEntries, mapEntries, readMapEntries, withFloor } from './projectFile';
import { SharedSteps, floorsBack, type SharedStep } from './sharedSteps';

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
  /** The maps in their order, with their floors. */
  readonly list: string;
  readonly maps: ReadonlyMap<History, SavePoint>;
}

/** What Undo or Redo did on the map that is open now, and whether on others too, or the floor where something else has to be undone or redone first; null when there was nothing. */
export type StepDone = { did: Command; shared?: true } | { first: { id: string; name: string } } | null;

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
  /** Whether it was open around its house when Undo took the rest of its building away: a map of its own doesn't say. */
  wasOpen?: boolean;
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

/** Does each command on its history's map, without recording it. When one throws, those before it are undone and this throws too. */
function doAll(parts: { command: Command; history: History }[]): void {
  let n = 0;
  try {
    for (; n < parts.length; n++) parts[n].command.do(parts[n].history.doc);
  } catch (e) {
    while (n--) parts[n].command.undo(parts[n].history.doc);
    throw e;
  }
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
  private shared = new SharedSteps();
  /** Floors that Undo took away and Redo can bring back. Their histories count as long as they are here. */
  private away = new Map<string, Entry>();
  /** The list of maps when last saved: steps that add floors change it without a project change. */
  private savedList: string;
  private listeners = new Set<() => void>();
  private unhook: (() => void) | null = null;

  /**
   * @param fileImages The opened file's images as stored in it, including ones this machine can't read,
   *   so a save keeps them even though the library doesn't hold them.
   * @param fileMetas What the opened file said of its images, also of those it didn't hold.
   */
  private constructor(private host: EditorHost, public name: string, entries: Entry[], active: string, public path: string | null, changed: boolean, private fileAssets: ReadonlySet<AssetId>, readonly fileImages: ReadonlyMap<AssetId, StoredAsset>, readonly fileMetas: ReadonlyMap<AssetId, AssetMeta>) {
    this.entries = entries;
    this.active = active;
    this.recency = [active];
    this.changed = changed;
    this.savedList = this.listNow();
  }

  private listNow(): string {
    return JSON.stringify(this.entries.map((e) => {
      const f = this.floorOf(e);
      return f ? [e.id, f.building, f.level, !!f.open] : [e.id];
    }));
  }

  /** A new project with one map, or with the floors of a building, highest first, open at the one at `ground`. */
  static blank(host: EditorHost, name: string, maps: MapDoc | MapDoc[], ground = 0): ProjectSession {
    const docs = Array.isArray(maps) ? maps : [maps], first = docs[ground];
    build(docs, ground);
    host.setDoc(first, new History(first), null);
    const entries = docs.map((doc): Entry => (doc === first ? { id: newMapId(), name: doc.name, doc: null, history: null, view: null } : { id: newMapId(), name: doc.name, doc, history: new History(doc), view: null }));
    return new ProjectSession(host, name, entries, entries[ground].id, null, true, new Set(), new Map(), new Map());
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
      const s = new ProjectSession(host, a.name, entries, first.id, path, false, a.fileAssets, a.userAssets, a.fileMetas);
      s.settle();
      s.savedList = s.listNow();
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
    return this.changed || this.histories().some((h) => h.dirty) || this.savedList !== this.listNow();
  }

  /** The user and pack pictures that any map of the project uses. */
  /** All pictures at hand: the library's over the opened file's own, so that those this machine can't read are kept as they were. */
  images(library: Map<AssetId, StoredAsset>): Map<AssetId, StoredAsset> {
    return this.fileImages.size ? new Map([...this.fileImages, ...library]) : library;
  }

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
    const { active, recency } = this, putBack = this.holdList();
    try {
      orPutBack(this.host, change, () => {
        putBack();
        this.active = active;
        this.recency = recency;
      });
    } catch (e) {
      // Who follows the list may have seen it half changed.
      this.emit();
      throw e;
    }
  }

  /** What it gives back puts the list, and the floors of the maps in it, back as they are now. */
  private holdList(): () => void {
    const list = [...this.entries], held = list.map((e) => ({ ...e })), docs = list.map((e) => this.docOf(e)), floors = docs.map((d) => d?.floor);
    return () => {
      list.forEach((e, i) => Object.assign(e, held[i]));
      this.entries = list;
      docs.forEach((d, i) => { if (d) putFloor(d, floors[i]); });
    };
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

  /**
   * Does the steps as one. `added`: floors beside the building's outermost ones, outwards; the open map becomes a ground
   * floor if it was an ordinary map. When a map can't be opened or a command throws, this throws too and nothing is changed.
   */
  applyShared(steps: FloorStep[], added: NewFloor[] = []): void {
    const parts = new Map(steps.map((s) => [s.id, s.command]));
    if (parts.size < steps.length) throw new Error('Two steps for one map');
    for (const id of parts.keys()) if (!this.isOpenable(this.find(id))) throw new Error('This map can’t be opened.');
    if (!added.length && steps.length < 2) {
      for (const s of steps) this.applyTo(s.id, s.command);
      return;
    }
    // Undo there has to take the added floors away again, also when nothing else was done on the open map.
    const empty: Command | null = added.length && !parts.has(this.active) ? { label: added[0].command.label, do() {}, undo() {} } : null;
    if (empty) parts.set(this.active, empty);
    this.host.history.settle();
    const floors = added.map(({ doc, way, command }) => ({ way, command, e: { id: newMapId(), name: doc.name, doc, history: new History(doc), view: null } satisfies Entry }));
    for (const { e, command } of floors) parts.set(e.id, command);
    const step: SharedStep = { parts, from: this.active, added: new Set(floors.map(({ e }) => e.id)), away: null, ...(empty && { empty }) }, putBack = this.holdList();
    let all: ReturnType<typeof this.inOrder>;
    try {
      for (const { e, way } of floors) this.putOutermost(e, way);
      all = this.inOrder(step);
      doAll(all);
    } catch (e) {
      putBack();
      throw e;
    }
    this.shared.add(step);
    for (const { history } of all) history.forgot = this.forgot;
    History.together(this.histories(), () => { for (const { history, command } of all) history.record(command); });
    this.touch();
  }

  /** Puts a new floor above the highest or below the lowest one of the open map's building. */
  private putOutermost(e: Entry, way: FloorWay): void {
    const open = this.find(this.active);
    if (!this.floorOf(open)) this.setFloor(open, { building: newMapId(), level: 0 });
    const { building } = this.floorOf(open)!, levels = this.entries.flatMap((x) => { const f = this.floorOf(x); return f?.building === building ? [f.level] : []; });
    const level = way === 'above' ? Math.max(...levels) + 1 : Math.min(...levels) - 1;
    putFloor(e.doc!, { building, level, ...(level > 0 && { open: true as const }) });
    this.entries.splice(this.entries.indexOf(open) + 1, 0, e);
    this.settle();
  }

  /** The parts of a step with their histories, the open map's last. */
  private inOrder({ parts }: SharedStep): { id: string; command: Command; history: History }[] {
    return [...parts].map(([id, command]) => ({ id, command, history: this.historyOf(id)! })).sort((a, b) => Number(a.id === this.active) - Number(b.id === this.active));
  }

  /** A map's history, also of a floor that Undo took away; null when it is deleted or can't be read. */
  private historyOf(id: string): History | null {
    return id === this.active ? this.host.history : ((this.entries.find((e) => e.id === id) ?? this.away.get(id))?.history ?? null);
  }

  /** Steps that one map's history let go of go on all their other maps too, and with them what those let go of. */
  private forgot = (steps: Command[], which: 'old' | 'undone'): void => {
    const gone = this.shared.drop(steps);
    if (!gone.length) return;
    History.together(this.histories(), () => {
      for (const { parts, added } of gone) {
        for (const [id, c] of parts) this.historyOf(id)?.forget(c, which);
        // Nothing can bring these back any more.
        if (which === 'undone') for (const id of added) if (this.away.delete(id)) this.recency = this.recency.filter((x) => x !== id);
      }
    });
  };

  /** Undo or Redo on the open map. A shared step is done on all its floors; `first` names one where something else comes before it. */
  step(way: 'undo' | 'redo'): StepDone {
    const { history } = this.host, nextOf = (h: History) => (way === 'undo' ? h.top : h.next);
    history.settle();
    const c = nextOf(history);
    if (!c) return null;
    const step = this.shared.of(c);
    if (!step) {
      history[way]();
      return { did: c };
    }
    const other = this.inOrder(step).find((p) => nextOf(p.history) !== p.command);
    if (other) {
      const { id, name } = this.maps.find((m) => m.id === this.reachable(other.id))!;
      return { first: { id, name } };
    }
    if (way === 'undo' && step.added.has(this.active)) {
      this.host.finishPending();
      // What was half drawn is a step now, and the one to undo.
      if (history.top !== c) return this.step(way);
      // First, while all is as it was: if that floor can't be shown, nothing is changed.
      this.switchTo(this.nearest(step), 'same place');
    }
    History.together(this.histories(), () => {
      if (way === 'redo') this.bringBack(step);
      for (const p of this.inOrder(step)) p.history[way]();
      if (way === 'undo') this.takeAway(step);
    });
    this.touch();
    return { did: step.parts.get(this.active) ?? c, shared: true };
  }

  /** The map itself; of a floor that isn't there now, a map whose Redo leads to bringing it back. */
  private reachable(id: string): string {
    while (this.away.has(id)) {
      // The first step of such a floor is the one that adds it.
      const { parts, added } = this.shared.of(this.historyOf(id)!.next!)!;
      id = [...parts.keys()].find((x) => !added.has(x))!;
    }
    return id;
  }

  /** What to show when a step takes the open floor away: the floor it was made from, else the nearest one of the building, else the nearest map. */
  private nearest({ from, added }: SharedStep): string {
    const at = this.entries.findIndex((e) => e.id === this.active), building = this.floorOf(this.entries[at])?.building;
    const near = this.entries.map((e, i) => ({ e, far: Math.abs(i - at) })).filter(({ e }) => e.doc && !added.has(e.id)).sort((a, b) => a.far - b.far).map(({ e }) => e);
    return (near.find((e) => e.id === from) ?? near.find((e) => building !== undefined && this.floorOf(e)?.building === building) ?? near[0]).id;
  }

  /** Takes a step's added floors out of the list; none of them is open. */
  private takeAway(step: SharedStep): void {
    const at = this.entries.findIndex((e) => step.added.has(e.id));
    if (at < 0) return;
    const { id } = this.entries[at], building = this.building(id), floors: Pick<SessionMap, 'id' | 'floor'>[] = building.length ? building.map((m) => ({ id: m.id, floor: m.floor })) : [{ id }];
    step.away = { was: this.shared.withAway(floors), ground: floors.find((m) => m.floor?.level === 0)?.id, at };
    for (const e of this.entries) if (step.added.has(e.id)) this.away.set(e.id, e);
    for (const e of this.entries) if (this.floorOf(e)) e.wasOpen = this.isOpen(e);
    this.entries = this.entries.filter((e) => !step.added.has(e.id));
    this.settle();
  }

  private isOpen(e: Entry): boolean {
    const floor = this.floorOf(e);
    return floor ? !!floor.open : !!e.wasOpen;
  }

  /** Puts a step's added floors back where they were, beside the same floors. */
  private bringBack(step: SharedStep): void {
    const { away } = step;
    if (!away) return;
    const beside = this.entries.find((e) => away.was.some((m) => m.id === e.id)), building = beside ? this.building(beside.id) : [];
    const floors = floorsBack(building.length || !beside ? building : [{ id: beside.id }], step, away, (id) => this.isOpen(this.away.get(id) ?? this.find(id)));
    const back = floors.flatMap((m) => (step.added.has(m.id) ? [this.away.get(m.id)!] : []));
    this.entries.splice(beside ? this.entries.indexOf(beside) + 1 : away.at, 0, ...back);
    for (const e of back) this.away.delete(e.id);
    for (const m of floors) this.setFloor(this.find(m.id), m.floor);
    this.settle();
    step.away = null;
  }

  /** After a map is deleted: what could be redone together with it can't be any more, and what is done stays, without it. */
  private leaveShared(id: string, history: History | null): void {
    History.together(this.histories(), () => {
      if (history?.next) history.forget(history.next, 'undone');
      const { onlyAdded, idle } = this.shared.leave(id);
      // Floors whose step has nothing left but them are maps like any other now: Undo doesn't take the last of a house away.
      for (const { parts } of onlyAdded) for (const [other, c] of parts) this.historyOf(other)?.forget(c, 'old');
      for (const { parts } of idle) for (const [other, c] of parts) this.historyOf(other)?.leaveOut(c);
    });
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
    const index = this.entries.indexOf(e), history = this.historyOf(id);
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
    this.leaveShared(id, history);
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
    return { project: this.projectEdits, list: this.listNow(), maps };
  }

  /** Marks the project as saved at `at` (default: now); changes made since stay unsaved. */
  markSaved(path: string | null, at: ProjectSavePoint = this.savePoint()): void {
    this.path = path;
    this.changed = this.projectEdits !== at.project;
    this.savedList = at.list;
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

  /** All there are, also those of floors that Redo can bring back. */
  private histories(): History[] {
    return [this.host.history, ...[...this.entries, ...this.away.values()].flatMap((e) => (e.history ? [e.history] : []))];
  }

  /** The step that was done, or redone, last on any of these, with its parts on other maps. It is on top of all of them. */
  private newest(histories: History[]): ReadonlySet<Command> {
    const { top } = histories.reduce((a, b) => (b.topDoneAt > a.topDoneAt ? b : a));
    return new Set(top ? this.shared.of(top)?.parts.values() ?? [top] : []);
  }

  /** Whether a history's oldest step can go without taking newer ones along: it is the oldest on all its maps. */
  private canDrop({ oldest }: History): boolean {
    const step = oldest && this.shared.of(oldest);
    return !!oldest && (!step || [...step.parts].every(([id, c]) => this.historyOf(id)?.oldest === c));
  }

  /**
   * Keeps total undo memory within `maxBytes`: least recently used other maps first, the open map last. A step shared with
   * a map where older ones are kept waits until those are gone, or it would take them along. The newest step stays, however
   * large it is, as in `History.record`.
   */
  enforceUndoBudget(maxBytes = HISTORY_MAX_BYTES): void {
    const stored = new Map(this.entries.filter((e) => e.history).map((e) => [e.id, e.history!]));
    const order = this.recency.filter((id) => stored.has(id)).map((id) => stored.get(id)!);
    for (const e of this.entries) if (e.history && !order.includes(e.history)) order.unshift(e.history);
    order.push(this.host.history);
    const held = () => order.reduce((n, h) => n + h.bytes, 0), newest = this.newest(order);
    let dropped = false;
    History.together(order, () => {
      while (held() > maxBytes) {
        // There is one as long as there are older steps: of those that are kept, the one that was made first.
        const next = order.find((h) => this.canDrop(h) && !newest.has(h.oldest!));
        if (!next?.dropOldest()) break;
        dropped = true;
      }
    });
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
