import { describe, expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import type { Command } from '../../../src/model/history';
import { addTexts, deleteTexts, setNoteNumber, setTextFlag, updateName, updateNote } from '../../../src/model/textCommands';
import type { MapDoc } from '../../../src/model/types';
import { name, note, snapshot } from './items';

function map(): MapDoc {
  const doc = createMap({ width: 8, height: 8 });
  doc.names = { items: [name('a', 1, 1), name('b', 2, 2, { text: 'Smithy' })] };
  doc.notes = { items: [note('n5', 1, 1, { number: 5 }), note('n2', 3, 3, { number: 2 }), note('n7', 4, 4, { number: 7 })] };
  return doc;
}

/** Does it, checks what `then` says, takes it back, and does it again. */
function both(doc: MapDoc, c: Command, then: () => void): void {
  const before = snapshot(doc);
  c.do(doc);
  then();
  const after = snapshot(doc);
  c.undo(doc);
  expect(snapshot(doc)).toEqual(before);
  c.do(doc);
  expect(snapshot(doc)).toEqual(after);
}

describe('each step, there and back', () => {
  test('adding', () => {
    const doc = createMap({ width: 8, height: 8 });
    both(doc, addTexts([name('a', 1, 1)], [note('n', 2, 2)]), () => {
      expect(doc.names!.items.map((x) => x.id)).toEqual(['a']);
      expect(doc.notes!.items.map((x) => x.id)).toEqual(['n']);
    });
    both(map(), addTexts([], [note('n', 2, 2, { number: 8 })]), () => {});
  });

  test('changing', () => {
    const doc = map();
    both(doc, updateName('b', { text: 'The Anvil', size: 2 }), () => expect(doc.names!.items[1]).toMatchObject({ id: 'b', text: 'The Anvil', size: 2 }));
    both(doc, updateNote('n2', { title: 'Hall', pos: { x: 6, y: 6 } }), () => expect(doc.notes!.items[1]).toMatchObject({ number: 2, title: 'Hall', pos: { x: 6, y: 6 } }));
  });

  test('taking away keeps the order and the other numbers', () => {
    const doc = map();
    both(doc, deleteTexts(['a', 'n2']), () => {
      expect(doc.names!.items.map((x) => x.id)).toEqual(['b']);
      expect(doc.notes!.items.map((x) => x.number)).toEqual([5, 7]);
    });
  });

  test('the list goes with the last one in it, but not its mark', () => {
    const doc = map();
    both(doc, deleteTexts(['a', 'b']), () => expect('names' in doc).toBe(false));
    const hidden = map();
    hidden.notes!.hidden = true;
    both(hidden, deleteTexts(['n5', 'n2', 'n7']), () => expect(hidden.notes).toEqual({ hidden: true, items: [] }));
  });

  test('hiding and locking', () => {
    const doc = map();
    both(doc, setTextFlag('notes', 'locked', true), () => expect(doc.notes!.locked).toBe(true));
    both(doc, setTextFlag('notes', 'locked', false), () => expect('locked' in doc.notes!).toBe(false));
    expect(setTextFlag('names', 'hidden', true).label).toBe('Hide layer');
    const bare = createMap({ width: 2, height: 2 });
    bare.names = { hidden: true, items: [] };
    both(bare, setTextFlag('names', 'hidden', false), () => expect('names' in bare).toBe(false));
  });
});

describe('the number of a note', () => {
  test('a free one is taken', () => {
    const doc = map();
    both(doc, setNoteNumber(doc, 'n5', 12)!, () => expect(doc.notes!.items.map((x) => x.number)).toEqual([12, 2, 7]));
  });
  test('one that another has is swapped', () => {
    const doc = map();
    both(doc, setNoteNumber(doc, 'n5', 7)!, () => expect(doc.notes!.items.map((x) => x.number)).toEqual([7, 2, 5]));
  });
  test('what is no number, or the same, is no step', () => {
    for (const n of [5, 0, -1, 1.5, 1000, NaN]) expect(setNoteNumber(map(), 'n5', n)).toBeNull();
    expect(setNoteNumber(map(), 'gone', 3)).toBeNull();
  });
});
