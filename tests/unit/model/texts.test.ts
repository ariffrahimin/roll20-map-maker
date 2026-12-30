import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { isOpen, refusal, rowById } from '../../../src/model/layers';
import { cutText, nextNumbers, notesOf, rowSummary, textRow } from '../../../src/model/texts';
import { name, note } from './items';

const withNotes = (...numbers: number[]) => ({ ...createMap({ width: 4, height: 4 }), notes: { items: numbers.map((n) => note(`n${n}`, 1, 1, { number: n })) } });

test('a new note has the highest number and one more; past 999 the lowest free ones', () => {
  expect(nextNumbers(createMap({ width: 1, height: 1 }), 1)).toEqual([1]);
  expect(nextNumbers(withNotes(1, 2, 7), 2)).toEqual([8, 9]);
  expect(nextNumbers(withNotes(999, 3), 2)).toEqual([1, 2]);
  expect(nextNumbers(withNotes(998, 1), 3)).toEqual([999, 2, 3]);
});

test('more notes than numbers still get one each', () => {
  const doc = withNotes(...Array.from({ length: 999 }, (_, i) => i + 1));
  expect(nextNumbers(doc, 2)).toEqual([1000, 1001]);
});

test('a text is cut between letters, never within one', () => {
  expect(cutText('👑'.repeat(130), 120)).toBe('👑'.repeat(120));
  expect(cutText('short', 120)).toBe('short');
  // A letter made of several signs, such as a family, stays whole or goes.
  expect(cutText('a👨‍👩‍👧', 1)).toBe('a');
});

test('the two lists stand where a layer is asked for', () => {
  const doc = createMap({ width: 4, height: 4 });
  expect(textRow(doc, 'names')).toEqual({ id: 'text:names', name: 'Names' });
  expect(isOpen(textRow(doc, 'notes'))).toBe(true);
  doc.notes = { locked: true, items: [] };
  expect(isOpen(textRow(doc, 'notes'))).toBe(false);
  expect(refusal(textRow(doc, 'notes'))).toEqual({ notice: 'Notes is locked', blocked: 'text:notes' });
  doc.names = { hidden: true, items: [] };
  expect(refusal(textRow(doc, 'names'))).toEqual({ notice: 'Names is hidden', blocked: 'text:names' });
  expect(rowById(doc, 'text:notes')?.name).toBe('Notes');
  expect(rowById(doc, 'walls')?.name).toBe('Walls');
  expect(rowById(doc, 'gone')).toBeUndefined();
  expect(notesOf(createMap({ width: 1, height: 1 }))).toEqual([]);
});

test('a row of the Layers panel says how many there are', () => {
  const doc = createMap({}), notes = Array.from({ length: 7 }, (_, i) => note(`n${i}`, 1, 1, { number: i + 1 }));
  doc.notes = { items: notes };
  doc.names = { items: [name('a', 1, 1)] };
  expect([rowSummary(doc, 'notes'), rowSummary(doc, 'names')]).toEqual(['Only for the GM · 7 notes', '1 name']);
  doc.notes = { items: notes.slice(0, 1) };
  doc.names = { items: [1, 2, 3, 4, 5].map((n) => name(`${n}`, n, 1)) };
  expect([rowSummary(doc, 'notes'), rowSummary(doc, 'names')]).toEqual(['Only for the GM · 1 note', '5 names']);
  doc.notes.hidden = doc.names.hidden = true;
  expect([rowSummary(doc, 'notes'), rowSummary(doc, 'names')]).toEqual(['Hidden · left out of export', 'Hidden · left out of export']);
  expect(rowSummary({ ...doc, names: { locked: true, items: [] } }, 'names')).toBe('Empty');
});
