import { afterEach, expect, it, vi } from 'vitest';
import { Copies, holdWindow, openWindows, type Copy } from '../../../src/account/copies';
import { WebPlatform } from '../../../src/platform/web';
import { memoryStore } from './memoryStore';

const copy = (project: string, at: number, text = 'zip'): Copy => ({ project, name: `Höhle ${project}`, from: ['r1', 'r2'], revision: 'r3', at, file: new TextEncoder().encode(text) });
const alive = (...w: string[]) => async () => new Set(w);
afterEach(() => void vi.unstubAllGlobals());

it('gives back only copies of closed windows, the newest first', async () => {
  const store = memoryStore();
  await new Copies(store, 'acc', 'w1').opening().write(copy('p1', 1, 'one'));
  await new Copies(store, 'acc', 'w2').opening().write(copy('p1', 3, 'two'));
  await new Copies(store, 'acc', 'w3').opening().write(copy('p2', 2));
  const mine = new Copies(store, 'acc', 'w4', alive('w3', 'w4')), opening = mine.opening();
  await opening.write(copy('p3', 4));
  const left = await mine.left();
  expect(left).toEqual([{ ...copy('p3', 4), window: 'w4', opening: '1' }, { ...copy('p1', 3, 'two'), window: 'w2', opening: '1' }, { ...copy('p1', 1, 'one'), window: 'w1', opening: '1' }]);
  await mine.discard(left[1]);
  await opening.drop('p3');
  expect([(await mine.left()).map((c) => c.window), [...store.files.keys()]]).toEqual([['w1'], ['account:acc:copy:p1:w1:1', 'account:acc:copy:p2:w3:1']]);
});

it('writes one copy of a project for each time it is opened', async () => {
  const store = memoryStore(), mine = new Copies(store, 'acc', 'w1'), first = mine.opening(), second = mine.opening();
  await first.write(copy('p1', 1));
  await first.write(copy('p1', 2));
  await second.write(copy('p1', 3));
  await second.drop('p1');
  expect(await new Copies(store, 'acc', 'w2', alive()).left()).toEqual([{ ...copy('p1', 2), window: 'w1', opening: '1' }]);
});

it('keeps accounts apart', async () => {
  const store = memoryStore();
  await new Copies(store, 'a', 'w1').opening().write(copy('p1', 1));
  expect(await new Copies(store, 'b', 'w2', alive()).left()).toEqual([]);
});

it("passes over a copy that can't be read", async () => {
  const store = memoryStore();
  await new Copies(store, 'a', 'w1').opening().write(copy('p1', 1));
  store.files.set('account:a:copy:p2:w1:1', new Uint8Array([1, 2, 3]));
  expect((await new Copies(store, 'a', 'w2', alive()).left()).map((c) => c.project)).toEqual(['p1']);
});

it('knows the open windows by their locks', async () => {
  const held: string[] = [];
  vi.stubGlobal('navigator', { locks: {
    request: (name: string, f: () => Promise<void>) => { held.push(name); return f(); },
    query: async () => ({ held: [...held, 'other'].map((name) => ({ name })) }),
  } });
  const a = holdWindow(), b = holdWindow();
  expect([await openWindows(), a === b]).toEqual([new Set([a, b]), false]);
  vi.stubGlobal('navigator', {});
  expect([await openWindows(), holdWindow().length]).toEqual([new Set(), 36]);
});

it("rejects when the browser can't keep it", async () => {
  const full = new DOMException('full', 'QuotaExceededError');
  // At its end a transaction that found no room is only aborted: there is no error event.
  const tx = { error: full, objectStore: () => ({ put: () => setTimeout(() => (tx as unknown as IDBTransaction).onabort?.(new Event('abort'))) }) };
  vi.stubGlobal('indexedDB', { open: () => { const req = { result: { transaction: () => tx } }; setTimeout(() => (req as unknown as IDBOpenDBRequest).onsuccess?.(new Event('success'))); return req; } });
  await expect(new Copies(new WebPlatform(), 'a', 'w1').opening().write(copy('p1', 1))).rejects.toBe(full);
}, 1000);

it('tells when a window with a copy closes', async () => {
  const store = memoryStore(), free = new Map<string, () => void>(), asked: string[] = [];
  vi.stubGlobal('navigator', { locks: { request: (name: string, f: () => void) => { asked.push(name); return new Promise<void>((done) => free.set(name, () => { f(); done(); })); } } });
  await new Copies(store, 'acc', 'w1').opening().write(copy('p1', 1));
  await new Copies(store, 'acc', 'w1').opening().write(copy('p2', 1));
  await new Copies(store, 'acc', 'gone').opening().write(copy('p1', 1));
  const open = new Set(['w1', 'w4', 'without']), mine = new Copies(store, 'acc', 'w4', async () => open), call = vi.fn();
  await mine.whenOneCloses(call);
  await mine.whenOneCloses(call);
  expect([asked, call.mock.calls.length]).toEqual([['map-maker:w1'], 0]);
  open.delete('w1');
  free.get('map-maker:w1')!();
  await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
});
