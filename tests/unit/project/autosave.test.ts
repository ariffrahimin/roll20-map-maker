import { expect, test } from 'vitest';
import { AUTOSAVE_KEY, Autosaver } from '../../../src/project/autosave';
import type { Platform } from '../../../src/platform/types';

function memPlatform() {
  const store = new Map<string, Uint8Array>();
  const p = { appDataWrite: async (k: string, d: Uint8Array) => void store.set(k, d), appDataRead: async (k: string) => store.get(k) ?? null } as unknown as Platform;
  return { p, store };
}

test('tick writes only when dirty', async () => {
  const { p, store } = memPlatform();
  let dirty = false;
  const a = new Autosaver(p, () => new Uint8Array([1, 2, 3]), () => dirty);
  expect(await a.tick()).toBe(false);
  expect(store.has(AUTOSAVE_KEY)).toBe(false);
  dirty = true;
  expect(await a.tick()).toBe(true);
  expect(store.get(AUTOSAVE_KEY)).toEqual(new Uint8Array([1, 2, 3]));
});

test('tick does not rewrite an unchanged snapshot', async () => {
  const { p } = memPlatform();
  let n = 0;
  const a = new Autosaver(p, () => new Uint8Array([n]), () => true);
  expect(await a.tick()).toBe(true);
  expect(await a.tick()).toBe(false);
  n = 1;
  expect(await a.tick()).toBe(true);
});

test('restore returns the last write and clear removes it', async () => {
  const { p } = memPlatform();
  const a = new Autosaver(p, () => new Uint8Array([9]), () => true);
  expect(await Autosaver.restore(p)).toBe(null);
  await a.tick();
  expect(await Autosaver.restore(p)).toEqual(new Uint8Array([9]));
  await a.clear();
  expect(await Autosaver.restore(p)).toBe(null);
});
