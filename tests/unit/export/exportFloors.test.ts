import { expect, test } from 'vitest';
import { differentNames, saveFloors } from '../../../src/export/exportFloors';

const file = (name: string) => ({ name, data: new Uint8Array([1]) });

test('names that a computer takes for one get a number', () => {
  expect(differentNames(['Inn.uvtt', 'inn.uvtt', 'In_n.uvtt'])).toEqual(['Inn.uvtt', 'inn 2.uvtt', 'In_n.uvtt']);
  expect(differentNames(['Inn (GM only).png', 'Inn.png', 'Inn (GM only).png', 'Inn (GM only) 2.png'])).toEqual(['Inn (GM only).png', 'Inn.png', 'Inn (GM only) 2.png', 'Inn (GM only) 2 2.png']);
  // The same letters, once with the accent as a sign of its own: a Mac takes them for one.
  expect(differentNames(['Caf\u00e9.uvtt', 'Cafe\u0301.uvtt'])[1]).toBe('Cafe\u0301 2.uvtt');
});

test('they are written one after the other, up to the first that fails', async () => {
  const tried: string[] = [], folder = { label: 'Maps', has: async () => false, write: async (name: string) => {
    tried.push(name);
    if (name === 'b') throw 'The disk is full.';
  } };
  expect(await saveFloors(folder, ['a', 'b', 'c', 'd'].map(file))).toEqual({ saved: ['a'], failed: { name: 'b', why: 'The disk is full.' } });
  expect(tried).toEqual(['a', 'b']);
  expect(await saveFloors(folder, ['a', 'c'].map(file))).toEqual({ saved: ['a', 'c'], failed: null });
  expect((await saveFloors({ ...folder, write: async () => { throw new Error('No room.'); } }, [file('a')])).failed!.why).toBe('No room.');
});
