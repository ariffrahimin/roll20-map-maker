import { beforeEach, expect, test, vi } from 'vitest';

const fsTree: Record<string, { name: string; isDirectory: boolean; isFile: boolean; isSymlink: boolean }[]> = {};
const files = new Map<string, Uint8Array>();
const dialog = { open: vi.fn(), save: vi.fn() };

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: (...a: unknown[]) => dialog.open(...a), save: (...a: unknown[]) => dialog.save(...a) }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 14 },
  readDir: async (p: string) => fsTree[p] ?? [],
  readFile: async (p: string, o?: { baseDir?: number }) => {
    const k = o?.baseDir ? `appdata:${p}` : p;
    if (!files.has(k)) throw new Error('not found');
    return files.get(k)!;
  },
  exists: async (p: string, o?: { baseDir?: number }) => files.has(o?.baseDir ? `appdata:${p}` : p),
}));

/** The app's own two write commands, as src-tauri/src/lib.rs reads them: raw bytes, and the place in a header. */
const invoke = vi.fn(async (cmd: string, data: Uint8Array, o: { headers: Record<string, string> }) => {
  if (cmd === 'save_file') files.set(decodeURIComponent(o.headers.path), data);
  else if (cmd === 'save_app_data') files.set(`appdata:${decodeURIComponent(o.headers.key)}`, data);
  else throw new Error(`unknown command ${cmd}`);
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: Parameters<typeof invoke>) => invoke(...a) }));

const plugin = { version: '9.9.9', body: 'New', download: vi.fn(), install: vi.fn() };
const checkArgs = vi.fn();
vi.mock('@tauri-apps/plugin-updater', () => ({ check: async (o: unknown) => { checkArgs(o); return plugin; } }));

const openUrl = vi.fn(async (_url: string) => {});
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: (url: string) => openUrl(url) }));

let closeHandler: ((e: { preventDefault: () => void }) => Promise<void>) | null = null;
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async (h: typeof closeHandler) => { closeHandler = h; return () => {}; } }),
}));

const { TauriPlatform } = await import('../../../src/platform/tauri');
const entry = (name: string, dir = false) => ({ name, isDirectory: dir, isFile: !dir, isSymlink: false });

beforeEach(() => {
  for (const k of Object.keys(fsTree)) delete fsTree[k];
  files.clear();
  dialog.open.mockReset();
  dialog.save.mockReset();
  invoke.mockClear();
});

test('listImages walks subfolders and keeps only images', async () => {
  fsTree['/art'] = [entry('a.PNG'), entry('notes.txt'), entry('trees', true)];
  fsTree['/art/trees'] = [entry('oak.webp'), entry('pine.jpeg'), entry('old', true)];
  fsTree['/art/trees/old'] = [entry('stump.jpg'), entry('x.gif')];
  const out = await new TauriPlatform().listImages({ id: '/art', label: 'art' });
  expect(out).toEqual([
    { path: '/art/a.PNG', group: '', name: 'a.PNG' },
    { path: '/art/trees/oak.webp', group: 'trees', name: 'oak.webp' },
    { path: '/art/trees/pine.jpeg', group: 'trees', name: 'pine.jpeg' },
    { path: '/art/trees/old/stump.jpg', group: 'trees/old', name: 'stump.jpg' },
  ]);
});

test('listImages uses backslashes for Windows folders', async () => {
  fsTree['C:\\Art'] = [entry('sub', true)];
  fsTree['C:\\Art\\sub'] = [entry('a.png')];
  const out = await new TauriPlatform().listImages({ id: 'C:\\Art', label: 'Art' });
  expect(out).toEqual([{ path: 'C:\\Art\\sub\\a.png', group: 'sub', name: 'a.png' }]);
});

test('pickFolder returns null when cancelled and a ref when chosen', async () => {
  const p = new TauriPlatform();
  dialog.open.mockResolvedValueOnce(null);
  expect(await p.pickFolder()).toBe(null);
  dialog.open.mockResolvedValueOnce('/Users/me/Maps/Forest Pack');
  expect(await p.pickFolder()).toEqual({ id: '/Users/me/Maps/Forest Pack', label: 'Forest Pack' });
  expect(dialog.open).toHaveBeenLastCalledWith(expect.objectContaining({ directory: true, recursive: true }));
});

