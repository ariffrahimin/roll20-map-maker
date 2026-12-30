import { describe, expect, test } from 'vitest';
import { addObject } from '../../../src/model/commands';
import { History, type Command } from '../../../src/model/history';
import { addTexts, deleteTexts } from '../../../src/model/textCommands';
import { name, note } from '../model/items';
import { createMap, getWeight, setWeights } from '../../../src/model/mapDoc';
import type { MapDoc, PlacedObject } from '../../../src/model/types';
import type { MapView } from '../../../src/render/viewport';
import { ProjectFormatError, readMapEntries } from '../../../src/project/projectFile';
import type { LoadedArchive } from '../../../src/project/projectArchive';
import type { App } from '../../../src/app';
import { ProjectSession, type EditorHost } from '../../../src/project/session';

const obj = (id: string): PlacedObject => ({ id, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
const named = (name: string): MapDoc => {
  const d = createMap({});
  d.name = name;
  return d;
};
const sized = (bytes: number): Command => ({ label: 'x', do() {}, undo() {}, bytes });

class FakeHost implements EditorHost {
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

function project(...names: string[]) {
  const host = new FakeHost();
  const s = ProjectSession.blank(host, 'P', named(names[0]));
  const ids = [s.activeId];
  for (const n of names.slice(1)) ids.push(s.addMap(named(n)));
  return { host, s, ids };
}

test('a blank project has one open map and is unsaved until saved', () => {
  const host = new FakeHost();
  const first = named('One');
  const s = ProjectSession.blank(host, 'P', first);
  expect(host.doc).toBe(first);
  expect(s.maps).toHaveLength(1);
  expect(s.maps[0]).toMatchObject({ name: 'One', openable: true });
  expect(s.activeId).toBe(s.maps[0].id);
  expect(s.dirty).toBe(true);
  s.markSaved('/a.mapproject');
  expect(s.dirty).toBe(false);
  expect(s.path).toBe('/a.mapproject');
});

test('switching keeps each map doc, undo history and view', () => {
  const { host, s, ids } = project('A', 'B');
  const [a, b] = ids;
  const docB = host.doc;
  host.history.apply(addObject(obj('b1')));
  host.view = { zoom: 3, offset: { x: 5, y: 6 } };
  const histB = host.history;
  s.switchTo(a);
  expect(host.doc.name).toBe('A');
  expect(host.calls.at(-1)!.view).toEqual({ zoom: 1, offset: { x: 0, y: 0 } });
  s.switchTo(b);
  expect(host.doc).toBe(docB);
  expect(host.history).toBe(histB);
  expect(host.calls.at(-1)!.view).toEqual({ zoom: 3, offset: { x: 5, y: 6 } });
  expect(s.activeId).toBe(b);
});

test('switching finishes pending work into the map it belongs to', () => {
  const { host, s, ids } = project('A', 'B');
  const [a, b] = ids;
  s.switchTo(a);
  host.pending = () => host.history.apply(addObject(obj('half')));
  s.switchTo(b);
  expect(host.history.canUndo()).toBe(false);
  s.switchTo(a);
  expect(host.history.canUndo()).toBe(true);
  expect(host.doc.objects).toHaveLength(1);
});

test('addMap and duplicateMap append and switch; duplicate is a separate copy placed after the original', () => {
  const { host, s, ids } = project('A', 'B');
  const [a] = ids;
  expect(s.activeId).toBe(ids[1]);
  s.switchTo(a);
  host.history.apply(addObject(obj('x')));
  const copy = s.duplicateMap(a);
  expect(s.maps.map((m) => m.name)).toEqual(['A', 'Copy of A', 'B']);
  expect(s.activeId).toBe(copy);
  expect(host.doc.name).toBe('Copy of A');
  expect(host.doc.objects).toEqual([obj('x')]);
  s.switchTo(a);
  expect(host.doc.objects).toEqual([obj('x')]);
  s.switchTo(copy);
  expect(host.history.canUndo()).toBe(false);
  const m = s.addMap(named('Imported'));
  expect(s.maps.at(-1)!.id).toBe(m);
  expect(s.activeId).toBe(m);
});

test('a copied map has the same names and the same numbers', () => {
  const { host, s, ids } = project('A');
  host.history.apply(addTexts([name('inn', 2, 2)], [note('n4', 1, 1, { number: 4, title: 'Hall' })]));
  s.duplicateMap(ids[0]);
  expect([host.doc.names!.items[0].text, host.doc.notes!.items[0]]).toEqual(['Inn', note('n4', 1, 1, { number: 4, title: 'Hall' })]);
  host.history.apply(deleteTexts(['n4']));
  s.switchTo(ids[0]);
  expect(host.doc.notes!.items).toHaveLength(1);
});

test('painting a duplicated map leaves the original’s ground unchanged', () => {
  const { host, s, ids } = project('A');
  const [a] = ids;
  setWeights(host.doc, 0, 0, [9, 9, 9, 9, 9, 9, 9, 9]);
  const copy = s.duplicateMap(a);
  setWeights(host.doc, 0, 0, [200, 0, 0, 0, 0, 0, 0, 0]);
  setWeights(host.doc, 1, 1, [0, 0, 0, 0, 0, 0, 0, 77]);
  s.switchTo(a);
  expect(getWeight(host.doc, 0, 0, 0)).toBe(9);
  expect(getWeight(host.doc, 7, 1, 1)).not.toBe(77);
  s.switchTo(copy);
  expect(getWeight(host.doc, 0, 0, 0)).toBe(200);
});

test('project changes mark unsaved; undo to the saved state is clean again', () => {
  const { host, s, ids } = project('A', 'B');
  s.markSaved('/p');
  expect(s.dirty).toBe(false);
  s.renameMap(ids[0], 'A2');
  expect(s.maps[0].name).toBe('A2');
  expect(s.dirty).toBe(true);
  s.markSaved('/p');
  s.renameMap(ids[1], 'B2');
  expect(host.doc.name).toBe('B2');
  s.markSaved('/p');
  s.moveMap(ids[1], -1);
  expect(s.maps.map((m) => m.id)).toEqual([ids[1], ids[0]]);
  expect(s.dirty).toBe(true);
  s.markSaved('/p');
  s.renameProject('Q');
  expect(s.dirty).toBe(true);
  s.markSaved('/p');
  s.deleteMap(ids[0]);
  expect(s.dirty).toBe(true);
  s.markSaved('/p');
  host.history.apply(addObject(obj('a')));
  expect(s.dirty).toBe(true);
  host.history.undo();
  expect(s.dirty).toBe(false);
});

test('a change in a stored map history counts, and markSaved clears it', () => {
  const { host, s, ids } = project('A', 'B');
  s.switchTo(ids[0]);
  host.history.apply(addObject(obj('a')));
  s.switchTo(ids[1]);
  s.markSaved('/p');
  expect(s.dirty).toBe(false);
  s.switchTo(ids[0]);
  expect(host.history.dirty).toBe(false);
});

test('deleting the open map shows its next openable neighbour, else the previous', () => {
  const { host, s, ids } = project('A', 'B', 'C');
  s.switchTo(ids[1]);
  s.deleteMap(ids[1]);
  expect(host.doc.name).toBe('C');
  expect(s.activeId).toBe(ids[2]);
  s.deleteMap(ids[2]);
  expect(host.doc.name).toBe('A');
  expect(() => s.deleteMap(ids[0])).toThrow();
  expect(s.maps).toHaveLength(1);
});

function archiveWithBroken(): LoadedArchive {
  return {
    name: 'P',
    maps: [
      { id: 'aaaaaaaa', name: 'Broken', doc: null, raw: { 'map.json': new Uint8Array([1]) }, problem: 'bad' },
      { id: 'bbbbbbbb', name: 'Good', doc: named('Good') },
    ],
    userAssets: new Map(),
    missing: [],
    names: new Map(),
    fileAssets: new Set(['img1']),
  };
}

test('an unreadable map is not openable, is kept raw, and keepAssets holds file images until it is deleted', () => {
  const host = new FakeHost();
  const s = ProjectSession.fromArchive(host, archiveWithBroken(), '/p');
  expect(s.dirty).toBe(false);
  expect(host.doc.name).toBe('Good');
  expect(s.maps[0]).toMatchObject({ openable: false, problem: 'bad' });
  expect(() => s.switchTo('aaaaaaaa')).toThrow();
  const out = s.toArchive();
  expect(out.maps[0]).toMatchObject({ id: 'aaaaaaaa', doc: null, name: 'Broken' });
  expect(out.maps[0].raw!['map.json']).toEqual(new Uint8Array([1]));
  expect(out.maps[1].doc).toBe(host.doc);
  expect([...s.keepAssets]).toEqual(['img1']);
  s.deleteMap('aaaaaaaa');
  expect(s.keepAssets.size).toBe(0);
});

test('fromArchive throws when no map can be opened', () => {
  const a = archiveWithBroken();
  a.maps.pop();
  expect(() => ProjectSession.fromArchive(new FakeHost(), a, null)).toThrow(ProjectFormatError);
});

test('markUnsaved keeps the project unsaved even after undoing everything', () => {
  const { host, s } = project('A');
  s.markSaved('/p');
  host.history.apply(addObject(obj('a')));
  s.markUnsaved();
  host.history.undo();
  expect(s.dirty).toBe(true);
});

test('enforceUndoBudget drops the least recently used other map first, the open map last', () => {
  const { host, s, ids } = project('A', 'B', 'C');
  const hs: Record<string, History> = {};
  for (const id of [ids[0], ids[1], ids[2]]) {
    s.switchTo(id);
    host.history.apply(sized(100));
    host.history.apply(sized(100));
    hs[id] = host.history;
  }
  // recency (oldest first): A, B, C(open)
  s.enforceUndoBudget(500);
  expect(hs[ids[0]].bytes).toBe(100);
  expect(hs[ids[1]].bytes).toBe(200);
  expect(hs[ids[2]].bytes).toBe(200);
  s.enforceUndoBudget(250);
  expect(hs[ids[0]].bytes).toBe(0);
  expect(hs[ids[1]].bytes).toBe(0);
  expect(hs[ids[2]].bytes).toBe(200);
  s.enforceUndoBudget(0);
  expect(hs[ids[2]].bytes).toBe(0);
});

test('the session follows host.setDoc from outside', () => {
  const { host, s } = project('A');
  const nd = named('New');
  host.setDoc(nd);
  const out = s.toArchive();
  expect(out.maps[0].doc).toBe(nd);
  expect(out.maps[0].name).toBe('New');
  expect(s.maps[0].name).toBe('New');
});

test('onChange fires on list changes and on the open history, with no leak after unsubscribe', () => {
  const { host, s, ids } = project('A', 'B');
  let n = 0;
  const off = s.onChange(() => n++);
  host.history.apply(addObject(obj('a')));
  expect(n).toBe(1);
  s.switchTo(ids[0]);
  const after = n;
  expect(after).toBeGreaterThan(1);
  host.history.apply(addObject(obj('b')));
  expect(n).toBe(after + 1);
  off();
  host.history.apply(addObject(obj('c')));
  s.renameProject('Z');
  expect(n).toBe(after + 1);
});

test('a map opened for the first time gets a null view', () => {
  const { host, s } = project('A');
  s.addMap(named('B'));
  expect(host.calls.at(-1)!.view).toBeNull();
});

test('onChange follows the history of a doc swapped in from outside', () => {
  const { host, s } = project('A');
  let n = 0;
  s.onChange(() => n++);
  host.setDoc(named('New'));
  const base = n;
  host.history.apply(addObject(obj('a')));
  expect(n).toBe(base + 1);
});

test('no duplicate firings after several switches, and enforceUndoBudget notifies', () => {
  const { host, s, ids } = project('A', 'B');
  let n = 0;
  s.onChange(() => n++);
  for (let i = 0; i < 4; i++) s.switchTo(ids[i % 2]);
  n = 0;
  host.history.apply(sized(100));
  expect(n).toBe(1);
  s.enforceUndoBudget(0);
  expect(n).toBeGreaterThanOrEqual(2);
});

test('the App satisfies EditorHost', () => {
  const check = (a: App): EditorHost => a;
  expect(check).toBeTypeOf('function');
});

test('revision moves on every map and project change, and not on switching', () => {
  const { host, s, ids } = project('A', 'B');
  const seen = new Set<number>([s.revision]);
  const moved = () => {
    expect(seen.has(s.revision)).toBe(false);
    seen.add(s.revision);
  };
  host.history.apply(addObject(obj('b')));
  moved();
  host.history.undo();
  moved();
  host.history.redo();
  moved();
  let r = s.revision;
  s.switchTo(ids[0]);
  expect(s.revision).toBe(r);
  s.markSaved('/p');
  expect(s.revision).toBe(r);
  host.history.apply(addObject(obj('a')));
  moved();
  s.renameMap(ids[1], 'B2');
  moved();
  s.moveMap(ids[1], -1);
  moved();
  s.renameProject('Q');
  moved();
  s.duplicateMap(ids[0]);
  moved();
  r = s.revision;
  s.deleteMap(ids[1]);
  moved();
  host.setDoc(named('From outside'));
  moved();
  s.markUnsaved();
  moved();
  expect(s.revision).toBeGreaterThan(r);
});

describe('a map the editor can not show changes nothing', () => {
  const archive = (docs: MapDoc[]): LoadedArchive => ({ name: 'Other', maps: docs.map((doc, i) => ({ id: `bbbbbbb${i}`, name: doc.name, doc })), userAssets: new Map(), missing: [], names: new Map(), fileAssets: new Set() });
  /** A host whose next setDoc fails: at once, with the map taken in, or after putting its own back as the App does. */
  const failing = (host: FakeHost, at: 'start' | 'end' | 'put back') => {
    const real = host.setDoc.bind(host), { doc, history, view } = host;
    host.setDoc = (...a) => {
      host.setDoc = real;
      if (at !== 'start') real(a[0], a[1], { zoom: 9, offset: { x: 9, y: 9 } });
      if (at === 'put back') real(doc, history, view);
      throw new Error('cannot be drawn');
    };
  };
  const view: MapView = { zoom: 2, offset: { x: 5, y: 6 } };

  test.each(['start', 'end', 'put back'] as const)('opening a project, failing: %s', (at) => {
    const { host, s } = project('A', 'B');
    host.history.apply(addObject(obj('o')));
    host.view = view;
    const { doc, history } = host, maps = s.maps;
    failing(host, at);
    expect(() => ProjectSession.fromArchive(host, archive([named('X')]), '/x')).toThrow('cannot be drawn');
    expect(host.doc).toBe(doc);
    expect(host.history).toBe(history);
    expect(host.view).toEqual(view);
    expect(s.maps).toEqual(maps);
    host.history.undo();
    expect(host.doc.objects).toHaveLength(0);
  });

  /** A host that can't show maps of these names. */
  const refusing = (host: FakeHost, ...names: string[]) => {
    const real = host.setDoc.bind(host);
    host.setDoc = (...a) => {
      real(...a);
      if (names.includes(a[0].name)) throw new Error(`${a[0].name} cannot be drawn`);
    };
  };

  test('a project whose first maps can not be shown opens on the next one, and keeps them as unreadable', () => {
    const { host } = project('A'), a = archive([named('X'), named('Y'), named('Z')]), [x] = a.maps.map((m) => m.doc!);
    x.objects.push(obj('kept'));
    a.fileAssets.add('img1');
    refusing(host, 'X', 'Y');
    const s = ProjectSession.fromArchive(host, a, '/x');
    expect(host.doc.name).toBe('Z');
    expect(s.maps.map((m) => [m.name, m.openable, m.problem])).toEqual([['X', false, 'This map can’t be shown.'], ['Y', false, 'This map can’t be shown.'], ['Z', true, undefined]]);
    expect(s.dirty).toBe(false);
    expect([...s.keepAssets]).toEqual(['img1']);
    // Who opened the file reads there which maps to name.
    expect(a.maps.map((m) => !!m.doc)).toEqual([false, false, true]);
    // A save writes them again, whole.
    expect(readMapEntries(s.toArchive().maps[0].raw!)).toEqual(x);
  });

  test('when no map can be shown, the first one says why and the open one stays', () => {
    const { host } = project('A'), { doc, history } = host;
    refusing(host, 'X', 'Y');
    expect(() => ProjectSession.fromArchive(host, archive([named('X'), named('Y')]), '/x')).toThrow('X cannot be drawn');
    expect(host.doc).toBe(doc);
    expect(host.history).toBe(history);
  });

  test('when the old map can not be put back either, the error is still about the new one', () => {
    const { host, s } = project('A');
    refusing(host, 'A', 'X');
    expect(() => s.addMap(named('X'))).toThrow('X cannot be drawn');
    expect(s.maps.map((m) => m.name)).toEqual(['A']);
  });

  test.each(['start', 'end', 'put back'] as const)('adding, duplicating, switching to and deleting a map, failing: %s', (at) => {
    const { host, s, ids } = project('A', 'B', 'C');
    s.markSaved('/p');
    host.history.apply(addObject(obj('o')));
    host.view = view;
    const { doc, history } = host, maps = s.maps, { revision } = s;
    let seen = maps;
    s.onChange(() => { seen = s.maps; });
    const steps: [string, () => void][] = [
      ['add', () => s.addMap(named('X'))], ['duplicate', () => s.duplicateMap(ids[0])], ['switch', () => s.switchTo(ids[0])], ['delete', () => s.deleteMap(ids[2])],
    ];
    for (const [what, step] of steps) {
      failing(host, at);
      expect(step, what).toThrow('cannot be drawn');
      expect(host.doc, what).toBe(doc);
      expect(host.history, what).toBe(history);
      expect(host.view, what).toEqual(view);
      expect(s.maps, what).toEqual(maps);
      expect(seen, what).toEqual(maps);
      expect(s.activeId, what).toBe(ids[2]);
      expect(s.revision, what).toBe(revision);
    }
    // All goes on as before: the maps left alone still open, and come back with their undo steps.
    s.switchTo(ids[0]);
    expect(host.doc.name).toBe('A');
    s.switchTo(ids[2]);
    expect(host.doc).toBe(doc);
    host.history.undo();
    expect(s.dirty).toBe(false);
  });
});

test('adding, duplicating and deleting finish what is half drawn on the map it belongs to', () => {
  const { host, s, ids } = project('A');
  const draw = (id: string) => (host.pending = () => host.history.apply(addObject(obj(id))));
  const on = () => host.doc.objects.map((o) => o.id);
  draw('one');
  s.addMap(named('B'));
  expect(on()).toEqual([]);
  s.switchTo(ids[0]);
  expect(on()).toEqual(['one']);
  draw('two');
  const copy = s.duplicateMap(ids[0]);
  expect(on()).toEqual(['one', 'two']);
  draw('three');
  s.deleteMap(copy);
  expect(host.pending).toBeNull();
  s.switchTo(ids[0]);
  expect(on()).toEqual(['one', 'two']);
});
