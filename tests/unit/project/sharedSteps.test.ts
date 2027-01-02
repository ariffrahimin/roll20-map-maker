import { describe, expect, test } from 'vitest';
import { addObject } from '../../../src/model/commands';
import { tidyFloors, setOpenFloor, type FloorWay } from '../../../src/model/floors';
import type { Command, FloorStep, History, NewFloor } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { resizeMap } from '../../../src/model/mapSize';
import type { MapDoc } from '../../../src/model/types';
import { ProjectSession, type StepDone } from '../../../src/project/session';
import { FakeHost, named, obj } from './fakeHost';

const put = (id: string): Command => addObject(obj(id));
const sized = (id: string, bytes: number): Command => ({ ...put(id), bytes });
const floor = (name: string, way: FloorWay, id: string): NewFloor => ({ doc: named(name), way, command: put(id) });

/** What the list shows, each map with its level and what stands on it. */
const state = (s: ProjectSession) => s.maps.map((m) => `${m.name}${m.floor ? ` ${m.floor.level}` : ''}: ${s.mapDoc(m.id)?.objects.map((o) => o.id).join(' ') ?? '?'}`.trim());
const saved = (s: ProjectSession) => s.markSaved('/p');
const idOf = (s: ProjectSession, name: string) => s.maps.find((m) => m.name === name)!.id;

/** A building of three floors, open at B, its ground floor; saved. */
function tower() {
  const host = new FakeHost(), s = ProjectSession.blank(host, 'P', [named('A'), named('B'), named('C')], 1), [a, b, c] = s.maps.map((m) => m.id);
  saved(s);
  return { host, s, a, b, c };
}
/** An ordinary map between two others. */
function village() {
  const host = new FakeHost(), s = ProjectSession.blank(host, 'P', named('Before'));
  const v = s.addMap(named('Village'));
  s.addMap(named('After'));
  s.switchTo(v);
  saved(s);
  return { host, s, v };
}
const blockedBy = (s: ProjectSession, id: string): StepDone => ({ first: { id, name: s.maps.find((m) => m.id === id)!.name } });

