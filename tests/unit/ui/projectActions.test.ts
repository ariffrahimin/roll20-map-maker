import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App } from '../../../src/app';
import { addObject } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { MapBuilder } from '../../../src/templates/builder';
import type { MapDoc } from '../../../src/model/types';
import type { FileFilter, Platform } from '../../../src/platform/types';
import type { MapView } from '../../../src/render/viewport';
import { AUTOSAVE_KEY, Autosaver } from '../../../src/project/autosave';
import { PROJECT_FILTER, loadProjectArchive, saveProjectArchive } from '../../../src/project/projectArchive';
import { saveProject } from '../../../src/project/projectFile';
import { writeRoom } from '../../../src/rooms/roomFile';
import { listRecent } from '../../../src/project/recent';
import type { EditorHost } from '../../../src/project/session';

vi.mock('../../../src/ui/dialogs', async (orig) => ({
  ...(await orig<typeof import('../../../src/ui/dialogs')>()),
  confirmDialog: vi.fn(async () => true),
  messageDialog: vi.fn(async () => {}),
  showNewMapDialog: vi.fn(async () => ({ name: 'First', width: 10, height: 8 })),
  showNewProjectDialog: vi.fn(async () => 'Prep'),
  showRenameDialog: vi.fn(async () => null),
  askSave: vi.fn(async () => 'cancel'),
  askStillSaving: vi.fn(async () => 'stay'),
  dialogOpen: vi.fn(() => false),
}));
const dialogs = await import('../../../src/ui/dialogs');
const { createProjectActions } = await import('../../../src/ui/projectActions');

class FakeHost implements EditorHost {
  doc: MapDoc = createMap({});
  history = new History(this.doc);
  writing = { count: 0, unsaved: false, land() {} };
  private subs = { history: new Set<() => void>(), doc: new Set<() => void>() };
  private unwatch: (() => void) | null = null;
  constructor() {
    this.watch();
  }
  setDoc(doc: MapDoc, history?: History): void {
    this.doc = doc;
    this.history = history ?? new History(doc);
    this.watch();
    this.subs.doc.forEach((cb) => cb());
  }
  currentView(): MapView {
    return { zoom: 1, offset: { x: 0, y: 0 } };
  }
  finishPending(): void {}
  picked: string[] = [];
  selected(): string[] {
    return this.picked;
  }
  on(event: 'history' | 'doc', cb: () => void): () => void {
    this.subs[event].add(cb);
    return () => this.subs[event].delete(cb);
  }
  private watch(): void {
    this.unwatch?.();
    this.unwatch = this.history.onChange(() => this.subs.history.forEach((cb) => cb()));
  }
}

/** A desktop-like platform: files have paths, kept in memory. */
function desktop() {
  const disk = new Map<string, Uint8Array>();
  const store = new Map<string, Uint8Array>();
  const writes: string[] = [];
  const asked: { name: string; filter: FileFilter }[] = [];
  const answers: (string | null)[] = [];
  let picked: string | null = null;
  const p: Platform = {
    isMac: false,
    remembersPaths: true,
    pickFolder: async () => null, pickOutputFolder: async () => null,
    listImages: async () => [],
    readFile: async () => new Uint8Array(),
    saveFile: async (name, data, filter) => {
      asked.push({ name, filter });
      const where = answers.shift() ?? null;
      if (where) disk.set(where, data);
      return where;
    },
    openFile: async () => (picked ? { name: picked.split('/').pop()!, data: disk.get(picked)!, path: picked } : null),
    openFiles: async () => [],
    writeFile: async (path, data) => {
      writes.push(path);
      disk.set(path, data);
    },
    fileExists: async (path) => disk.has(path),
    openPath: async (path) => {
      const data = disk.get(path);
      if (!data) throw new Error('gone');
      return { name: path.split('/').pop()!, data, path };
    },
    appDataWrite: async (k, d) => void store.set(k, d),
    appDataRead: async (k) => store.get(k) ?? null,
    appDataList: async (prefix) => [...store.keys()].filter((k) => k.startsWith(prefix)),
    appDataDelete: async (k) => void store.delete(k),
    guardClose: () => {},
    checkForUpdate: async () => null,
    relaunch: async () => {},
    openWeb: async () => {},
  };
  return { p, disk, store, writes, asked, answers, pick: (path: string | null) => (picked = path) };
}

function setup() {
  const plat = desktop();
  const host = new FakeHost();
  const cleared = vi.fn();
  const notify = vi.fn();
  const app = Object.assign(host, {
    clearCopy: cleared,
    notify,
    platform: plat.p,
    library: { userAssets: () => new Map(), addEmbeddedIfReadable: async () => true },
    packs: { ready: Promise.resolve(), maps: () => [] },
  }) as unknown as App;
  const ui = { shown: false, showStart() { this.shown = true; }, hideStart() { this.shown = false; }, landTyping() {} };
  const actions = createProjectActions(app, ui);
  return { ...plat, host, app, ui, actions, cleared, notify };
}

const named = (name: string) => createMap({ name, width: 4, height: 4 });
const projectBytes = (name: string, ...maps: string[]) =>
  saveProjectArchive({ name, maps: maps.map((m, i) => ({ id: `map0000${i}`, name: m, doc: named(m) })) }, new Map());
const edit = (host: FakeHost) => host.history.apply(addObject({ id: `o${Math.random()}`, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 }));

/** The next answer to the question about unsaved changes. */
const answer = (a: 'save' | 'discard' | 'cancel') => vi.mocked(dialogs.askSave).mockResolvedValueOnce(a);

beforeEach(() => vi.clearAllMocks());

test('Save as to a new path then Save writes the new path, the recent list shows it first, and the old file is not written again', async () => {
  const t = setup();
  t.disk.set('/old.mapproject', projectBytes('Prep', 'A', 'B'));
  t.pick('/old.mapproject');
  await t.actions.open();
  expect(t.actions.session!.path).toBe('/old.mapproject');
  const oldBytes = t.disk.get('/old.mapproject');

  edit(t.host);
  t.answers.push('/new.mapproject');
  await t.actions.saveAs();
  expect(t.asked).toEqual([{ name: 'Prep.mapproject', filter: PROJECT_FILTER }]);
  expect(t.actions.session!.path).toBe('/new.mapproject');
  expect(t.actions.session!.dirty).toBe(false);

  edit(t.host);
  await t.actions.save();
  expect(t.writes).toEqual(['/new.mapproject']);
  expect(t.asked).toHaveLength(1);
  expect(t.disk.get('/old.mapproject')).toBe(oldBytes);
  expect(loadProjectArchive(t.disk.get('/new.mapproject')!).maps[0].doc!.objects).toHaveLength(2);
  expect((await listRecent(t.p)).map((e) => e.path)).toEqual(['/new.mapproject', '/old.mapproject']);
  expect((await listRecent(t.p))[0]).toMatchObject({ name: 'Prep', maps: 2 });
  expect(t.actions.session!.dirty).toBe(false);
});