test('pickOutputFolder asks for a folder and writes into it, with its own separator', async () => {
  const p = new TauriPlatform();
  dialog.open.mockResolvedValueOnce(null);
  expect(await p.pickOutputFolder()).toBe(null);
  expect(dialog.open).toHaveBeenLastCalledWith({ directory: true, multiple: false, recursive: true, title: 'Choose a folder for the maps' });
  for (const [picked, label, path] of [['/Users/me/My Maps', 'My Maps', '/Users/me/My Maps/Inn.uvtt'], ['C:\\Maps\\Inn', 'Inn', 'C:\\Maps\\Inn\\Inn.uvtt'], ['D:\\', 'D:', 'D:\\Inn.uvtt']]) {
    dialog.open.mockResolvedValueOnce(picked);
    const folder = (await p.pickOutputFolder())!;
    expect(folder.label).toBe(label);
    expect(await folder.has('Inn.uvtt')).toBe(false);
    await folder.write('Inn.uvtt', new Uint8Array([4]));
    expect(files.get(path)).toEqual(new Uint8Array([4]));
    expect(await folder.has('Inn.uvtt')).toBe(true);
  }
});

test('saveFile writes to the chosen path, or returns null when cancelled', async () => {
  const p = new TauriPlatform();
  dialog.save.mockResolvedValueOnce(null);
  expect(await p.saveFile('a.uvtt', new Uint8Array([1]), { name: 'UVTT', extensions: ['uvtt'] })).toBe(null);
  dialog.save.mockResolvedValueOnce('/tmp/out.uvtt');
  expect(await p.saveFile('a.uvtt', new Uint8Array([1, 2]), { name: 'UVTT', extensions: ['uvtt'] })).toBe('/tmp/out.uvtt');
  expect(files.get('/tmp/out.uvtt')).toEqual(new Uint8Array([1, 2]));
  expect(dialog.save).toHaveBeenLastCalledWith({ defaultPath: 'a.uvtt', filters: [{ name: 'UVTT', extensions: ['uvtt'] }] });
});

