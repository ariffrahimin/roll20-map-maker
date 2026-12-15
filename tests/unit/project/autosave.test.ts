import { expect, test } from 'vitest';
import { AUTOSAVE_KEY, AUTOSAVE_META_KEY, Autosaver, LEGACY_AUTOSAVE_KEY } from '../../../src/project/autosave';
import type { Platform } from '../../../src/platform/types';

function memPlatform() {
  const store = new Map<string, Uint8Array>();
  const p = { appDataWrite: async (k: string, d: Uint8Array) => void store.set(k, d), appDataRead: async (k: string) => store.get(k) ?? null } as unknown as Platform;
  return { p, store };
}
const text = (d: Uint8Array | undefined) => new TextDecoder().decode(d);

test('tick writes only when dirty', async () => {
  const { p, store } = memPlatform();
  let dirty = false;
  const a = new Autosaver(p, () => new Uint8Array([1, 2, 3]), () => dirty, () => null);
  expect(await a.tick()).toBe(false);
  expect(store.has(AUTOSAVE_KEY)).toBe(false);
  dirty = true;
  expect(await a.tick()).toBe(true);
  expect(store.get(AUTOSAVE_KEY)).toEqual(new Uint8Array([1, 2, 3]));
});

test('tick writes the project and its path', async () => {
  const { p, store } = memPlatform();
  const a = new Autosaver(p, () => new Uint8Array([1]), () => true, () => '/maps/a.mapproject');
  await a.tick();
  expect(store.get(AUTOSAVE_KEY)).toEqual(new Uint8Array([1]));
  expect(JSON.parse(text(store.get(AUTOSAVE_META_KEY)))).toEqual({ path: '/maps/a.mapproject' });
  expect(await Autosaver.restore(p)).toEqual({ data: new Uint8Array([1]), path: '/maps/a.mapproject', legacy: false });
});

test('tick does not rewrite an unchanged snapshot', async () => {
  const { p } = memPlatform();
  let n = 0;
  const a = new Autosaver(p, () => new Uint8Array([n]), () => true, () => null);
  expect(await a.tick()).toBe(true);
  expect(await a.tick()).toBe(false);
  n = 1;
  expect(await a.tick()).toBe(true);
});

test('a changed path alone is written again', async () => {
  const { p } = memPlatform();
  let path: string | null = null;
  const a = new Autosaver(p, () => new Uint8Array([1]), () => true, () => path);
  expect(await a.tick()).toBe(true);
  path = '/x';
  expect(await a.tick()).toBe(true);
  expect((await Autosaver.restore(p))?.path).toBe('/x');
});

test('a leftover single-map autosave is offered as a project', async () => {
  const { p, store } = memPlatform();
  store.set(LEGACY_AUTOSAVE_KEY, new Uint8Array([5, 6]));
  expect(await Autosaver.restore(p)).toEqual({ data: new Uint8Array([5, 6]), path: null, legacy: true });
});

test('restore prefers the project autosave and tolerates a bad path file', async () => {
  const { p, store } = memPlatform();
  store.set(LEGACY_AUTOSAVE_KEY, new Uint8Array([5]));
  store.set(AUTOSAVE_KEY, new Uint8Array([7]));
  store.set(AUTOSAVE_META_KEY, new TextEncoder().encode('garbage'));
  expect(await Autosaver.restore(p)).toEqual({ data: new Uint8Array([7]), path: null, legacy: false });
});

test('clear removes the project, its path and the legacy autosave', async () => {
  const { p, store } = memPlatform();
  store.set(LEGACY_AUTOSAVE_KEY, new Uint8Array([5]));
  const a = new Autosaver(p, () => new Uint8Array([9]), () => true, () => '/p');
  expect(await Autosaver.restore(p)).not.toBe(null);
  await a.tick();
  await a.clear();
  expect(await Autosaver.restore(p)).toBe(null);
  expect(text(store.get(AUTOSAVE_META_KEY))).toBe('');
  expect(await a.tick()).toBe(true);
});