test('Save of a project opened from a .battlemap asks where', async () => {
  const t = setup();
  t.disk.set('/cave.battlemap', saveProject(named('Cave'), new Map()));
  t.pick('/cave.battlemap');
  await t.actions.open();
  const s = t.actions.session!;
  expect(s.name).toBe('Cave');
  expect(s.maps).toHaveLength(1);
  expect(s.path).toBe(null);
  expect(s.dirty).toBe(true);
  t.answers.push('/cave.mapproject');
  await t.actions.save();
  expect(t.writes).toEqual([]);
  expect(t.asked).toEqual([{ name: 'Cave.mapproject', filter: PROJECT_FILTER }]);
  expect(s.path).toBe('/cave.mapproject');
  expect(loadProjectArchive(t.disk.get('/cave.mapproject')!).name).toBe('Cave');
});

test('a failed open leaves the current project as it was', async () => {
  const t = setup();
  t.actions.startBlank();
  const s = t.actions.session!;
  const doc = t.host.doc;
  t.disk.set('/junk.mapproject', new Uint8Array([1, 2, 3]));
  t.pick('/junk.mapproject');
  await t.actions.open();
  expect(dialogs.messageDialog).toHaveBeenCalledWith('Could not open project', 'This file is not a map project.');
  expect(t.actions.session).toBe(s);
  expect(t.host.doc).toBe(doc);

  // A zip that holds neither a project nor a map
  for (const zip of [(await import('fflate')).zipSync({}), (await import('fflate')).zipSync({ 'x.txt': new TextEncoder().encode('hi') })]) {
    t.disk.set('/empty.mapproject', zip);
    t.pick('/empty.mapproject');
    await t.actions.open();
    expect(dialogs.messageDialog).toHaveBeenLastCalledWith('Could not open project', 'This file is not a map project.');
    expect(t.actions.session).toBe(s);
  }

  // A project none of whose maps can be read
  const files = (await import('fflate')).unzipSync(projectBytes('Bad', 'A'));
  files['maps/map00000/map.json'] = new TextEncoder().encode('{');
  t.disk.set('/bad.mapproject', (await import('fflate')).zipSync(files));
  t.pick('/bad.mapproject');
  await t.actions.open();
  expect(dialogs.messageDialog).toHaveBeenLastCalledWith('Could not open project', 'None of the maps in this project can be read.');
  expect(t.actions.session).toBe(s);
  expect(t.host.doc).toBe(doc);
  expect(await listRecent(t.p)).toEqual([]);
});

test('unreadable maps are reported once by name and the rest opens', async () => {
  const { unzipSync, zipSync } = await import('fflate');
  const t = setup();
  const files = unzipSync(projectBytes('Prep', 'A', 'B', 'C'));
  files['maps/map00000/map.json'] = new TextEncoder().encode('{');
  files['maps/map00002/map.json'] = new TextEncoder().encode('{');
  t.disk.set('/p.mapproject', zipSync(files));
  t.pick('/p.mapproject');
  await t.actions.open();
  expect(t.actions.session!.maps.map((m) => m.openable)).toEqual([false, true, false]);
  expect(t.host.doc.name).toBe('B');
  expect(dialogs.messageDialog).toHaveBeenCalledTimes(1);
  expect(dialogs.messageDialog).toHaveBeenCalledWith(expect.any(String), 'These maps could not be read and are kept unchanged: A, C.');
});

test('New project asks for a name and a first map; Projects goes back to the start screen', async () => {
  const t = setup();
  const seen: (string | null)[] = [];
  t.actions.onSessionChange(() => seen.push(t.actions.session?.name ?? null));
  await t.actions.newProject();
  expect(t.actions.session!.name).toBe('Prep');
  expect(t.host.doc).toMatchObject({ name: 'First', width: 10, height: 8 });
  expect(t.ui.shown).toBe(false);
  answer('discard');
  await t.actions.closeProject();
  expect(t.actions.session).toBe(null);
  expect(t.ui.shown).toBe(true);
  expect(seen[0]).toBe('Prep');
  expect(seen.at(-1)).toBe(null);
});

test('closing a project with unsaved changes clears its autosave before the start screen shows', async () => {
  const t = setup();
  t.actions.startBlank();
  edit(t.host);
  expect(await t.actions.autosaver.tick()).toBe(true);
  expect(await Autosaver.restore(t.p)).not.toBe(null);
  answer('discard');
  let seenAtShow: unknown = 'not shown';
  t.ui.showStart = function () {
    this.shown = true;
    seenAtShow = t.store.get(AUTOSAVE_KEY);
  };
  await t.actions.closeProject();
  expect(t.ui.shown).toBe(true);
  expect(seenAtShow).toEqual(new Uint8Array());
  expect(await Autosaver.restore(t.p)).toBe(null);
});

test('restoring an autosave keeps its path and comes back unsaved; a legacy one becomes a one-map project', async () => {
  const t = setup();
  t.store.set(AUTOSAVE_KEY, projectBytes('Prep', 'A'));
  await t.actions.restore({ data: projectBytes('Prep', 'A', 'B'), path: '/p.mapproject', legacy: false });
  expect(t.actions.session).toMatchObject({ name: 'Prep', path: '/p.mapproject', dirty: true });
  expect(t.actions.session!.maps).toHaveLength(2);
  expect(t.ui.shown).toBe(false);

  answer('discard');
  await t.actions.restore({ data: saveProject(named('Old'), new Map()), path: null, legacy: true });
  expect(t.actions.session).toMatchObject({ name: 'Old', path: null, dirty: true });

  await t.actions.discardRestore();
  expect(t.store.get(AUTOSAVE_KEY)).toEqual(new Uint8Array());
});

test('a failed recent-list write does not fail the save', async () => {
  const t = setup();
  t.actions.startBlank();
  t.p.appDataWrite = async () => { throw new Error('no space'); };
  t.answers.push('/x.mapproject');
  await t.actions.saveAs();
  expect(t.disk.has('/x.mapproject')).toBe(true);
  expect(t.actions.session!.path).toBe('/x.mapproject');
  expect(t.actions.session!.dirty).toBe(false);
});