describe('a step on several floors', () => {
  test('is undone and redone on all of them, from any of them', () => {
    const { host, s, a, b, c } = tower(), onB = put('b1');
    s.applyShared([{ id: a, command: put('a1') }, { id: b, command: onB }]);
    expect(state(s)).toEqual(['A 1: a1', 'B 0: b1', 'C -1:']);
    expect(s.step('undo')).toEqual({ did: onB, shared: true });
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
    expect(host.history.canRedo()).toBe(true);
    s.switchTo(a);
    expect(host.history.canRedo()).toBe(true);
    s.step('redo');
    expect(state(s)).toEqual(['A 1: a1', 'B 0: b1', 'C -1:']);
    s.step('undo');
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
    s.switchTo(c);
    expect([s.step('undo'), s.step('redo')]).toEqual([null, null]);
  });

  test('who listens sees it only once it is whole', () => {
    const { host, s, a, b, c } = tower(), seen: string[] = [];
    host.on('history', () => seen.push(state(s).join()));
    s.onChange(() => seen.push(state(s).join()));
    s.applyShared([{ id: b, command: put('b1') }, { id: a, command: put('a1') }, { id: c, command: put('c1') }]);
    s.step('undo');
    expect(new Set(seen)).toEqual(new Set(['A 1: a1,B 0: b1,C -1: c1', 'A 1:,B 0:,C -1:']));
  });

  test('what was done since on another floor has to be undone first', () => {
    const { s, a, b } = tower();
    s.applyShared([{ id: a, command: put('a1') }, { id: b, command: put('b1') }]);
    s.applyTo(b, put('b2'));
    s.switchTo(a);
    const before = state(s);
    expect(s.step('undo')).toEqual(blockedBy(s, b));
    expect(state(s)).toEqual(before);
    s.switchTo(b);
    s.step('undo');
    s.switchTo(a);
    expect(s.step('undo')).toHaveProperty('did');
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
  });

  test('what was undone before it on another floor has to be redone first', () => {
    const { s, a, b } = tower();
    s.applyTo(b, put('b0'));
    s.applyShared([{ id: a, command: put('a1') }, { id: b, command: put('b1') }]);
    s.step('undo');
    s.step('undo');
    s.switchTo(a);
    expect(s.step('redo')).toEqual(blockedBy(s, b));
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
    s.switchTo(b);
    s.step('redo');
    s.switchTo(a);
    s.step('redo');
    expect(state(s)).toEqual(['A 1: a1', 'B 0: b0 b1', 'C -1:']);
  });

  test('a new step on one floor takes the shared Redo from the others, and what comes after it', () => {
    const { host, s, a, b } = tower();
    s.applyTo(a, put('a0'));
    s.applyShared([{ id: a, command: put('a1') }, { id: b, command: put('b1') }]);
    s.applyTo(a, put('a2'));
    s.switchTo(a);
    for (let i = 0; i < 3; i++) s.step('undo');
    s.applyTo(b, put('new'));
    expect(s.step('redo')).toHaveProperty('did');
    expect(state(s)).toEqual(['A 1: a0', 'B 0: new', 'C -1:']);
    expect(host.history.canRedo()).toBe(false);
  });

  test('pushed out on one floor it goes on the others, with all older ones, and so on', () => {
    const { host, s, a, b, c } = tower();
    s.applyTo(c, put('c0'));
    s.applyShared([{ id: a, command: put('a0') }, { id: c, command: put('c1') }]);
    s.applyTo(a, put('a1'));
    s.applyShared([{ id: a, command: put('a2') }, { id: b, command: put('b1') }]);
    s.applyTo(a, put('a3'));
    s.applyTo(c, put('c2'));
    for (let i = 0; i < 200; i++) s.applyTo(b, put(`b${i + 2}`));
    s.switchTo(a);
    expect([s.step('undo'), s.step('undo')]).toEqual([expect.objectContaining({ did: expect.anything() }), null]);
    expect(host.doc.objects.map((o) => o.id)).toEqual(['a0', 'a1', 'a2']);
    // The step before it, shared by A and C, went with it.
    s.switchTo(c);
    expect([s.step('undo'), s.step('undo')]).toEqual([expect.objectContaining({ did: expect.anything() }), null]);
    expect(host.doc.objects.map((o) => o.id)).toEqual(['c0', 'c1']);
  });

  test('dropped to save memory it goes on every floor, and no more goes than has to', () => {
    const { host, s, a, b, c } = tower();
    for (const id of [a, c, b]) s.switchTo(id);
    s.applyTo(c, sized('c1', 50));
    s.applyShared([{ id: a, command: sized('a1', 100) }, { id: b, command: sized('b1', 100) }]);
    s.applyTo(a, sized('a2', 100));
    s.enforceUndoBudget(200);
    // A was open longest ago. With its oldest step goes the one on B, and that is enough: C keeps its own.
    expect([s.step('undo'), state(s)]).toEqual([null, ['A 1: a1 a2', 'B 0: b1', 'C -1: c1']]);
    s.switchTo(a);
    expect([!!s.step('undo'), s.step('undo')]).toEqual([true, null]);
    s.switchTo(c);
    expect(host.history.canUndo()).toBe(true);
  });

  test('the open floor near the limit keeps a small shared step, and loses no more than it has to', () => {
    const { host, s, a, b, c } = tower(), room = 256;
    for (const id of [a, c, b]) s.switchTo(id);
    s.applyTo(a, sized('a0', 1));
    for (let i = 0; i < 25; i++) s.applyTo(b, sized(`old${i}`, 10));
    s.applyShared([a, b, c].map((id) => ({ id, command: sized(`house${id}`, 0.5) })));
    for (let i = 0; i < 10; i++) {
      s.applyTo(b, sized(`new${i}`, 3));
      s.enforceUndoBudget(room);
    }
    // 250 + 1.5 + 30: three of the old ones are enough, once what was open longer ago is gone.
    let steps = 0;
    while (host.history.canUndo()) { expect(s.step('undo')).toHaveProperty('did'); steps++; }
    expect(steps).toBe(22 + 1 + 10);
    expect(state(s)).toEqual(['A 1: a0', 'B 0: old0 old1 old2', 'C -1:']);
  });

  test('the budget is kept also when every step is shared, the oldest going first', () => {
    const { host, s, a, b, c } = tower();
    for (let i = 0; i < 9; i++) s.applyShared([[a, b], [b, c], [c, a]][i % 3].map((id) => ({ id, command: sized(`s${i}`, 10) })));
    s.enforceUndoBudget(75);
    const held = [a, b, c].reduce((n, id) => { s.switchTo(id); return n + host.history.bytes; }, 0);
    expect(held).toBe(60);
    for (const id of [a, b, c]) { s.switchTo(id); while ('did' in (s.step('undo') ?? {})); }
    for (const id of [a, b, c]) { s.switchTo(id); while ('did' in (s.step('undo') ?? {})); }
    expect(state(s)).toEqual(['A 1: s0 s2 s3 s5', 'B 0: s0 s1 s3 s4', 'C -1: s1 s2 s4 s5']);
  });

  test('the last step is kept whole, however large it is', () => {
    const { host, s, a, b, c } = tower(), off = host.on('history', () => s.enforceUndoBudget(100));
    s.applyTo(b, sized('b0', 60));
    s.applyShared([a, b, c].map((id) => ({ id, command: sized(`house${id}`, 90) })), [floor('Top', 'above', 't')]);
    const done = state(s);
    // From any floor it is undone and redone on all of them; what came before it made room for it.
    for (const id of [a, b, c]) {
      s.switchTo(id);
      expect(s.step('undo')).toMatchObject({ shared: true });
      expect(state(s)).toEqual(['A 1:', 'B 0: b0', 'C -1:']);
      expect(s.step('undo')).toBeNull();
      expect(s.step('redo')).toMatchObject({ shared: true });
      expect(state(s)).toEqual(done);
    }
    // It goes once there is a newer one, on all floors.
    s.applyTo(c, sized('c1', 1));
    s.switchTo(c);
    expect([!!s.step('undo'), s.step('undo')]).toEqual([true, null]);
    for (const id of [a, b]) { s.switchTo(id); expect(s.step('undo')).toBeNull(); }
    off();
  });

  test('a large step that is redone is kept, and one that Undo came back to makes room for others', () => {
    const { host, s, a, b } = tower();
    s.applyTo(a, sized('a0', 200));
    s.switchTo(a);
    s.step('undo');
    s.applyTo(b, sized('b0', 1));
    s.step('redo');
    s.enforceUndoBudget(100);
    expect([host.history.canUndo(), s.step('undo')]).toEqual([true, expect.objectContaining({ did: expect.anything() })]);

    s.applyShared([{ id: a, command: sized('a1', 60) }, { id: b, command: sized('b1', 1) }]);
    s.applyTo(a, sized('a2', 1));
    s.applyTo(b, sized('b2', 60));
    s.step('undo');
    // The shared step is on top here now, but not the newest.
    s.enforceUndoBudget(100);
    expect(host.history.canUndo()).toBe(false);
    s.switchTo(b);
    expect([!!s.step('undo'), s.step('undo')]).toEqual([true, null]);
  });

  test('a large step on a floor that is not open is kept as well', () => {
    const { host, s, a, b } = tower();
    s.applyTo(b, sized('b0', 60));
    s.applyTo(a, sized('a0', 200));
    s.enforceUndoBudget(100);
    expect(host.history.canUndo()).toBe(false);
    s.switchTo(a);
    expect(s.step('undo')).toHaveProperty('did');
  });

  test('memory is counted once the step is whole, also when it pushes an old one out', () => {
    const { host, s, a, b, c } = tower();
    s.applyShared([{ id: a, command: put('a0') }, { id: b, command: put('b0') }]);
    for (let i = 1; i < 200; i++) s.applyTo(a, put(`a${i}`));
    // As the app does.
    const off = host.on('history', () => s.enforceUndoBudget(50));
    s.applyShared([a, b, c].map((id) => ({ id, command: sized(`new${id}`, id === a ? 100 : 10) })));
    const held = [a, b, c].map((id) => { s.switchTo(id); return host.history.bytes; });
    expect(held).toEqual([100, 10, 10]);
    expect(s.step('undo')).toMatchObject({ shared: true });
    for (const id of [a, b, c]) { s.switchTo(id); expect(host.history.canUndo()).toBe(false); }
    off();
  });

  test('what is still being typed ends first, as a step of its own', () => {
    const { host, s, a, b } = tower();
    const type = (id: string) => { const { history } = host; history.before = () => history.apply(put(id)); };
    type('note');
    s.applyShared([{ id: b, command: put('b1') }, { id: a, command: put('a1') }]);
    expect(state(s)[1]).toBe('B 0: note b1');
    type('more');
    s.step('undo');
    expect(state(s)).toEqual(['A 1: a1', 'B 0: note b1', 'C -1:']);
    s.step('undo');
    expect(state(s)).toEqual(['A 1:', 'B 0: note', 'C -1:']);
    // Before a Redo it is a new step, so there is nothing to redo any more, on any floor.
    type('last');
    expect(s.step('redo')).toBeNull();
    s.switchTo(a);
    expect(s.step('redo')).toBeNull();
    expect(state(s)).toEqual(['A 1:', 'B 0: note last', 'C -1:']);
  });

  test('one that fails on a floor leaves all as it was, and Undo and Redo too', () => {
    const { host, s, a, b, c } = tower(), bad: Command = { label: 'bad', do() { throw new Error('broken'); }, undo() {} };
    s.applyTo(a, put('a1'));
    s.applyTo(c, put('c1'));
    s.switchTo(a);
    s.step('undo');
    s.switchTo(b);
    s.applyShared([{ id: b, command: put('b1') }, { id: c, command: put('c2') }]);
    s.step('undo');
    const before = state(s), maps = s.maps;
    for (const at of [a, b, c]) {
      const steps = [a, b, c].map((id) => ({ id, command: id === at ? bad : put('x') }));
      expect(() => s.applyShared(steps, [floor('Top', 'above', 't')])).toThrow('broken');
      expect(() => s.applyShared(steps)).toThrow('broken');
    }
    expect(() => s.applyShared([{ id: b, command: put('x') }], [floor('Top', 'above', 't'), { ...floor('Low', 'below', 'l'), command: bad }])).toThrow('broken');
    expect([state(s), s.maps]).toEqual([before, maps]);
    expect(host.history.canUndo()).toBe(false);
    expect(s.step('redo')).toHaveProperty('did');
    s.switchTo(a);
    expect(s.step('redo')).toHaveProperty('did');
    expect(state(s)).toEqual(['A 1: a1', 'B 0: b1', 'C -1: c1 c2']);
  });

  test('one floor and nothing added is an ordinary step', () => {
    const { host, s, a, b } = tower(), onA = put('a1');
    s.applyShared([]);
    s.applyShared([{ id: a, command: onA }]);
    expect(host.history.canUndo()).toBe(false);
    s.applyTo(b, put('b1'));
    s.switchTo(a);
    expect(s.step('undo')).toEqual({ did: onA });
    expect(state(s)).toEqual(['A 1:', 'B 0: b1', 'C -1:']);
  });

  test('changes nothing when a floor can’t be opened, is not there or is named twice', () => {
    const { host, s, a, b } = tower(), archive = { ...s.toArchive(), userAssets: new Map(), missing: [], names: new Map(), fileAssets: new Set<string>(), fileMetas: new Map() };
    Object.assign(archive.maps[0], { doc: null, raw: { 'map.json': new Uint8Array([1]) }, problem: 'damaged' });
    const back = ProjectSession.fromArchive(host, archive, '/p'), before = state(back), steps = [{ id: b, command: put('b1') }];
    for (const id of [a, 'nowhere', b]) {
      expect(() => back.applyShared([...steps, { id, command: put('x') }], [floor('Top', 'above', 't')]), id).toThrow();
      expect([state(back), back.dirty]).toEqual([before, false]);
    }
  });
});

