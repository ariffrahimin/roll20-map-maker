import { beforeEach, expect, test, vi } from 'vitest';
import type { App } from '../../../src/app';
import { addObject } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc } from '../../../src/model/types';
import type { FileFilter, Platform } from '../../../src/platform/types';
import type { MapView } from '../../../src/render/viewport';
import { AUTOSAVE_KEY, Autosaver } from '../../../src/project/autosave';
import { PROJECT_FILTER, loadProjectArchive, saveProjectArchive } from '../../../src/project/projectArchive';
import { saveProject } from '../../../src/project/projectFile';
import { listRecent } from '../../../src/project/recent';
import type { EditorHost } from '../../../src/project/session';

vi.mock('../../../src/ui/dialogs', async (orig) => ({
  ...(await orig<typeof import('../../../src/ui/dialogs')>()),
  confirmDialog: vi.fn(async () => true),
  messageDialog: vi.fn(async () => {}),
  showNewMapDialog: vi.fn(async () => ({ name: 'First', width: 10, height: 8 })),
  showNewProjectDialog: vi.fn(async () => 'Prep'),
  showRenameDialog: vi.fn(async () => null),
}));
const dialogs = await import('../../../src/ui/dialogs');
const { createProjectActions } = await import('../../../src/ui/projectActions');

class FakeHost implements EditorHost {
  doc: MapDoc = createMap({});
  history = new History(this.doc);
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
    pickFolder: async () => null,
    listImages: async () => [],
    readFile: async () => new Uint8Array(),
    saveFile: async (name, data, filter) => {
      asked.push({ name, filter });
      const where = answers.shift() ?? null;
      if (where) disk.set(where, data);
      return where;
    },
    openFile: async () => (picked ? { name: picked.split('/').pop()!, data: disk.get(picked)!, path: picked } : null),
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
    guardClose: () => {},
    checkForUpdate: async () => null,
    relaunch: async () => {},
  };
  return { p, disk, store, writes, asked, answers, pick: (path: string | null) => (picked = path) };
}

function setup() {
  const plat = desktop();
  const host = new FakeHost();
  const cleared = vi.fn();
  const app = Object.assign(host, {
    clearCopy: cleared,
    platform: plat.p,
    library: { userAssets: () => new Map(), addEmbeddedIfReadable: async () => true },
  }) as unknown as App;
  const ui = { shown: false, showStart() { this.shown = true; }, hideStart() { this.shown = false; } };
  const actions = createProjectActions(app, ui);
  return { ...plat, host, app, ui, actions, cleared };
}

const named = (name: string) => createMap({ name, width: 4, height: 4 });
const projectBytes = (name: string, ...maps: string[]) =>
  saveProjectArchive({ name, maps: maps.map((m, i) => ({ id: `map0000${i}`, name: m, doc: named(m) })) }, new Map());
const edit = (host: FakeHost) => host.history.apply(addObject({ id: `o${Math.random()}`, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 }));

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

test('Open asks before dropping unsaved changes, and keeps them if declined', async () => {
  const t = setup();
  t.actions.startBlank();
  expect(t.actions.session!.dirty).toBe(false);
  edit(t.host);
  t.disk.set('/p.mapproject', projectBytes('Other', 'A'));
  t.pick('/p.mapproject');
  vi.mocked(dialogs.confirmDialog).mockResolvedValueOnce(false);
  await t.actions.open();
  expect(dialogs.confirmDialog).toHaveBeenCalledWith('Unsaved changes', 'This project has changes that are not saved. Continue and lose them?', 'Continue');
  expect(t.actions.session!.name).toBe('Untitled project');
  await t.actions.open();
  expect(t.actions.session!.name).toBe('Other');
});

test('New project asks for a name and a first map; Projects goes back to the start screen', async () => {
  const t = setup();
  const seen: (string | null)[] = [];
  t.actions.onSessionChange(() => seen.push(t.actions.session?.name ?? null));
  await t.actions.newProject();
  expect(t.actions.session!.name).toBe('Prep');
  expect(t.host.doc).toMatchObject({ name: 'First', width: 10, height: 8 });
  expect(t.ui.shown).toBe(false);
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

test('the copy is forgotten when the project changes, not when the map does', async () => {
  const { actions, cleared, pick, disk } = setup();
  disk.set('/a.mapproject', projectBytes('A', 'One', 'Two'));
  pick('/a.mapproject');
  await actions.open();
  expect(cleared).toHaveBeenCalledTimes(1);
  await actions.switchMap('map00001');
  await actions.newMap();
  expect(cleared).toHaveBeenCalledTimes(1);
  await actions.closeProject();
  expect(cleared).toHaveBeenCalledTimes(2);
  await actions.newProject();
  expect(cleared).toHaveBeenCalledTimes(3);
});