test('opening a recent project whose file is gone does nothing and asks nothing', async () => {
  const t = setup();
  await t.actions.openRecent('/gone.mapproject');
  expect(t.actions.session).toBe(null);
  expect(dialogs.messageDialog).not.toHaveBeenCalled();
  t.disk.set('/here.mapproject', projectBytes('Here', 'A'));
  await t.actions.openRecent('/here.mapproject');
  expect(t.actions.session).toMatchObject({ name: 'Here', path: '/here.mapproject', dirty: false });
});

test('Import map adds a .battlemap as a new map and switches to it; a bad file changes nothing', async () => {
  const t = setup();
  t.actions.startBlank();
  const s = t.actions.session!;
  t.disk.set('/junk.battlemap', new Uint8Array([1, 2, 3]));
  t.pick('/junk.battlemap');
  await t.actions.importMap();
  expect(dialogs.messageDialog).toHaveBeenCalledWith('Could not import map', 'This file is not a map project.');
  expect(s.maps.map((m) => m.name)).toEqual(['Untitled map']);
  expect(s.dirty).toBe(false);

  t.disk.set('/crypt.battlemap', saveProject(named('Crypt'), new Map()));
  t.pick('/crypt.battlemap');
  await t.actions.importMap();
  expect(t.actions.session).toBe(s);
  expect(s.maps.map((m) => m.name)).toEqual(['Untitled map', 'Crypt']);
  expect(s.activeId).toBe(s.maps[1].id);
  expect(t.host.doc.name).toBe('Crypt');
  expect(s.dirty).toBe(true);
  expect(s.path).toBe(null);
});

test('a saved room picked in Open… or Import map… is no map: it is said where it belongs, and the project stays', async () => {
  const t = setup(), file = writeRoom([named('Inn')], new Map(), { name: 'Inn', w: 2, h: 2, saved: 1 }, new Uint8Array([1])), where = 'This is a saved room. Add it in the Library, under Saved.';
  t.actions.startBlank();
  const s = t.actions.session!, doc = t.host.doc;
  // Also one that is cut off.
  for (const data of [file, file.slice(0, 100)]) {
    t.disk.set('/Inn.maproom', data);
    t.pick('/Inn.maproom');
    await t.actions.importMap();
    expect(dialogs.messageDialog).toHaveBeenLastCalledWith('Could not import map', where);
    await t.actions.open();
    expect(dialogs.messageDialog).toHaveBeenLastCalledWith('Could not open project', where);
  }
  expect([t.actions.session === s, t.host.doc === doc, s.maps.length, s.dirty]).toEqual([true, true, 1, false]);
});

test('Export as .battlemap writes any map in the old format and leaves the project unsaved', async () => {
  const t = setup();
  t.actions.startBlank();
  const s = t.actions.session!;
  s.addMap(named('Crypt'));
  t.answers.push('/first.battlemap');
  await t.actions.exportMap(s.maps[0].id);
  expect(t.asked).toEqual([{ name: 'Untitled map.battlemap', filter: { name: 'Map', extensions: ['battlemap'] } }]);
  const { loadProject } = await import('../../../src/project/projectFile');
  expect(loadProject(t.disk.get('/first.battlemap')!).doc.name).toBe('Untitled map');
  expect(s.activeId).toBe(s.maps[1].id);
  expect(s.dirty).toBe(true);
  expect(s.path).toBe(null);
});

test('rename, duplicate, move and delete each mark the project unsaved; Delete asks first', async () => {
  const t = setup();
  t.actions.startBlank();
  const s = t.actions.session!;
  const id = s.maps[0].id;
  vi.mocked(dialogs.showRenameDialog).mockResolvedValueOnce('Tavern');
  await t.actions.renameMap(id);
  expect(dialogs.showRenameDialog).toHaveBeenCalledWith('Rename map', 'Name', 'Untitled map');
  expect(s.maps.map((m) => m.name)).toEqual(['Tavern']);
  expect(s.dirty).toBe(true);

  s.markSaved(null);
  await t.actions.duplicateMap(id);
  expect(s.maps.map((m) => m.name)).toEqual(['Tavern', 'Copy of Tavern']);
  expect(s.dirty).toBe(true);

  s.markSaved(null);
  await t.actions.moveMap(id, 1);
  expect(s.maps.map((m) => m.name)).toEqual(['Copy of Tavern', 'Tavern']);
  expect(s.dirty).toBe(true);

  s.markSaved(null);
  vi.mocked(dialogs.confirmDialog).mockResolvedValueOnce(false);
  await t.actions.deleteMap(id);
  expect(dialogs.confirmDialog).toHaveBeenCalledWith('Delete map', 'Delete map “Tavern”? This can\'t be undone.', 'Delete');
  expect(s.maps).toHaveLength(2);
  expect(s.dirty).toBe(false);
  await t.actions.deleteMap(id);
  expect(s.maps.map((m) => m.name)).toEqual(['Copy of Tavern']);
  expect(s.dirty).toBe(true);

  vi.mocked(dialogs.showRenameDialog).mockResolvedValueOnce('Crossing');
  await t.actions.renameProject();
  expect(dialogs.showRenameDialog).toHaveBeenLastCalledWith('Rename project', 'Project name', 'Untitled project');
  expect(s.name).toBe('Crossing');
});

test('with an autosave on offer, New project, Open and a Recent entry ask before discarding it', async () => {
  const t = setup();
  const autosave = projectBytes('Saved prep', 'A');
  t.store.set(AUTOSAVE_KEY, autosave);
  t.disk.set('/p.mapproject', projectBytes('Other', 'A'));
  t.pick('/p.mapproject');
  const ask = ['Unsaved changes', 'Discard the unsaved changes in “Saved prep” from last time?', 'Discard'];

  for (const run of [() => t.actions.newProject(), () => t.actions.open(), () => t.actions.openRecent('/p.mapproject')]) {
    vi.mocked(dialogs.confirmDialog).mockClear();
    vi.mocked(dialogs.confirmDialog).mockResolvedValueOnce(false);
    await run();
    expect(dialogs.confirmDialog).toHaveBeenCalledTimes(1);
    expect(dialogs.confirmDialog).toHaveBeenCalledWith(...ask);
    expect(dialogs.showNewProjectDialog).not.toHaveBeenCalled();
    expect(t.actions.session).toBe(null);
    expect(t.store.get(AUTOSAVE_KEY)).toBe(autosave);
  }

  await t.actions.open();
  expect(dialogs.confirmDialog).toHaveBeenLastCalledWith(...ask);
  expect(t.actions.session!.name).toBe('Other');
  expect(await Autosaver.restore(t.p)).toBe(null);
});