describe('a step that adds floors', () => {
  const added = ['Before:', 'Up 1: u1', 'Village 0: v1', 'Cellar -1: c1', 'After:'], plain = ['Before:', 'Village:', 'After:'];
  function pasted() {
    const p = village();
    p.s.applyShared([{ id: p.v, command: put('v1') }], [floor('Up', 'above', 'u1'), floor('Cellar', 'below', 'c1')]);
    return { ...p, up: idOf(p.s, 'Up'), cellar: idOf(p.s, 'Cellar') };
  }

  test('makes a building of an ordinary map; Undo ends it, Redo brings the same one back', () => {
    const { host, s, v } = pasted(), maps = s.maps;
    expect(state(s)).toEqual(added);
    expect(s.activeId).toBe(v);
    expect(s.maps.map((m) => !!m.floor?.open)).toEqual([false, true, false, false, false]);
    s.step('undo');
    expect(state(s)).toEqual(plain);
    expect('floor' in host.doc).toBe(false);
    expect(() => s.switchTo(maps[1].id)).toThrow();
    s.step('redo');
    expect(state(s)).toEqual(added);
    expect(s.maps).toEqual(maps);
  });

  test('who listens sees the floors come and go together with what is on them', () => {
    const { host, s } = village(), seen: string[][] = [];
    host.on('history', () => seen.push(state(s)));
    s.applyShared([{ id: s.activeId, command: put('v1') }], [floor('Up', 'above', 'u1'), floor('Cellar', 'below', 'c1')]);
    s.step('undo');
    s.step('redo');
    expect(seen).toEqual([added, plain, added]);
  });

  test('Undo on an added floor shows the floor it was made from, at the same place', () => {
    const { host, s, v, up } = pasted();
    host.doc.origin = { x: 2, y: 0 };
    s.switchTo(up, 'same place');
    host.view = { zoom: 2, offset: { x: 10, y: 20 } };
    const there = { ...host.view };
    s.switchTo(v, 'same place');
    const here = { ...host.view };
    s.switchTo(up, 'same place');
    expect(host.view).toEqual(there);
    s.step('undo');
    expect([s.activeId, state(s), host.view]).toEqual([v, plain, here]);
    s.step('redo');
    expect([s.activeId, state(s)]).toEqual([v, added]);
  });

  test('what was done on an added floor comes first, and what is typed or half drawn there stays there', () => {
    const { host, s, v, up } = pasted();
    s.applyTo(up, put('u2'));
    expect(s.step('undo')).toEqual(blockedBy(s, up));
    s.switchTo(up);
    s.step('undo');
    const { history } = host;
    history.before = () => history.apply(put('note'));
    s.step('undo');
    host.pending = () => history.apply(put('road'));
    s.step('undo');
    expect([s.activeId, state(s)]).toEqual([up, added]);
    s.step('undo');
    expect([s.activeId, state(s)]).toEqual([v, plain]);
  });

  test('a floor that can’t be shown leaves all as it was', () => {
    const { host, s, up } = pasted();
    s.switchTo(up);
    const show = host.setDoc.bind(host);
    host.setDoc = (doc, h, view) => { if (doc.name === 'Village') throw new Error('no'); show(doc, h, view); };
    expect(() => s.step('undo')).toThrow('no');
    expect([s.activeId, state(s), host.history.canUndo()]).toEqual([up, added, true]);
  });

  test('they go beyond the outermost ones, one after the other', () => {
    const { s, a } = tower();
    s.switchTo(a);
    s.applyShared([], [floor('D', 'above', 'd'), floor('E', 'above', 'e'), floor('K', 'below', 'k')]);
    expect(state(s)).toEqual(['E 3: e', 'D 2: d', 'A 1:', 'B 0:', 'C -1:', 'K -2: k']);
    // Also when nothing was done on the open map itself, Undo there takes them away.
    s.step('undo');
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
    s.step('redo');
    expect(state(s)).toEqual(['E 3: e', 'D 2: d', 'A 1:', 'B 0:', 'C -1:', 'K -2: k']);
  });

  test('Redo puts them beside the same floors when the building has changed meanwhile', () => {
    const { s, v } = pasted();
    s.step('undo');
    s.addFloor(v, 'above', named('Loft'));
    s.moveMap(idOf(s, 'Before'), 1);
    s.switchTo(v);
    s.step('redo');
    expect(state(s)).toEqual(['Loft 2:', 'Up 1: u1', 'Village 0: v1', 'Cellar -1: c1', 'Before:', 'After:']);
    s.step('undo');
    expect(state(s)).toEqual(['Loft 1:', 'Village 0:', 'Before:', 'After:']);
  });

  test('of two floors it was between, it goes to the one towards the floor it was made from', () => {
    const { s, v, up } = pasted();
    s.addFloor(up, 'above', named('Loft'));
    s.switchTo(v);
    s.step('undo');
    s.addFloor(v, 'above', named('Gallery'));
    s.switchTo(v);
    s.step('redo');
    expect(state(s)).toEqual(['Before:', 'Loft 3:', 'Gallery 2:', 'Up 1: u1', 'Village 0: v1', 'Cellar -1: c1', 'After:']);
  });

  test('floors that two steps added to one building come back in the same order, whichever is redone first', () => {
    const { s, a, b } = tower();
    s.applyShared([{ id: b, command: put('b1') }], [floor('One', 'above', 'o1')]);
    s.switchTo(a);
    s.applyShared([{ id: a, command: put('a1') }], [floor('Two', 'above', 't1')]);
    const both = state(s);
    expect(both.slice(0, 3)).toEqual(['Two 3: t1', 'One 2: o1', 'A 1: a1']);
    for (const undo of [[a, b], [b, a]]) {
      for (const redo of [[a, b], [b, a]]) {
        for (const [ids, way] of [[undo, 'undo'], [redo, 'redo']] as const) for (const id of ids) {
          s.switchTo(id);
          s.step(way);
        }
        expect(state(s)).toEqual(both);
      }
    }
  });

  test('a floor moved in the list comes back where it was moved to', () => {
    const { s, up } = pasted();
    s.moveMap(up, 1);
    const moved = ['Before:', 'Village 1: v1', 'Up 0: u1', 'Cellar -1: c1', 'After:'];
    expect(state(s)).toEqual(moved);
    saved(s);
    s.step('undo');
    expect(state(s)).toEqual(plain);
    s.step('redo');
    expect(state(s)).toEqual(moved);
    expect(s.dirty).toBe(false);
  });

  test('a map left alone by Undo is open around its house again after Redo', () => {
    const { s, a, b, c } = tower();
    s.switchTo(a);
    s.deleteMap(c);
    s.applyShared([{ id: a, command: put('a1') }], [floor('D', 'above', 'd')]);
    s.deleteMap(b);
    const maps = s.maps;
    expect(maps.map((m) => m.floor?.open)).toEqual([true, true]);
    s.step('undo');
    expect(s.maps.map((m) => m.floor)).toEqual([undefined]);
    s.step('redo');
    expect(s.maps).toEqual(maps);
  });

  test('two steps that added floors, undone and redone in turn', () => {
    const { s, up } = pasted(), one = state(s);
    s.switchTo(up);
    s.applyShared([{ id: up, command: put('u2') }], [floor('Tower', 'above', 't')]);
    const two = state(s);
    expect(two).toEqual(['Before:', 'Tower 2: t', 'Up 1: u1 u2', 'Village 0: v1', 'Cellar -1: c1', 'After:']);
    s.step('undo');
    expect(state(s)).toEqual(one);
    s.step('undo');
    expect(state(s)).toEqual(plain);
    s.step('redo');
    expect(s.step('redo')).toBeNull();
    s.switchTo(up);
    s.step('redo');
    expect(state(s)).toEqual(two);
  });

  test('what comes first on a floor that isn’t there is named where it can be redone', () => {
    const { s, v, up } = pasted(), before = idOf(s, 'Before');
    s.applyShared([{ id: before, command: put('b1') }, { id: up, command: put('u2') }]);
    s.step('undo');
    s.switchTo(before);
    s.step('undo');
    s.switchTo(v);
    s.step('undo');
    s.switchTo(before);
    expect(s.step('redo')).toEqual(blockedBy(s, v));
    s.switchTo(v);
    s.step('redo');
    s.switchTo(before);
    s.step('redo');
    expect(state(s)).toEqual(['Before: b1', 'Up 1: u1 u2', ...added.slice(2)]);
  });
});

