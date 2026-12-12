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
  writeFile: async (p: string, d: Uint8Array, o?: { baseDir?: number }) => void files.set(o?.baseDir ? `appdata:${p}` : p, d),
  exists: async (p: string, o?: { baseDir?: number }) => files.has(o?.baseDir ? `appdata:${p}` : p),
  mkdir: async () => {},
}));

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

test('saveFile writes to the chosen path, or returns null when cancelled', async () => {
  const p = new TauriPlatform();
  dialog.save.mockResolvedValueOnce(null);
  expect(await p.saveFile('a.uvtt', new Uint8Array([1]), { name: 'UVTT', extensions: ['uvtt'] })).toBe(null);
  dialog.save.mockResolvedValueOnce('/tmp/out.uvtt');
  expect(await p.saveFile('a.uvtt', new Uint8Array([1, 2]), { name: 'UVTT', extensions: ['uvtt'] })).toBe('/tmp/out.uvtt');
  expect(files.get('/tmp/out.uvtt')).toEqual(new Uint8Array([1, 2]));
  expect(dialog.save).toHaveBeenLastCalledWith({ defaultPath: 'a.uvtt', filters: [{ name: 'UVTT', extensions: ['uvtt'] }] });
});

test('openFile reads the chosen file', async () => {
  files.set('/maps/inn.battlemap', new Uint8Array([7]));
  dialog.open.mockResolvedValueOnce('/maps/inn.battlemap');
  expect(await new TauriPlatform().openFile({ name: 'Map', extensions: ['battlemap'] })).toEqual({ name: 'inn.battlemap', data: new Uint8Array([7]) });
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