test('with no autosave on offer, New project asks nothing', async () => {
  const t = setup();
  await t.actions.newProject();
  expect(dialogs.confirmDialog).not.toHaveBeenCalled();
  expect(t.actions.session!.name).toBe('Prep');
});

test('an edit and a rename made while Save is writing leave the project unsaved, even after undoing the edit', async () => {
  const t = setup();
  t.disk.set('/p.mapproject', projectBytes('Prep', 'A', 'B'));
  t.pick('/p.mapproject');
  await t.actions.open();
  edit(t.host);
  let release!: () => void;
  const write = t.p.writeFile;
  t.p.writeFile = async (path, data) => {
    await new Promise<void>((r) => (release = r));
    await write(path, data);
  };
  const saving = t.actions.save();
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  edit(t.host);
  t.actions.session!.renameProject('Renamed');
  release();
  await saving;
  expect(loadProjectArchive(t.disk.get('/p.mapproject')!).maps[0].doc!.objects).toHaveLength(1);
  expect(t.actions.session!.dirty).toBe(true);
  t.host.history.undo();
  expect(t.actions.session!.dirty).toBe(true);
  t.actions.session!.renameProject('Prep');
  expect(t.actions.session!.dirty).toBe(true);
});

test('undoing an edit made while Save was writing returns to the saved state', async () => {
  const t = setup();
  t.disk.set('/p.mapproject', projectBytes('Prep', 'A', 'B'));
  t.pick('/p.mapproject');
  await t.actions.open();
  const s = t.actions.session!;
  let release!: () => void;
  const write = t.p.writeFile;
  t.p.writeFile = async (path, data) => {
    await new Promise<void>((r) => (release = r));
    await write(path, data);
  };
  const saving = t.actions.save();
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  edit(t.host);
  release();
  await saving;
  expect(s.dirty).toBe(true);
  t.host.history.undo();
  expect(s.dirty).toBe(false);
});

test('an image this machine cannot read, used by a map that cannot be read, is saved byte for byte', async () => {
  const { unzipSync, zipSync } = await import('fflate');
  const t = setup();
  const lib = new Map<string, { meta: unknown; bytes: Uint8Array }>();
  Object.assign(t.app, {
    library: {
      userAssets: () => lib,
      addEmbeddedIfReadable: async (id: string, meta: unknown, bytes: Uint8Array) => {
        if (id === 'user:bbb') return false;
        lib.set(id, { meta, bytes });
        return true;
      },
    },
  });
  const image = (hash: string) => ({
    meta: { id: `user:${hash}`, name: `${hash}.png`, category: 'object' as const, group: '', pxPerSquare: 256, width: 256, height: 256 },
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, hash.charCodeAt(0), 1, 2, 3]),
  });
  const using = (name: string, asset: string) => {
    const d = named(name);
    d.objects.push({ id: 'o1', asset, pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    return d;
  };
  const files = unzipSync(saveProjectArchive(
    { name: 'Prep', maps: [{ id: 'map00000', name: 'Good', doc: using('Good', 'user:aaa') }, { id: 'map00001', name: 'Bad', doc: using('Bad', 'user:bbb') }] },
    new Map([['user:aaa', image('aaa')], ['user:bbb', image('bbb')]]),
  ));
  files['maps/map00001/ground/weights-0.bin'] = new Uint8Array(3);
  const original = zipSync(files);
  t.disk.set('/p.mapproject', original);
  t.pick('/p.mapproject');
  await t.actions.open();
  expect(t.actions.session!.maps.map((m) => m.openable)).toEqual([true, false]);
  expect(lib.has('user:bbb')).toBe(false);

  edit(t.host);
  await t.actions.save();
  const saved = unzipSync(t.disk.get('/p.mapproject')!);
  expect(saved['assets/bbb.png']).toEqual(unzipSync(original)['assets/bbb.png']);
  expect(saved['assets/aaa.png']).toEqual(unzipSync(original)['assets/aaa.png']);
  expect(JSON.parse(new TextDecoder().decode(saved['assets/index.json'])).map((m: { id: string }) => m.id).sort()).toEqual(['user:aaa', 'user:bbb']);

  // The autosave keeps it too.
  edit(t.host);
  expect(await t.actions.autosaver.tick()).toBe(true);
  expect(unzipSync(t.store.get(AUTOSAVE_KEY)!)['assets/bbb.png']).toEqual(unzipSync(original)['assets/bbb.png']);
});

test('New map with a template makes that map, with the chosen name and nothing to undo', async () => {
  const t = setup();
  t.actions.startBlank();
  vi.mocked(dialogs.showNewMapDialog).mockResolvedValueOnce({ name: 'Ambush', width: 30, height: 20, template: 'forest-crossroads' });
  await t.actions.newMap();
  expect(t.host.doc.name).toBe('Ambush');
  expect(t.host.doc.width).toBe(28);
  expect(t.host.doc.height).toBe(20);
  expect(t.host.doc.objects.length).toBeGreaterThan(0);
  expect(t.host.history.canUndo()).toBe(false);
  expect(t.actions.session!.maps).toHaveLength(2);
});

test('New project with a template starts the project on that map', async () => {
  const t = setup();
  vi.mocked(dialogs.showNewMapDialog).mockResolvedValueOnce({ name: 'Greywatch Keep', width: 0, height: 0, template: 'greywatch-keep' });
  await t.actions.newProject();
  expect(t.host.doc.name).toBe('Greywatch Keep');
  expect(t.host.doc.walls.length).toBeGreaterThan(0);
  expect(t.host.history.canUndo()).toBe(false);
});

test('a finished map becomes a project of its name, with all its floors', async () => {
  const t = setup();
  await t.actions.fromFinished('crossing-inn');
  const s = t.actions.session!;
  expect([s.name, s.maps.length, s.maps.find((m) => m.id === s.activeId)?.name]).toEqual(['The Crossing Inn', 3, 'The Crossing Inn']);
  expect(dialogs.showNewMapDialog).not.toHaveBeenCalled();
});

test('another finished map is chosen first, and the project gets its name', async () => {
  const t = setup();
  vi.mocked(dialogs.showNewMapDialog).mockResolvedValueOnce(null);
  await t.actions.fromFinished();
  expect(t.actions.session).toBe(null);
  vi.mocked(dialogs.showNewMapDialog).mockResolvedValueOnce({ name: 'Ambush', width: 0, height: 0, template: 'greywatch-keep' });
  await t.actions.fromFinished();
  expect([t.actions.session!.name, t.host.doc.name]).toEqual(['Ambush', 'Ambush']);
});