describe('what happens to the floors between a shared step and its Undo', () => {
  function moved() {
    const p = tower(), { s, a, b, c } = p;
    s.applyShared([{ id: a, command: put('a1') }, { id: b, command: put('b1') }, { id: c, command: put('c1') }]);
    return p;
  }

  test('a floor deleted since stays away, the rest is undone and redone', () => {
    const { s, a } = moved();
    s.deleteMap(a);
    s.step('undo');
    expect(state(s)).toEqual(['B 0:', 'C -1:']);
    s.step('redo');
    expect(state(s)).toEqual(['B 0: b1', 'C -1: c1']);
  });

  test('a floor deleted while it is undone: nobody can redo it', () => {
    const { s, a, b, c } = moved();
    s.step('undo');
    s.deleteMap(a);
    for (const id of [b, c]) {
      s.switchTo(id);
      expect(s.step('redo')).toBeNull();
    }
    expect(state(s)).toEqual(['B 0:', 'C -1:']);
  });

  test('renamed and moved in the list: both work, and the name and place stay', () => {
    const { s, a } = moved();
    s.renameMap(a, 'Attic');
    s.moveMap(a, 1);
    s.step('undo');
    expect(state(s)).toEqual(['B 1:', 'Attic 0:', 'C -1:']);
    s.step('redo');
    expect(state(s)).toEqual(['B 1: b1', 'Attic 0: a1', 'C -1: c1']);
  });

  test('a new size of all floors has to be undone first', () => {
    const { s, a, b, c } = moved(), ids = [a, b, c], change = { width: 32, height: 22, keepX: 0, keepY: 0 } as const;
    for (const id of ids) s.applyTo(id, resizeMap(s.mapDoc(id)!, change, () => 'n')!);
    s.step('undo');
    expect(s.step('undo')).toEqual(blockedBy(s, a));
    for (const id of [a, c]) {
      s.switchTo(id);
      s.step('undo');
    }
    s.step('undo');
    expect(state(s)).toEqual(['A 1:', 'B 0:', 'C -1:']);
    expect(ids.map((id) => s.mapDoc(id)!.width)).toEqual([30, 30, 30]);
  });

  test('when the floor it was made from is deleted, the added ones are floors like any other', () => {
    const { host, s, v } = village();
    s.applyShared([{ id: v, command: put('v1') }], [floor('Up', 'above', 'u1'), floor('Cellar', 'below', 'c1')]);
    for (const name of ['Before', 'After', 'Village']) s.deleteMap(idOf(s, name));
    expect(state(s)).toEqual(['Up 0: u1', 'Cellar -1: c1']);
    // Or Undo would leave the project without a map.
    expect([s.step('undo'), host.history.canUndo()]).toEqual([null, false]);
    expect(state(s)).toEqual(['Up 0: u1', 'Cellar -1: c1']);
  });

  test('when all it added is deleted and nothing was done on the open map, the step is gone, and the others stay', () => {
    const { host, s, b } = tower();
    s.applyTo(b, put('b1'));
    s.applyShared([], [floor('Top', 'above', 't'), floor('Low', 'below', 'l')]);
    s.applyTo(b, put('b2'));
    s.deleteMap(idOf(s, 'Top'));
    saved(s);
    s.deleteMap(idOf(s, 'Low'));
    s.step('undo');
    expect(state(s)[1]).toBe('B 0: b1');
    s.step('undo');
    expect([state(s)[1], host.history.canUndo()]).toEqual(['B 0:', false]);
  });

  test('Undo on an added floor, the one it was made from gone: the nearest of the building opens', () => {
    const { s, a, b, c } = tower();
    s.applyShared([b, a, c].map((id, i) => ({ id, command: put(`x${i}`) })), [floor('Top', 'above', 't')]);
    s.switchTo(idOf(s, 'Top'));
    s.deleteMap(b);
    s.step('undo');
    expect([s.activeId, state(s)]).toEqual([a, ['A 0:', 'C -1:']]);
  });
});

