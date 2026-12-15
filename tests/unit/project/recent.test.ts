import { expect, test } from 'vitest';
import { RECENT_KEY, forgetRecent, listRecent, rememberRecent } from '../../../src/project/recent';
import type { Platform } from '../../../src/platform/types';

function mem(remembersPaths = true) {
  const store = new Map<string, Uint8Array>();
  const p = {
    remembersPaths,
    appDataWrite: async (k: string, d: Uint8Array) => void store.set(k, d),
    appDataRead: async (k: string) => store.get(k) ?? null,
  } as unknown as Platform;
  return { p, store };
}
const e = (path: string, maps = 1) => ({ path, name: path, maps, editedAt: '2026-01-01T00:00:00.000Z' });

test('newest first, deduped by path, at most 10', async () => {
  const { p } = mem();
  for (let i = 0; i < 12; i++) await rememberRecent(p, e(`/p${i}`));
  await rememberRecent(p, e('/p5', 3));
  const list = await listRecent(p);
  expect(list).toHaveLength(10);
  expect(list[0]).toEqual(e('/p5', 3));
  expect(list.filter((x) => x.path === '/p5')).toHaveLength(1);
  expect(list[1].path).toBe('/p11');
});

test('forget removes', async () => {
  const { p } = mem();
  await rememberRecent(p, e('/a'));
  await rememberRecent(p, e('/b'));
  await forgetRecent(p, '/a');
  expect((await listRecent(p)).map((x) => x.path)).toEqual(['/b']);
});

test('a damaged recent.json reads as empty', async () => {
  const { p, store } = mem();
  store.set(RECENT_KEY, new TextEncoder().encode('{not json'));
  expect(await listRecent(p)).toEqual([]);
  store.set(RECENT_KEY, new TextEncoder().encode('{"a":1}'));
  expect(await listRecent(p)).toEqual([]);
  store.set(RECENT_KEY, new TextEncoder().encode(JSON.stringify([e('/ok'), { path: 1 }, null, { path: '/x', name: 'x', maps: 'no', editedAt: 't' }])));
  expect((await listRecent(p)).map((x) => x.path)).toEqual(['/ok']);
});

test('the web platform remembers nothing', async () => {
  const { p, store } = mem(false);
  await rememberRecent(p, e('/a'));
  await forgetRecent(p, '/a');
  expect(await listRecent(p)).toEqual([]);
  expect(store.size).toBe(0);
});