describe('floors', () => {
  const house = () => new MapBuilder('Inn', 12, 9, 'grass').room(2, 2, 5, 5, { floor: 'wood-planks' }).room(8, 2, 10, 4, { floor: 'wood-planks' }).doc;
  const walls = (d: MapDoc) => new Set(d.walls.flatMap((w) => w.points.map((p) => (p.x < 7 ? 'left' : 'right'))));
  const open = async () => {
    const t = setup();
    vi.mocked(dialogs.showNewMapDialog).mockResolvedValueOnce({ name: 'Inn', width: 12, height: 9 });
    await t.actions.newProject();
    const s = t.actions.session!;
    s.addMap(house());
    s.deleteMap(s.maps[0].id);
    return { ...t, s, names: () => s.maps.map((m) => m.name.replace('Inn', '')), doc: () => t.host.doc };
  };

  test('above the ground comes a house from the floor beneath, below it rock, also between two floors', async () => {
    const { actions, s, names, doc } = await open();
    await actions.addFloor('above');
    expect([names(), doc().name, doc().floor?.level, doc().floor?.open]).toEqual([[', upper floor', ''], 'Inn, upper floor', 1, true]);
    expect(walls(doc())).toEqual(new Set(['left', 'right']));
    // Below the upper floor: from the ground floor.
    await actions.addFloor('below');
    expect([names(), doc().name, doc().floor?.level]).toEqual([[', upper floor', ', second upper floor', ''], 'Inn, second upper floor', 1]);
    expect(walls(doc()).size).toBe(2);
    actions.stepFloor(-1);
    await actions.idle();
    expect(doc().floor?.level).toBe(0);
    await actions.addFloor('below');
    expect([doc().name, doc().cave?.fill, doc().walls.length, doc().floor?.open]).toEqual(['Inn, cellar', true, 0, undefined]);
    // Above the cellar, but still under the ground.
    await actions.addFloor('above');
    expect([doc().cave?.fill, doc().floor?.level, s.maps.at(-1)!.floor?.level]).toEqual([true, -1, -2]);
  });

  test('only the house of the selected room goes up, and only from the open floor', async () => {
    const { actions, s, host, doc } = await open();
    const id = s.activeId;
    host.picked = host.doc.walls.filter((w) => w.points.every((p) => p.x < 7)).map((w) => w.id);
    await actions.addFloor('above');
    expect(walls(doc())).toEqual(new Set(['left']));
    await actions.addFloor('above', id);
    expect(walls(doc()).size).toBe(2);
  });

  test('where the floor beneath can’t be read, the house is that of the floor it is added to, never of the open map', async () => {
    const { actions, s, doc } = await open();
    await actions.addFloor('above');
    const upper = s.activeId;
    Object.assign((s as unknown as { entries: object[] }).entries[1], { floor: { building: s.maps[1].floor!.building, level: 0 }, doc: null, history: null, raw: {} });
    s.addMap(createMap({ name: 'Barn', width: 30, height: 20 }));
    await actions.addFloor('below', upper);
    expect([doc().name, doc().width, doc().height, doc().floor?.level, walls(doc()).size]).toEqual(['Inn, second upper floor', 12, 9, 1, 2]);
  });

  test('up and down go to the next floor that can be read, and no further than the last', async () => {
    const { actions, s, doc } = await open();
    const go = async (d: -1 | 1) => { actions.stepFloor(d); await actions.idle(); return doc().floor?.level; };
    expect(await go(1)).toBeUndefined();
    await actions.addFloor('above');
    await actions.addFloor('above');
    expect(await go(1)).toBe(2);
    expect([await go(-1), await go(-1), await go(-1)]).toEqual([1, 0, 0]);
    const broken = (s as unknown as { entries: { id: string; doc: unknown; floor: unknown; raw: unknown }[] }).entries[1];
    broken.floor = { building: s.maps[1].floor!.building, level: 1 };
    broken.doc = null;
    broken.raw = {};
    expect([await go(1), await go(-1)]).toEqual([2, 0]);
  });
});

test('the copy is forgotten when the project changes, not when the map does', async () => {
  const { actions, cleared, pick, disk } = setup();
  disk.set('/a.mapproject', projectBytes('A', 'One', 'Two'));
  pick('/a.mapproject');
  await actions.open();
  expect(cleared).toHaveBeenCalledTimes(1);
  await actions.switchMap('map00001');
  await actions.newMap();
  expect(cleared).toHaveBeenCalledTimes(1);
  answer('discard');
  await actions.closeProject();
  expect(cleared).toHaveBeenCalledTimes(2);
  await actions.newProject();
  expect(cleared).toHaveBeenCalledTimes(3);
});

/** A saved project at /p.mapproject, open; and a second one that Open picks. */
async function openPrep() {
  const t = setup();
  t.disk.set('/p.mapproject', projectBytes('Prep', 'A'));
  t.disk.set('/other.mapproject', projectBytes('Other', 'X'));
  t.pick('/p.mapproject');
  await t.actions.open();
  t.pick('/other.mapproject');
  return t;
}
type Setup = Awaited<ReturnType<typeof openPrep>>;
/** The ways out of a project, and whether each has gone through. */
const waysOut: [string, (t: Setup) => Promise<boolean>][] = [
  ['Close project', async (t) => { await t.actions.closeProject(); return t.ui.shown; }],
  ['New project', async (t) => { const s = t.actions.session; await t.actions.newProject(); return t.actions.session !== s; }],
  ['Open', async (t) => { await t.actions.open(); return t.actions.session!.name === 'Other'; }],
  ['closing the window', (t) => t.actions.readyToClose()],
];
const objectsIn = (t: Setup, path: string) => loadProjectArchive(t.disk.get(path)!).maps[0].doc!.objects.length;