describe('saving', () => {
  test('every changed floor is in the file, and unsaved until then', () => {
    const { s, a, b, c } = tower();
    s.applyShared([{ id: b, command: put('b1') }, { id: a, command: put('a1') }], [floor('Top', 'above', 't')]);
    expect(s.dirty).toBe(true);
    expect(s.toArchive().maps.map((m) => m.doc!.objects.map((o) => o.id))).toEqual([['t'], ['a1'], ['b1'], []]);
    saved(s);
    expect(s.dirty).toBe(false);
    for (const [way, dirty] of [['undo', true], ['redo', false], ['undo', true]] as const) {
      s.step(way);
      expect(s.dirty, way).toBe(dirty);
    }
    expect(s.toArchive().maps.map((m) => m.id)).toEqual([a, b, c]);
    // Saved without the floor, it is the state with it that is unsaved.
    saved(s);
    expect(s.dirty).toBe(false);
    s.step('redo');
    expect(s.dirty).toBe(true);
    s.step('undo');
    expect(s.dirty).toBe(false);
    // The one with it can't come back once something else is done.
    s.step('redo');
    saved(s);
    s.step('undo');
    s.applyTo(a, put('new'));
    expect(s.dirty).toBe(true);
    s.switchTo(a);
    s.step('undo');
    expect(s.dirty).toBe(true);
  });

  test('unsaved when another floor is the ground floor than in the file, though every step is done', () => {
    const { host, s, v } = village(), before = idOf(s, 'Before'), b = s.addFloor(v, 'below', named('B'));
    s.applyShared([{ id: b, command: put('b1') }], [floor('W', 'below', 'w1')]);
    s.switchTo(v);
    s.applyShared([{ id: v, command: put('v1') }, { id: before, command: put('p1') }], [floor('U', 'below', 'u1')]);
    s.deleteMap(v);
    for (const [name, times] of [['U', 2], ['W', 1]] as const) for (let i = 0; i < times; i++) s.moveMap(idOf(s, name), -1);
    saved(s);
    const file = state(s), go = (id: string, way: 'undo' | 'redo') => { s.switchTo(id); s.step(way); };
    expect(file).toEqual(['Before: p1', 'U 0: u1', 'W -1: w1', 'B -2: b1', 'After:']);
    go(before, 'undo');
    go(b, 'undo');
    go(before, 'redo');
    go(b, 'redo');
    // Either is right for a building that had neither of them.
    expect(state(s)).toEqual(['Before: p1', 'U 1: u1', 'W 0: w1', 'B -1: b1', 'After:']);
    expect([host.history.dirty, s.dirty]).toEqual([false, true]);
  });

  test('undone while the file is written, only what the file holds counts as saved', () => {
    const { s, b } = tower();
    s.applyShared([{ id: b, command: put('b1') }], [floor('Top', 'above', 't')]);
    const at = s.savePoint();
    s.step('undo');
    s.markSaved('/p', at);
    expect(s.dirty).toBe(true);
    s.step('redo');
    expect(s.dirty).toBe(false);
    s.step('undo');
    const without = s.savePoint();
    s.step('redo');
    s.markSaved('/p', without);
    expect(s.dirty).toBe(true);
    s.step('undo');
    expect(s.dirty).toBe(false);
  });

  test('the revision never goes back, also when a floor goes for good', () => {
    const { s, a, b } = tower(), seen = [s.revision];
    const moved = () => {
      expect(s.revision).toBeGreaterThan(seen.at(-1)!);
      seen.push(s.revision);
    };
    s.applyShared([{ id: b, command: put('b1') }], [floor('Top', 'above', 't')]);
    moved();
    s.applyTo(idOf(s, 'Top'), put('t2'));
    moved();
    s.switchTo(idOf(s, 'Top'));
    s.step('undo');
    moved();
    s.step('undo');
    moved();
    s.applyTo(b, put('b2'));
    moved();
    s.deleteMap(a);
    moved();
  });

  test('the pictures of a floor count while it is there', () => {
    const { s, b } = tower();
    const art: NewFloor = { doc: named('Top'), way: 'above', command: addObject({ ...obj('t'), asset: 'user:abc' }) };
    s.applyShared([{ id: b, command: put('b1') }], [art]);
    expect([...s.usedArt()]).toEqual(['user:abc']);
    s.step('undo');
    expect([...s.usedArt()]).toEqual([]);
    s.step('redo');
    expect([...s.usedArt()]).toEqual(['user:abc']);
  });
});

