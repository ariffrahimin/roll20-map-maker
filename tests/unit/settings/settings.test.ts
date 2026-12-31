import { expect, test } from 'vitest';
import { FIRST_SETTINGS, SETTINGS_KEY, openSettings, type Settings } from '../../../src/settings/settings';

function disk(initial?: string) {
  let data: Uint8Array | null = initial === undefined ? null : new TextEncoder().encode(initial);
  const d = {
    isMac: false, writes: 0, writing: 0, overlapped: false, fail: false,
    appDataRead: async (k: string) => (k === SETTINGS_KEY ? data : null),
    appDataWrite: async (_k: string, bytes: Uint8Array) => {
      d.writes++;
      if (d.writing++) d.overlapped = true;
      // Each write is quicker than the one before: were they to overlap, the first would land last.
      await new Promise((res) => setTimeout(res, Math.max(0, 12 - d.writes)));
      d.writing--;
      if (d.fail) throw new Error('disk full');
      data = bytes;
    },
    saved: () => JSON.parse(new TextDecoder().decode(data!)),
  };
  return d;
}

test('a missing, damaged or unreadable file gives the first settings', async () => {
  for (const raw of [undefined, '', 'not json', '[1,2]', 'null', '3']) expect((await openSettings(disk(raw))).get()).toEqual(FIRST_SETTINGS);
  const broken = { ...disk(), appDataRead: async () => { throw new Error('disk'); } };
  expect((await openSettings(broken)).get()).toEqual(FIRST_SETTINGS);
});

test('the first settings are what the app did before it had settings, and a sharp map', () => {
  expect(FIRST_SETTINGS).toEqual({
    theme: 'system', textSize: 'normal', sharpMap: true, recoveryMinutes: 1, checkUpdates: true, gridAtStart: true, floorGuide: true, snap: true, allFloors: true,
    wheelSpeed: 'normal', wheelReversed: false, exportKind: 'uvtt', exportPpg: 70, exportFormat: 'png', keys: {},
  });
});

test('each bad value falls back alone', async () => {
  const s = await openSettings(disk('{"theme":"dark","recoveryMinutes":7,"snap":"no","exportPpg":71,"wheelSpeed":"fast","keys":{"rotate":["q"],"x":1}}'));
  expect(s.get()).toEqual({ ...FIRST_SETTINGS, theme: 'dark', wheelSpeed: 'fast', keys: { rotate: ['q'] } });
});

test('the sharp map is read, saved, and on unless it was turned off', async () => {
  expect((await openSettings(disk('{"sharpMap":false}'))).get().sharpMap).toBe(false);
  for (const bad of ['"no"', '0', 'null']) expect((await openSettings(disk(`{"sharpMap":${bad}}`))).get().sharpMap).toBe(true);
  const d = disk(), s = await openSettings(d);
  await s.set({ sharpMap: false });
  expect(d.saved()).toEqual({ sharpMap: false });
});

test('whether a house goes with all its floors is remembered', async () => {
  const d = disk(), s = await openSettings(d);
  expect(s.get().allFloors).toBe(true);
  await s.set({ allFloors: false });
  expect(d.saved()).toEqual({ allFloors: false });
  expect((await openSettings(d)).get().allFloors).toBe(false);
});

test('only what differs is written, and unknown keys stay', async () => {
  const d = disk('{"other":1}'), s = await openSettings(d);
  await s.set({ snap: false, keys: { flip: ['k'] } });
  expect(d.saved()).toEqual({ other: 1, snap: false, keys: { flip: ['k'] } });
  expect((await openSettings(d)).get()).toEqual({ ...FIRST_SETTINGS, snap: false, keys: { flip: ['k'] } });
  await s.set({ snap: true, keys: {} });
  expect(d.saved()).toEqual({ other: 1 });
});

test('ten quick changes end with the last values on disk', async () => {
  const d = disk(), s = await openSettings(d);
  const all = Array.from({ length: 10 }, (_, i) => s.set({ recoveryMinutes: i % 2 ? 10 : 5, wheelReversed: i % 2 === 0 }));
  expect(await Promise.all(all)).toEqual(Array(10).fill(true));
  expect(d.overlapped).toBe(false);
  expect(d.saved()).toEqual({ recoveryMinutes: 10 });
});

test('a failed write keeps the change and says so; the next one writes both', async () => {
  const d = disk(), s = await openSettings(d);
  d.fail = true;
  expect(await s.set({ snap: false })).toBe(false);
  expect(s.get().snap).toBe(false);
  // Choosing the same value again doesn't pretend it was saved.
  expect(await s.set({ snap: false })).toBe(false);
  d.fail = false;
  expect(await s.set({ textSize: 'large' })).toBe(true);
  expect(d.saved()).toEqual({ snap: false, textSize: 'large' });
});

test('a change is told once, with what changed; the same value tells nobody', async () => {
  const s = await openSettings(disk());
  const heard: (keyof Settings)[][] = [];
  const stop = s.onChange((now, changed) => {
    expect(now).toBe(s.get());
    heard.push([...changed]);
  });
  await s.set({ theme: 'dark', snap: true });
  await s.set({ theme: 'dark', keys: {} });
  await s.set({ keys: { flip: ['k'] } });
  stop();
  await s.set({ snap: false });
  expect(heard).toEqual([['theme'], ['keys']]);
});