describe.each(waysOut)('%s with unsaved changes', (_, leave) => {
  test('Save writes the project, clears its recovery copy and goes on', async () => {
    const t = await openPrep(), s = t.actions.session!;
    edit(t.host);
    await t.actions.autosaver.tick();
    answer('save');
    expect(await leave(t)).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dialogs.askSave).mock.calls[0][0]).toBe('Prep');
    expect(t.writes).toEqual(['/p.mapproject']);
    expect(objectsIn(t, '/p.mapproject')).toBe(1);
    expect(s.dirty).toBe(false);
    expect(await Autosaver.restore(t.p)).toBe(null);
  });

  test('Save with the file window cancelled stays, still unsaved', async () => {
    const t = await openPrep(), s = t.actions.session!;
    s.markSaved(null);
    edit(t.host);
    answer('save');
    expect(await leave(t)).toBe(false);
    expect(t.asked).toEqual([{ name: 'Prep.mapproject', filter: PROJECT_FILTER }]);
    expect(t.actions.session).toBe(s);
    expect(s.dirty).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    expect(dialogs.messageDialog).not.toHaveBeenCalled();

    // With a place chosen it goes on.
    t.answers.push('/first.mapproject');
    answer('save');
    expect(await leave(t)).toBe(true);
    expect(objectsIn(t, '/first.mapproject')).toBe(1);
  });

  test('a save that fails says why and stays, still unsaved', async () => {
    const t = await openPrep(), s = t.actions.session!;
    edit(t.host);
    t.p.writeFile = async () => { throw new Error('The disk is full.'); };
    answer('save');
    expect(await leave(t)).toBe(false);
    expect(vi.mocked(dialogs.messageDialog).mock.calls).toEqual([['Could not save the project', 'The disk is full.']]);
    expect(t.actions.session).toBe(s);
    expect(s.dirty).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
  });

  test('Don’t save goes on without writing; Cancel stays', async () => {
    const t = await openPrep(), s = t.actions.session!;
    edit(t.host);
    answer('cancel');
    expect(await leave(t)).toBe(false);
    expect(t.actions.session).toBe(s);
    expect(s.dirty).toBe(true);
    answer('discard');
    expect(await leave(t)).toBe(true);
    expect(t.writes).toEqual([]);
  });

  test('a saved project asks nothing, but a wall being drawn counts as a change', async () => {
    const t = await openPrep();
    t.host.finishPending = () => {
      t.host.finishPending = () => {};
      edit(t.host);
    };
    answer('save');
    expect(await leave(t)).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    expect(objectsIn(t, '/p.mapproject')).toBe(1);

    vi.clearAllMocks();
    const clean = await openPrep();
    expect(await leave(clean)).toBe(true);
    expect(dialogs.askSave).not.toHaveBeenCalled();
    expect(clean.writes).toEqual([]);
  });

  test('a change made while the project is written is asked about too', async () => {
    const t = await openPrep(), write = t.p.writeFile;
    edit(t.host);
    t.p.writeFile = async (path, data) => {
      t.p.writeFile = write;
      edit(t.host);
      await write(path, data);
    };
    answer('save');
    answer('save');
    expect(await leave(t)).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledTimes(2);
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
  });
});

describe.each(['Open', 'a recent project', 'Restore'])('%s: a change made while the file is read', (how) => {
  /** Runs it with a file that is slow to come, and changes the open project meanwhile. */
  const openSlowly = async (t: Setup, change = () => edit(t.host)) => {
    const other = t.disk.get('/other.mapproject')!;
    const slow = <T>(v: T) => async () => { change(); return v; };
    if (how === 'Open') {
      t.p.openFile = slow({ name: 'other.mapproject', data: other, path: '/other.mapproject' });
      await t.actions.open();
    } else if (how === 'a recent project') {
      t.p.openPath = slow({ name: 'other.mapproject', data: other, path: '/other.mapproject' });
      await t.actions.openRecent('/other.mapproject');
    } else {
      change();
      await t.actions.restore({ data: other, path: '/other.mapproject', legacy: false });
    }
  };

  test('is asked about before the project goes: Save writes it, Cancel keeps the project and its recovery copy', async () => {
    const t = await openPrep(), s = t.actions.session!;
    answer('cancel');
    await openSlowly(t);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    expect(t.actions.session).toBe(s);
    expect(t.host.doc.name).toBe('A');
    await t.actions.autosaver.tick();
    expect(await Autosaver.restore(t.p)).not.toBe(null);
    if (how === 'Open') answer('save');
    if (how === 'a recent project') answer('save');
    answer('save');
    await openSlowly(t);
    expect(t.actions.session!.name).toBe('Other');
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
  });

  test('what was given up is not asked about twice, new work is', async () => {
    const t = await openPrep();
    edit(t.host);
    answer('discard');
    await openSlowly(t, () => {});
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    expect(t.actions.session!.name).toBe('Other');
    expect(t.writes).toEqual([]);
    if (how === 'Restore') return;

    const u = await openPrep();
    edit(u.host);
    vi.mocked(dialogs.askSave).mockClear();
    answer('discard');
    answer('cancel');
    await openSlowly(u);
    expect(dialogs.askSave).toHaveBeenCalledTimes(2);
    expect(u.actions.session!.name).toBe('Prep');
    // Given up for that Open only.
    answer('cancel');
    await u.actions.closeProject();
    expect(dialogs.askSave).toHaveBeenCalledTimes(3);
  });
});

test('what is still being typed counts as unsaved; a slip in finishing it does not stop the question', async () => {
  const t = await openPrep();
  t.ui.landTyping = () => t.actions.session!.renameProject('Typed');
  expect(t.actions.unsaved()).toBe(true);
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  t.ui.landTyping = () => { throw new Error('typing'); };
  t.host.finishPending = () => { throw new Error('drawing'); };
  answer('discard');
  expect(await t.actions.readyToClose()).toBe(true);
  expect(dialogs.askSave).toHaveBeenCalledTimes(1);
  expect(quiet).toHaveBeenCalled();
  quiet.mockRestore();
});

test('Don’t save leaves the recovery copy when the window closes, as before', async () => {
  const t = await openPrep();
  edit(t.host);
  await t.actions.autosaver.tick();
  answer('discard');
  expect(await t.actions.readyToClose()).toBe(true);
  expect(await Autosaver.restore(t.p)).not.toBe(null);
});