/** Looks into the histories, for the random test only. */
type Inside = { entries: { id: string; doc: MapDoc | null; history: History | null }[]; away: Map<string, { id: string; doc: MapDoc; history: History }>; recency: string[] };
type Stacks = { done: Command[]; undone: Command[]; limit: number };

describe('random steps on the floors of buildings', () => {
  const LIMIT = 8;
  /** The same from one seed. */
  const dice = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /** As `toEqual`, but quick: it is asked millions of times. */
  const same = (a: unknown, b: unknown, what: string) => {
    const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
    if (x !== y) throw new Error(`${what}: ${x}, not ${y}`);
  };

  /** What the histories should hold, kept without any of the session's bookkeeping: whatever isn't whole is cut until all is. */
  class Model {
    done = new Map<string, string[]>();
    undone = new Map<string, string[]>();
    shared: { on: Map<string, string>; added: Set<string> }[] = [];
    /** Steps that the session itself put on the open map of one that only added floors: they do nothing. */
    empty = new Set<string>();
    /** The steps in the order in which they were last done, each with the names of all its parts. */
    last: string[][] = [];

    apply(steps: Map<string, string>, added: string[] = []): void {
      this.last.push([...steps.values()]);
      if (steps.size > 1) this.shared.push({ on: new Map(steps), added: new Set(added) });
      for (const [id, x] of steps) {
        this.done.set(id, [...(this.done.get(id) ?? []), x].slice(-LIMIT));
        this.undone.set(id, []);
      }
      this.cut();
    }

    step(way: 'undo' | 'redo', id: string): void {
      const [from, to] = way === 'undo' ? [this.done, this.undone] : [this.undone, this.done], x = from.get(id)!.at(-1)!, all = this.shared.find((s) => s.on.get(id) === x)?.on ?? new Map([[id, x]]);
      if (way === 'redo') this.last.push([...all.values()]);
      for (const [on, y] of all) {
        same(from.get(on)!.pop(), y, `the ${way} on ${on}`);
        to.get(on)!.push(y);
      }
    }

    delete(id: string): void {
      const undone = this.undone.get(id)!;
      this.undone.set(id, []);
      this.cut();
      for (const s of this.shared) if (!undone.includes(s.on.get(id)!)) {
        s.on.delete(id);
        s.added.delete(id);
        if (s.on.size === s.added.size) for (const [on, x] of s.on) this.drop(this.done.get(on)!, x);
        // Undo would do nothing.
        if (s.on.size === 1) for (const [on, x] of s.on) if (this.empty.has(x)) this.done.set(on, this.done.get(on)!.filter((y) => y !== x));
      }
      this.done.delete(id);
      this.undone.delete(id);
      this.cut();
    }

    /** Drops steps until no more than `max` is held or only the last one is left: each time the oldest one of the first map in `order` whose oldest one is the oldest on all of its maps. */
    save(order: string[], weigh: (x: string) => number, max: number): void {
      const held = () => order.reduce((n, id) => n + this.done.get(id)!.reduce((m, x) => m + weigh(x), 0), 0);
      const newest = this.last.filter((parts) => order.some((id) => this.done.get(id)!.some((x) => parts.includes(x)))).at(-1) ?? [];
      while (held() > max) {
        const on = order.filter((id) => this.done.get(id)!.length).map((id) => this.shared.find((s) => s.on.get(id) === this.done.get(id)![0])?.on ?? new Map([[id, this.done.get(id)![0]]]));
        const next = on.find((all) => [...all].every(([id, x]) => this.done.get(id)![0] === x) && ![...all.values()].some((x) => newest.includes(x)));
        if (!next) break;
        for (const [id] of next) this.done.get(id)!.shift();
      }
    }

    private drop(list: string[], x: string): boolean {
      return list.splice(0, list.indexOf(x) + 1).length > 0;
    }

    cut(): void {
      for (let again = true; again;) {
        again = false;
        for (const { on } of this.shared) {
          for (const lists of [this.done, this.undone]) {
            if ([...on].every(([id, x]) => lists.get(id)?.includes(x))) continue;
            for (const [id, x] of on) if (lists.has(id) && this.drop(lists.get(id)!, x)) again = true;
          }
        }
      }
      // An added floor that nothing can bring back is gone.
      this.shared = this.shared.filter(({ on, added }) => {
        if ([...on].some(([id, x]) => this.done.get(id)?.includes(x) || this.undone.get(id)?.includes(x))) return true;
        for (const id of added) if (!this.there.has(id)) for (const lists of [this.done, this.undone]) lists.delete(id);
        return false;
      });
    }
    there = new Set<string>();
  }

  function play(seed: number, actions: number) {
    const random = dice(seed), upTo = (n: number) => Math.floor(random() * n), pick = <T>(xs: readonly T[]): T => xs[upTo(xs.length)];
    const small = (name: string): MapDoc => createMap({ width: 1, height: 1, name });
    const host = new FakeHost(), s = ProjectSession.blank(host, 'P', [small('A'), small('B'), small('C')], 1), inside = s as unknown as Inside, model = new Model();
    s.addMap(small('D'));
    const log: string[] = [];
    let count = 0;
    /** Puts its name on the map; taken off in the wrong order it says so. */
    const labels = new Map<Command, string>();
    const mark = (): Command => {
      const x = `s${++count}`;
      const c: Command = {
        label: x, bytes: 1 + upTo(20),
        do(doc) { doc.objects = [...doc.objects, obj(x)]; },
        undo(doc) {
          if (doc.objects.at(-1)?.id !== x) throw new Error(`${x} undone on ${doc.objects.map((o) => o.id)}`);
          doc.objects = doc.objects.slice(0, -1);
        },
      };
      labels.set(c, x);
      return c;
    };
    const all = () => [...inside.entries.map((e) => (e.id === s.activeId ? { id: e.id, doc: host.doc, history: host.history } : { id: e.id, doc: e.doc!, history: e.history! })), ...inside.away.values()];
    const stacks = (h: History) => h as unknown as Stacks;
    const names = (steps: Command[]) => steps.map((c) => labels.get(c) ?? c.label);
    const now = () => JSON.stringify(s.maps.map((m) => [m.id, m.name, m.floor?.building, m.floor?.level, m.floor?.open, s.mapDoc(m.id)!.objects.map((o) => o.id)]));
    let kept = now(), point = { at: s.savePoint(), state: now() }, { revision } = s, before = now();
    s.markSaved('/p');

    const check = () => {
      for (const e of all()) stacks(e.history).limit = LIMIT;
      const maps = s.maps, ids = maps.map((m) => m.id);
      model.there = new Set(ids);
      model.cut();
      const live = all();
      same(live.map((e) => e.id).sort(), [...model.done.keys()].sort(), 'maps');
      for (const { id, doc, history } of live) {
        const { done, undone } = stacks(history);
        same([names(done), names(undone)], [model.done.get(id), model.undone.get(id)], `steps on ${id}`);
        const seen = names(done).filter((x) => !model.empty.has(x));
        same(doc.objects.slice(doc.objects.length - seen.length).map((o) => o.id), seen, `what stands on ${id}`);
      }
      same([ids.includes(s.activeId), inside.recency.filter((id) => !live.some((e) => e.id === id))], [true, []], 'the open map, and those open before');
      const tidy = tidyFloors([...maps]);
      for (const { id, floor } of maps) same([floor?.building, floor?.level], [tidy.get(id)?.building, tidy.get(id)?.level], `level of ${id}`);
      const state = now();
      if (!s.dirty) same(state, kept, 'saved');
      same(s.revision > revision || (s.revision === revision && state === before), true, 'revision');
      ({ revision } = s);
      before = state;
    };
    const step = (way: 'undo' | 'redo'): StepDone => {
      const id = s.activeId;
      let was = now();
      const { before: typed } = host.history;
      if (typed) host.history.before = () => { typed(); was = now(); };
      const did = s.step(way);
      if (did && 'did' in did) model.step(way, id);
      else same(now(), was, 'nothing done');
      if (did && 'first' in did) {
        expect(did.first.id).not.toBe(id);
        expect(s.maps.find((m) => m.id === did.first.id)?.name).toBe(did.first.name);
      }
      return did;
    };
    /** Goes on on all maps until nothing is left, where the app says that something comes first. Returns where it was done. */
    const toTheEnd = (way: 'undo' | 'redo'): string[] => {
      const where: string[] = [];
      for (let more = true; more;) {
        more = false;
        for (const { id } of [...s.maps].sort(() => random() - 0.5)) {
          if (!s.maps.some((m) => m.id === id)) continue;
          s.switchTo(id);
          for (let hops = 0; ; ) {
            const on = s.activeId, did = step(way);
            if (!did) break;
            if ('first' in did) {
              expect(++hops, 'round in circles').toBeLessThan(200);
              s.switchTo(did.first.id);
              continue;
            }
            hops = 0;
            more = true;
            where.push(on);
            check();
          }
        }
      }
      expect(all().every(({ history }) => (way === 'undo' ? !history.canUndo() : !history.canRedo()))).toBe(true);
      return where;
    };

    for (const { id } of all()) { model.done.set(id, []); model.undone.set(id, []); }
    check();
    const acts: [number, string, () => void][] = [
      [5, 'step', () => { const { id } = pick(s.maps), c = mark(); s.applyTo(id, c); model.apply(new Map([[id, c.label]])); }],
      [5, 'shared', () => {
        const ids = [...s.maps].sort(() => random() - 0.5).slice(0, 2 + upTo(2)).map((m) => m.id), steps: FloorStep[] = ids.map((id) => ({ id, command: mark() }));
        s.applyShared(steps);
        model.apply(new Map(steps.map((x) => [x.id, x.command.label])));
      }],
      [3, 'adding', () => {
        if (s.maps.length > 7) return;
        const others = s.maps.filter((m) => m.id !== s.activeId && random() < 0.4).slice(0, 2), here = random() < 0.8 ? [s.activeId] : [];
        const steps = [...here, ...others.map((m) => m.id)].map((id): FloorStep => ({ id, command: mark() })), had = new Set(s.maps.map((m) => m.id));
        const added = Array.from({ length: 1 + upTo(2) }, (_, i): NewFloor => ({ doc: small(`N${count}${i}`), way: pick(['above', 'below'] as const), command: mark() }));
        s.applyShared(steps, added);
        const news = s.maps.filter((m) => !had.has(m.id)), on = new Map(steps.map((x) => [x.id, x.command.label]));
        if (!here.length) {
          const own = host.history.top!, x = `own${++count}`;
          labels.set(own, x);
          on.set(s.activeId, x);
          model.empty.add(x);
        }
        for (const m of news) on.set(m.id, added.find((n) => n.doc === s.mapDoc(m.id))!.command.label);
        for (const m of news) { model.done.set(m.id, []); model.undone.set(m.id, []); }
        model.there = new Set(s.maps.map((m) => m.id));
        model.apply(on, news.map((m) => m.id));
      }],
      [9, 'undo', () => void step('undo')],
      [6, 'redo', () => void step('redo')],
      [5, 'switch', () => s.switchTo(pick(s.maps).id, pick(['its view', 'same place'] as const))],
      [1, 'delete', () => { const { id } = pick(s.maps); if (s.maps.length < 2) return; s.deleteMap(id); model.there = new Set(s.maps.map((m) => m.id)); model.delete(id); }],
      [1, 'rename', () => s.renameMap(pick(s.maps).id, `R${++count}`)],
      [2, 'move', () => s.moveMap(pick(s.maps).id, pick([-1, 1] as const))],
      [1, 'floor', () => {
        if (s.maps.length > 7) return;
        const id = s.addFloor(pick(s.maps).id, pick(['above', 'below'] as const), small(`F${++count}`));
        model.done.set(id, []);
        model.undone.set(id, []);
      }],
      [1, 'typed', () => {
        const { history } = host, id = s.activeId, c = mark();
        history.before = () => { history.apply(c); model.apply(new Map([[id, c.label]])); };
        step(pick(['undo', 'redo'] as const));
      }],
      [4, 'there and back', () => {
        // Whatever changed in the list since, the other way right after it gives what was there.
        const way = pick(['undo', 'redo'] as const), id = s.activeId, was = now(), did = step(way);
        if (!did || 'first' in did) return;
        const then = now();
        // The floor it was made from may be deleted, and the one shown in its place have no part in the step.
        const x = model.undone.get(id)!.at(-1)!;
        if (s.activeId !== id && !model.shared.find((m) => m.on.get(id) === x)!.on.has(s.activeId)) return;
        for (const [w, is] of [[way === 'undo' ? 'redo' : 'undo', was], [way, then]] as const) {
          expect(step(w)).toHaveProperty('did');
          expect(now()).toBe(is);
        }
        if (s.maps.some((m) => m.id === id)) s.switchTo(id);
      }],
      [2, 'save', () => { s.markSaved('/p'); kept = now(); }],
      [1, 'begin to save', () => { point = { at: s.savePoint(), state: now() }; }],
      [1, 'end of saving', () => { s.markSaved('/p', point.at); kept = point.state; }],
      [1, 'memory', () => {
        const weights = new Map([...labels].map(([c, x]) => [x, c.bytes ?? 0])), held = () => s.maps.reduce((n, m) => n + all().find((e) => e.id === m.id)!.history.bytes, 0), max = upTo(held() + 1);
        const { recency } = inside, never = s.maps.map((m) => m.id).filter((id) => !recency.includes(id)).reverse();
        model.save([...never, ...recency.filter((id) => id !== s.activeId && s.maps.some((m) => m.id === id)), s.activeId], (x) => weights.get(x)!, max);
        s.enforceUndoBudget(max);
        // Else what is left is the last step alone.
        if (held() > max) expect(new Set(s.maps.flatMap((m) => model.done.get(m.id)!.map((x) => model.shared.find((y) => y.on.get(m.id) === x) ?? x))).size).toBe(1);
      }],
    ];
    const weight = acts.reduce((n, [w]) => n + w, 0);
    try {
      for (let i = 0; i < actions; i++) {
        let at = random() * weight;
        const [, what, act] = acts.find(([w]) => (at -= w) < 0)!;
        log.push(`${what} on ${s.activeId}`);
        act();
        check();
      }
      log.push('to the end');
      toTheEnd('redo');
      s.markSaved('/p');
      kept = now();
      const last = kept, where = toTheEnd('undo');
      // Every map is as before the oldest step that is kept, and floors that were added by a step kept are away.
      for (const { id, doc } of all()) expect(doc.objects.some((o) => model.undone.get(id)!.includes(o.id))).toBe(false);
      for (const m of s.maps) expect(model.shared.some((x) => x.added.has(m.id))).toBe(false);
      for (const id of where.reverse()) {
        // On a floor that isn't there yet, the step that adds it is redone from another one of its maps.
        const next = model.undone.get(id)!.at(-1)!, on = s.maps.some((m) => m.id === id) ? id : [...model.shared.find((x) => x.on.get(id) === next)!.on.keys()].find((x) => s.maps.some((m) => m.id === x))!;
        s.switchTo(on);
        expect(step('redo')).toHaveProperty('did');
      }
      expect(now()).toBe(last);
      expect(s.dirty).toBe(false);
      // In any other order all is there again, in its place. Which floor is the ground floor may differ when the one it was
      // had been added and those around it come back first; then the project says that it is not as it was saved.
      toTheEnd('undo');
      toTheEnd('redo');
      const flat = (list: string) => JSON.stringify(JSON.parse(list).map((m: unknown[]) => m.filter((_, i) => i !== 3)));
      expect(flat(now())).toBe(flat(last));
      expect(s.dirty).toBe(now() !== last);
    } catch (e) {
      throw new Error(`Seed ${seed}, after ${log.length} actions: ${log.slice(-12).join('; ')}\n${(e as Error).message}`, { cause: e });
    }
    return log;
  }

  test('no two floors ever disagree, and all goes back and forth as a whole', { timeout: 120_000 }, () => {
    for (let seed = 1; seed <= 2000; seed++) play(seed, 60);
  });
});

test('whether a floor is open around its house is kept with the steps that say so', () => {
  const { s, b } = tower();
  s.applyShared([{ id: b, command: put('b1') }], [floor('Top', 'above', 't')]);
  const top = idOf(s, 'Top');
  s.applyTo(top, setOpenFloor(false));
  s.switchTo(top);
  s.step('undo');
  s.step('undo');
  s.step('redo');
  s.switchTo(top);
  expect(s.maps[0].floor!.open).toBe(true);
  s.step('redo');
  expect(s.maps[0].floor!.open).toBeUndefined();
});