test('saveFile says when a place is chosen, before it writes, and not when cancelled', async () => {
  const p = new TauriPlatform(), chosen = vi.fn(() => expect(invoke).not.toHaveBeenCalled());
  dialog.save.mockResolvedValueOnce(null);
  await p.saveFile('a', new Uint8Array([1]), { name: 'Map', extensions: ['mapproject'] }, chosen);
  expect(chosen).not.toHaveBeenCalled();
  dialog.save.mockResolvedValueOnce('/maps/a.mapproject');
  await p.saveFile('a', new Uint8Array([1]), { name: 'Map', extensions: ['mapproject'] }, chosen);
  expect(chosen).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('openFile reads the chosen file', async () => {
  files.set('/maps/inn.battlemap', new Uint8Array([7]));
  dialog.open.mockResolvedValueOnce('/maps/inn.battlemap');
  expect(await new TauriPlatform().openFile({ name: 'Map', extensions: ['battlemap'] })).toEqual({ name: 'inn.battlemap', data: new Uint8Array([7]), path: '/maps/inn.battlemap' });
});

test('openFiles reads each chosen file; one that can’t be read doesn’t keep the others from being read', async () => {
  const p = new TauriPlatform(), filter = { name: 'Saved room', extensions: ['maproom'] };
  files.set('/rooms/Inn.maproom', new Uint8Array([1]));
  files.set('C:\\rooms\\Mill.maproom', new Uint8Array([2]));
  dialog.open.mockResolvedValueOnce(['/rooms/Inn.maproom', '/rooms/held.maproom', 'C:\\rooms\\Mill.maproom']);
  expect(await p.openFiles(filter)).toEqual([{ name: 'Inn.maproom', data: new Uint8Array([1]) }, { name: 'held.maproom', data: null }, { name: 'Mill.maproom', data: new Uint8Array([2]) }]);
  expect(dialog.open).toHaveBeenLastCalledWith({ directory: false, multiple: true, filters: [filter] });
  dialog.open.mockResolvedValueOnce(null);
  expect(await p.openFiles(filter)).toEqual([]);
});

test('app data round-trips and is null when absent', async () => {
  const p = new TauriPlatform();
  expect(await p.appDataRead('folders.json')).toBe(null);
  await p.appDataWrite('folders.json', new Uint8Array([3]));
  expect(await p.appDataRead('folders.json')).toEqual(new Uint8Array([3]));
});

test('closing the window with unsaved changes asks first, and stays open if the user says no', async () => {
  const p = new TauriPlatform();
  let dirty = true;
  const confirm = vi.fn(async () => false);
  p.guardClose(() => dirty, confirm);
  await vi.waitFor(() => expect(closeHandler).not.toBeNull());
  const ev = () => ({ preventDefault: vi.fn() });

  const e1 = ev();
  await closeHandler!(e1);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(e1.preventDefault).toHaveBeenCalled();

  confirm.mockResolvedValueOnce(true);
  const e2 = ev();
  await closeHandler!(e2);
  expect(e2.preventDefault).not.toHaveBeenCalled();

  dirty = false;
  const e3 = ev();
  await closeHandler!(e3);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(e3.preventDefault).not.toHaveBeenCalled();
});

test('openFile returns the path', async () => {
  files.set('/maps/a.mapproject', new Uint8Array([1]));
  dialog.open.mockResolvedValueOnce('/maps/a.mapproject');
  const f = await new TauriPlatform().openFile({ name: 'Map', extensions: ['mapproject'] });
  expect(f?.path).toBe('/maps/a.mapproject');
  dialog.open.mockResolvedValueOnce(null);
  expect(await new TauriPlatform().openFile({ name: 'Map', extensions: ['mapproject'] })).toBe(null);
});

test('writeFile writes without asking', async () => {
  const p = new TauriPlatform();
  expect(p.remembersPaths).toBe(true);
  await p.writeFile('/maps/b.mapproject', new Uint8Array([4, 5]));
  expect(files.get('/maps/b.mapproject')).toEqual(new Uint8Array([4, 5]));
  expect(dialog.save).not.toHaveBeenCalled();
});

test('fileExists', async () => {
  files.set('/maps/c.mapproject', new Uint8Array([1]));
  const p = new TauriPlatform();
  expect(await p.fileExists('/maps/c.mapproject')).toBe(true);
  expect(await p.fileExists('/maps/none.mapproject')).toBe(false);
});

test('fileExists is false when the path is refused', async () => {
  const fs = await import('@tauri-apps/plugin-fs');
  const spy = vi.spyOn(fs, 'exists').mockRejectedValueOnce(new Error('forbidden path'));
  expect(await new TauriPlatform().fileExists('/secret')).toBe(false);
  spy.mockRestore();
});

test('openPath reads a known path', async () => {
  files.set('/maps/d.mapproject', new Uint8Array([9]));
  expect(await new TauriPlatform().openPath('/maps/d.mapproject')).toEqual({ name: 'd.mapproject', data: new Uint8Array([9]), path: '/maps/d.mapproject' });
});

const ODD = '/maps/Café 100% & more/a b.mapproject';
const ODD_SENT = '%2Fmaps%2FCaf%C3%A9%20100%25%20%26%20more%2Fa%20b.mapproject';

test('the three ways to write send the bytes as they are, with the place in a header', async () => {
  const p = new TauriPlatform();
  const data = new Uint8Array([0, 255, 7]);
  await p.writeFile(ODD, data);
  expect(invoke.mock.calls).toEqual([['save_file', data, { headers: { path: ODD_SENT } }]]);
  expect(invoke.mock.calls[0][1]).toBe(data); // not a plain list of numbers, which is many times larger

  invoke.mockClear();
  dialog.save.mockResolvedValueOnce(ODD);
  expect(await p.saveFile('a.mapproject', data, { name: 'Map', extensions: ['mapproject'] })).toBe(ODD);
  expect(invoke.mock.calls).toEqual([['save_file', data, { headers: { path: ODD_SENT } }]]);

  invoke.mockClear();
  await p.appDataWrite('autosave.mapproject', data);
  expect(invoke.mock.calls).toEqual([['save_app_data', data, { headers: { key: 'autosave.mapproject' } }]]);
});

test('a failed write reaches whoever asked, in the words of the desktop part', async () => {
  const p = new TauriPlatform();
  invoke.mockRejectedValueOnce('The disk is full.');
  await expect(p.writeFile('/maps/a.mapproject', new Uint8Array([1]))).rejects.toBe('The disk is full.');
  dialog.save.mockResolvedValueOnce('/maps/a.mapproject');
  invoke.mockRejectedValueOnce('The disk is full.');
  await expect(p.saveFile('a', new Uint8Array([1]), { name: 'Map', extensions: ['mapproject'] })).rejects.toBe('The disk is full.');
  invoke.mockRejectedValueOnce('The disk is full.');
  await expect(p.appDataWrite('a.json', new Uint8Array([1]))).rejects.toBe('The disk is full.');
});

test('writes to one place happen in the order asked, also after one fails; other places do not wait', async () => {
  const p = new TauriPlatform();
  let fail!: (why: string) => void;
  invoke.mockImplementationOnce(() => new Promise((_, no) => (fail = no)));
  // A recovery copy is still being written when a save clears it: the old copy must not land last.
  const copy = p.appDataWrite('autosave.mapproject', new Uint8Array([1]));
  const clear = p.appDataWrite('autosave.mapproject', new Uint8Array());
  await p.writeFile('/maps/a.mapproject', new Uint8Array([2]));
  expect(invoke.mock.calls.map((c) => c[0])).toEqual(['save_app_data', 'save_file']);
  fail('no');
  await expect(copy).rejects.toBe('no');
  await clear;
  expect(files.get('appdata:autosave.mapproject')).toEqual(new Uint8Array());
});

test('asked to close again while the question is open, the window stays and asks nothing more', async () => {
  const ask = vi.fn<() => Promise<boolean>>();
  new TauriPlatform().guardClose(() => true, ask);
  const request = () => {
    const e = { preventDefault: vi.fn() };
    return { e, done: closeHandler!(e) };
  };
  let answer!: (close: boolean) => void;
  ask.mockImplementationOnce(() => new Promise((yes) => (answer = yes)));
  const first = request();
  const again = request(); // Cmd+Q held down, or pressed twice
  await again.done;
  expect(again.e.preventDefault).toHaveBeenCalled();
  expect(ask).toHaveBeenCalledTimes(1);
  answer(false);
  await first.done;
  expect(first.e.preventDefault).toHaveBeenCalled();
  // After Cancel, the next request asks anew.
  ask.mockResolvedValueOnce(true);
  const later = request();
  await later.done;
  expect(ask).toHaveBeenCalledTimes(2);
  expect(later.e.preventDefault).not.toHaveBeenCalled();
});

test('when asking fails the window stays, and the next request asks again', async () => {
  const ask = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(true);
  new TauriPlatform().guardClose(() => true, ask);
  // A handler that throws leaves the window open (onCloseRequested in @tauri-apps/api).
  await expect(closeHandler!({ preventDefault: vi.fn() })).rejects.toThrow('no');
  const again = { preventDefault: vi.fn() };
  await closeHandler!(again);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(again.preventDefault).not.toHaveBeenCalled();
});

test('an address that takes the question and says nothing is given up, so that the next one is asked', async () => {
  await new TauriPlatform().checkForUpdate();
  expect(checkArgs).toHaveBeenLastCalledWith({ timeout: 30_000 });
});

test('an update downloads and installs in two steps', async () => {
  const u = (await new TauriPlatform().checkForUpdate())!, progress = vi.fn();
  expect(u).toMatchObject({ version: '9.9.9', notes: 'New' });
  plugin.download.mockImplementationOnce(async (on: (e: unknown) => void) => {
    on({ event: 'Started', data: { contentLength: 10 } });
    on({ event: 'Progress', data: { chunkLength: 5 } });
    on({ event: 'Finished' });
  });
  await u.download(progress);
  expect(progress.mock.calls).toEqual([[0], [0.5]]);
  expect(plugin.install).not.toHaveBeenCalled();
  await u.install();
  expect(plugin.install).toHaveBeenCalledTimes(1);
});

test('the app lists and deletes its own files through its own commands', async () => {
  const p = new TauriPlatform();
  invoke.mockImplementationOnce((async () => ['room-a.battlemap']) as never);
  expect(await p.appDataList('room-')).toEqual(['room-a.battlemap']);
  expect(invoke.mock.lastCall).toEqual(['list_app_data', { prefix: 'room-' }]);
  invoke.mockImplementationOnce((async () => undefined) as never);
  await p.appDataDelete('room-a.battlemap');
  expect(invoke.mock.lastCall).toEqual(['delete_app_data', { key: 'room-a.battlemap' }]);
  invoke.mockImplementationOnce((() => Promise.reject('Another program is using this file.')) as never);
  await expect(p.appDataDelete('room-a.battlemap')).rejects.toBe('Another program is using this file.');
});

test('a file is deleted after the write to it that is still going on', async () => {
  const p = new TauriPlatform(), order: string[] = [];
  let done = () => {};
  invoke.mockImplementationOnce((async () => { await new Promise<void>((r) => (done = r)); order.push('written'); }) as never);
  const write = p.appDataWrite('room-a.battlemap', new Uint8Array([1]));
  invoke.mockImplementationOnce((async () => { order.push('deleted'); }) as never);
  const del = p.appDataDelete('room-a.battlemap');
  await Promise.resolve();
  done();
  await Promise.all([write, del]);
  expect(order).toEqual(['written', 'deleted']);
});

test('a web page opens in the browser of the system; a failure is told', async () => {
  const p = new TauriPlatform();
  await p.openWeb('https://map-maker-site.pages.dev/guide/');
  expect(openUrl.mock.calls).toEqual([['https://map-maker-site.pages.dev/guide/']]);
  openUrl.mockRejectedValueOnce('no browser');
  await expect(p.openWeb('https://map-maker-site.pages.dev/guide/')).rejects.toBe('no browser');
});