describe('closing the window while something runs', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** What a promise has come to by now, or 'waiting'. */
  const now = async (p: Promise<unknown>) => {
    await vi.advanceTimersByTimeAsync(0);
    return Promise.race([p, Promise.resolve('waiting')]);
  };
  /** Writing that takes until the test says how it ends. */
  const slowWrites = (t: Setup) => {
    const write = t.p.writeFile, ends: { ok(): void; fail(): void }[] = [];
    t.p.writeFile = (path, data) => new Promise((yes, no) => ends.push({ ok: () => void write(path, data).then(yes), fail: () => no(new Error('The drive is gone.')) }));
    return ends;
  };

  test('a save about to end is waited for, and then nothing is asked', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    const ready = t.actions.readyToClose();
    await vi.advanceTimersByTimeAsync(500);
    ends[0].ok();
    expect(await now(ready)).toBe(true);
    expect(dialogs.askSave).not.toHaveBeenCalled();
    expect(dialogs.askStillSaving).not.toHaveBeenCalled();
  });

  test.each(['Ctrl+S', 'the question'])('a save that does not end, from %s, can be left behind or gone on with', async (from) => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    if (from === 'Ctrl+S') void t.actions.save();
    else answer('save');
    const first = t.actions.readyToClose();
    expect(await now(first)).toBe('waiting');
    expect(dialogs.askStillSaving).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(vi.mocked(dialogs.askStillSaving).mock.calls[0][0]).toBe('Prep');
    expect(await now(first)).toBe(false);
    // The app stays, and so does the save; the next request asks again.
    vi.mocked(dialogs.askStillSaving).mockResolvedValueOnce('close');
    const second = t.actions.readyToClose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await now(second)).toBe(true);
    expect(ends).toHaveLength(1);
  });

  test('the save ends while its question shows: written, the window closes; failed, it stays and says why', async () => {
    for (const how of ['ok', 'fail'] as const) {
      vi.clearAllMocks();
      const t = await openPrep(), ends = slowWrites(t);
      edit(t.host);
      // The question goes away by itself when the save is over.
      vi.mocked(dialogs.askStillSaving).mockImplementationOnce(async (_, over) => { await over; return 'stay'; });
      void t.actions.save();
      const ready = t.actions.readyToClose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await now(ready)).toBe('waiting');
      ends[0][how]();
      expect(await now(ready)).toBe(how === 'ok');
      expect(vi.mocked(dialogs.messageDialog).mock.calls).toEqual(how === 'ok' ? [] : [['Could not save the project', 'The drive is gone.']]);
      expect(dialogs.askSave).not.toHaveBeenCalled();
    }
  });

  test('while the file window is open the clock does not run', async () => {
    const t = await openPrep();
    t.actions.session!.markSaved(null);
    edit(t.host);
    let choose!: () => void;
    t.p.saveFile = (_name, _data, _filter, onChosen) => new Promise(() => (choose = onChosen!));
    answer('save');
    const ready = t.actions.readyToClose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dialogs.askStillSaving).not.toHaveBeenCalled();
    choose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(dialogs.askStillSaving).toHaveBeenCalledTimes(1);
    expect(await now(ready)).toBe(false);
  });

  test('another action that does not end: after a short wait the question comes, says so, and Save works beside it', async () => {
    const t = await openPrep();
    edit(t.host);
    void t.actions.guard('Export failed', () => new Promise(() => {}))();
    answer('save');
    const ready = t.actions.readyToClose();
    expect(await now(ready)).toBe('waiting');
    expect(dialogs.askSave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(dialogs.askSave).toHaveBeenCalledWith('Prep', true);
    expect(await now(ready)).toBe(true);
    expect(objectsIn(t, '/p.mapproject')).toBe(1);
  });

  test('an action whose window is open has the question at once', async () => {
    const t = await openPrep();
    edit(t.host);
    void t.actions.guard('Export failed', () => new Promise(() => {}))();
    vi.mocked(dialogs.dialogOpen).mockReturnValueOnce(true);
    answer('discard');
    expect(await now(t.actions.readyToClose())).toBe(true);
    expect(dialogs.askSave).toHaveBeenCalledWith('Prep', false);
  });

  test.each([['save', true], ['discard', true], ['cancel', false]] as const)('the same question from Close project is not asked twice: %s answers both', async (a, closes) => {
    const t = await openPrep();
    edit(t.host);
    let say!: (a: 'save' | 'discard' | 'cancel') => void;
    vi.mocked(dialogs.askSave).mockImplementationOnce(() => new Promise((r) => (say = r)));
    const closing = t.actions.closeProject();
    const ready = t.actions.readyToClose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
    say(a);
    expect(await now(ready)).toBe(closes);
    await closing;
    expect(t.ui.shown).toBe(closes);
    expect(t.writes).toEqual(a === 'save' ? ['/p.mapproject'] : []);
  });

  test('no other action starts while the window’s question or its save is open', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    answer('save');
    const ready = t.actions.readyToClose();
    await now(ready);
    await t.actions.closeProject();
    expect(t.ui.shown).toBe(false);
    ends[0].ok();
    expect(await now(ready)).toBe(true);
    await t.actions.idle();
  });

  test('a save of a project without changes is waited for too, up to its last step', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    expect(t.actions.saving()).toBe(false);
    void t.actions.save();
    expect(t.actions.saving()).toBe(true);
    const ready = t.actions.readyToClose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(dialogs.askStillSaving).toHaveBeenCalledTimes(1);
    expect(await now(ready)).toBe(false);
    // Written, but the recovery copy is not cleared yet.
    let cleared!: () => void;
    const write = t.p.appDataWrite;
    t.p.appDataWrite = async (k, d) => { if (k === AUTOSAVE_KEY) await new Promise<void>((r) => (cleared = r)); return write(k, d); };
    ends[0].ok();
    await now(ready);
    expect(t.actions.session!.dirty).toBe(false);
    const again = t.actions.readyToClose();
    expect(await now(again)).toBe('waiting');
    cleared();
    expect(await now(again)).toBe(true);
    expect(t.actions.saving()).toBe(false);
  });

  test('what is asked for while a save runs says so, and that it is done at the end', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    expect(t.notify).not.toHaveBeenCalled();
    for (const act of [() => t.actions.save(), () => t.actions.saveAs(), () => t.actions.closeProject()]) {
      t.notify.mockClear();
      await act();
      expect(t.notify.mock.calls).toEqual([['Still saving…']]);
    }
    expect(ends).toHaveLength(1);
    ends[0].ok();
    await t.actions.idle();
    expect(t.notify).toHaveBeenLastCalledWith('Saved');
    // Nothing to say when none runs.
    t.notify.mockClear();
    void t.actions.save();
    ends[1].ok();
    await t.actions.idle();
    expect(t.notify).not.toHaveBeenCalled();
  });

  test('Save pressed while something else runs says that nothing was saved', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.guard('Export failed', () => new Promise(() => {}))();
    for (const save of [() => t.actions.save(), () => t.actions.saveAs()]) {
      t.notify.mockClear();
      await save();
      expect(t.notify.mock.calls).toEqual([['Not saved: Cartogrim is still busy. Try again in a moment.']]);
    }
    expect(ends).toHaveLength(0);
    expect(t.actions.session!.dirty).toBe(true);
    // Another action refused then has nothing to do with saving.
    t.notify.mockClear();
    await t.actions.closeProject();
    expect(t.notify).not.toHaveBeenCalled();
  });

  test('Save pressed again during a save, after another change, saves once more; "Saved" waits for that', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    for (let i = 0; i < 5; i++) await t.actions.save();
    t.notify.mockClear();
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(2);
    expect(objectsIn(t, '/p.mapproject')).toBe(1);
    expect(t.notify).not.toHaveBeenCalled();
    ends[1].ok();
    await t.actions.idle();
    expect(ends).toHaveLength(2);
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
    expect(t.actions.session!.dirty).toBe(false);
    expect(t.notify.mock.calls).toEqual([['Saved']]);
    expect(await Autosaver.restore(t.p)).toBe(null);
  });

  test('the recovery copy keeps what a save leaves out, and goes once all is saved', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    const inCopy = async () => {
      const copy = await Autosaver.restore(t.p);
      return copy && { path: copy.path, objects: loadProjectArchive(copy.data).maps[0].doc!.objects.length };
    };
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    await t.actions.save();
    edit(t.host);
    await t.actions.autosaver.tick();
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(2);
    expect(await inCopy()).toEqual({ path: '/p.mapproject', objects: 3 });
    // Changed again: the copy made at the end is newer than the file, never older.
    edit(t.host);
    ends[1].ok();
    await t.actions.idle();
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
    expect(t.actions.session!.dirty).toBe(true);
    expect(await inCopy()).toEqual({ path: '/p.mapproject', objects: 4 });
    void t.actions.save();
    ends[2].ok();
    await t.actions.idle();
    expect(await inCopy()).toBe(null);
  });

  test('a second save is not begun without a change, after another refused action, or after a save that failed or was cancelled', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    // Nothing changed since.
    edit(t.host);
    void t.actions.save();
    await t.actions.save();
    ends[0].ok();
    await t.actions.idle();
    expect(ends).toHaveLength(1);
    // Refused, but not Save: nothing is begun, and nothing says "Saved" of work that isn't.
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    await t.actions.open();
    await t.actions.saveAs();
    t.notify.mockClear();
    ends[1].ok();
    await t.actions.idle();
    expect(ends).toHaveLength(2);
    expect(t.actions.session!.dirty).toBe(true);
    expect(t.notify).not.toHaveBeenCalled();
    // The first fails.
    void t.actions.save();
    await t.actions.save();
    t.notify.mockClear();
    ends[2].fail();
    await t.actions.idle();
    expect(ends).toHaveLength(3);
    expect(vi.mocked(dialogs.messageDialog).mock.calls).toEqual([['Could not save the project', 'The drive is gone.']]);
    // Its file window is cancelled.
    let cancel!: () => void;
    t.p.saveFile = () => new Promise((r) => (cancel = () => r(null)));
    void t.actions.saveAs();
    await t.actions.save();
    t.notify.mockClear();
    cancel();
    await t.actions.idle();
    expect(ends).toHaveLength(3);
    expect(t.notify).not.toHaveBeenCalled();
  });

  test('a second save that fails says why, not "Saved"', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    await t.actions.save();
    const over = t.actions.saveOver();
    t.notify.mockClear();
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    ends[1].fail();
    expect(await now(over)).toBe('stay');
    expect(t.notify).not.toHaveBeenCalled();
    expect(dialogs.messageDialog).toHaveBeenCalledTimes(1);
    expect(t.actions.session!.dirty).toBe(true);
  });

  test('closing waits for the second save too, and Close project goes on after it', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    await t.actions.save();
    const ready = t.actions.readyToClose();
    let open = true; // no moment in between without a running save
    const off = t.actions.onSessionChange(() => (open &&= t.actions.saving()));
    ends[0].ok();
    expect(await now(ready)).toBe('waiting');
    expect(t.actions.saving()).toBe(true);
    expect(open).toBe(true);
    off();
    ends[1].ok();
    expect(await now(ready)).toBe(true);
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
    expect(dialogs.askSave).not.toHaveBeenCalled();

    edit(t.host);
    answer('save');
    const closing = t.actions.closeProject();
    await now(closing);
    edit(t.host);
    await t.actions.save();
    ends[2].ok();
    await vi.advanceTimersByTimeAsync(0);
    ends[3].ok();
    await closing;
    expect(t.ui.shown).toBe(true);
    expect(objectsIn(t, '/p.mapproject')).toBe(4);
    expect(dialogs.askSave).toHaveBeenCalledTimes(1);
  });

  test('Save during a save finishes what is half done at the press; the second save finishes and takes nothing more', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    // Half drawn at the press: finished there, and in the second file.
    const finish = t.host.finishPending = vi.fn(() => { if (finish.mock.calls.length === 1) edit(t.host); });
    const typing = t.ui.landTyping = vi.fn();
    await t.actions.save();
    expect(finish).toHaveBeenCalledTimes(1);
    expect(t.host.doc.objects).toHaveLength(2);
    // Half done after it, as a drag in progress: in the map on the screen, but no change yet.
    t.host.doc.objects[0].pos = { x: 3, y: 3 };
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(2);
    ends[1].ok();
    await t.actions.idle();
    expect(finish).toHaveBeenCalledTimes(1);
    expect(typing).not.toHaveBeenCalled();
    const saved = loadProjectArchive(t.disk.get('/p.mapproject')!).maps[0].doc!.objects;
    expect(saved.map((o) => o.pos)).toEqual([{ x: 1, y: 1 }, { x: 1, y: 1 }]);
    expect(t.actions.session!.dirty).toBe(false);
    expect(t.notify).toHaveBeenLastCalledWith('Saved');
  });

  test('a change after the last press is not in the file, and nothing says "Saved"', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    edit(t.host);
    await t.actions.save();
    edit(t.host);
    t.notify.mockClear();
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    ends[1].ok();
    await t.actions.idle();
    expect(ends).toHaveLength(2);
    expect(objectsIn(t, '/p.mapproject')).toBe(2);
    expect(t.actions.session!.dirty).toBe(true);
    expect(t.notify).not.toHaveBeenCalled();
    // Undone, the project is as it was saved.
    t.host.history.undo();
    expect(t.actions.session!.dirty).toBe(false);
  });

  test('the last press counts, and what goes wrong at a press is said', async () => {
    const t = await openPrep(), ends = slowWrites(t);
    edit(t.host);
    void t.actions.save();
    for (let i = 0; i < 3; i++) {
      edit(t.host);
      await t.actions.save();
    }
    t.host.finishPending = () => { throw new Error('drawing'); };
    await t.actions.save();
    expect(vi.mocked(dialogs.messageDialog).mock.calls).toEqual([['Could not save the project', 'drawing']]);
    ends[0].ok();
    await vi.advanceTimersByTimeAsync(0);
    ends[1].ok();
    await t.actions.idle();
    expect(ends).toHaveLength(2);
    expect(objectsIn(t, '/p.mapproject')).toBe(4);
  });
});
