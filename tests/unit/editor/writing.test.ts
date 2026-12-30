import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { addTexts } from '../../../src/model/textCommands';
import type { MapDoc } from '../../../src/model/types';
import { crate, name, note, snapshot } from '../model/items';
import { addObject } from '../../../src/model/commands';
import { fakeCtx } from './fakeCtx';

const map = (): MapDoc => ({ ...createMap({ width: 10, height: 10 }), names: { items: [name('old', 3, 3, { text: 'Smithy' })] }, notes: { items: [note('n1', 5, 5, { title: 'Hall' })] } });

test('a new name is one step, however many letters it took', async () => {
  const ctx = await fakeCtx(createMap({ width: 10, height: 10 })), { writing, doc, history } = ctx, before = snapshot(doc);
  writing.add('names', name('a', 1, 1, { text: '' }));
  for (const text of ['I', 'In', 'Inn']) {
    writing.show({ text });
    expect(doc.names!.items[0].text).toBe(text);
  }
  expect(history.canUndo()).toBe(false);
  writing.land();
  expect(history.top!.label).toBe('Add name');
  expect(writing.id).toBeNull();
  history.undo();
  expect(snapshot(doc)).toEqual(before);
  history.redo();
  expect(doc.names!.items).toEqual([name('a', 1, 1, { text: 'Inn' })]);
});

test('a new name without a letter leaves nothing behind', async () => {
  const ctx = await fakeCtx(createMap({ width: 10, height: 10 })), before = snapshot(ctx.doc);
  ctx.writing.add('names', name('a', 1, 1, { text: '' }));
  ctx.select(['a']);
  ctx.writing.show({ text: ' \n ' });
  ctx.writing.land();
  expect(snapshot(ctx.doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.selected()).toEqual([]);
});

test('an old name that is emptied goes, as one step', async () => {
  const ctx = await fakeCtx(map());
  ctx.select(['old']);
  ctx.writing.edit('old');
  ctx.writing.show({ text: '' });
  ctx.writing.land();
  expect(ctx.doc.names).toBeUndefined();
  expect(ctx.history.top!.label).toBe('Delete name');
  expect(ctx.selected()).toEqual([]);
  ctx.history.undo();
  expect(ctx.doc.names!.items[0].text).toBe('Smithy');
});

test('what is as it was is no step; blanks at the ends go', async () => {
  const ctx = await fakeCtx(map()), { writing, history, doc } = ctx;
  writing.edit('old');
  writing.show({ text: 'Smith' });
  writing.show({ text: 'Smithy' });
  writing.land();
  writing.edit('n1');
  writing.land();
  expect(history.canUndo()).toBe(false);
  writing.edit('old');
  writing.show({ text: ' The Forge\n' });
  writing.land();
  expect(doc.names!.items[0].text).toBe('The Forge');
  expect(history.top!.label).toBe('Change name');
});

test('a note stays when it is empty, and its title and text are one step', async () => {
  const ctx = await fakeCtx(map()), { writing, history, doc } = ctx;
  writing.add('notes', note('n2', 1, 1, { number: 2 }));
  writing.land();
  expect(history.top!.label).toBe('Add note');
  expect(doc.notes!.items).toHaveLength(2);
  writing.edit('n2');
  writing.show({ title: 'Kitchen' });
  writing.show({ text: 'Rats.' });
  writing.land();
  history.undo();
  expect(doc.notes!.items[1]).toEqual(note('n2', 1, 1, { number: 2 }));
  // Nothing in it, yet it is the GM's: the number is enough.
  writing.edit('n1');
  writing.show({ title: '' });
  writing.land();
  expect(doc.notes!.items[0].title).toBe('');
});

test('any other step lands what is being typed first, so that Undo takes them one by one', async () => {
  const ctx = await fakeCtx(map()), { writing, history, doc } = ctx, before = snapshot(doc);
  writing.edit('old');
  writing.show({ text: 'Forge' });
  history.apply(addObject(crate('c', 1, 1)));
  expect(writing.id).toBeNull();
  history.undo();
  expect([doc.objects.length, doc.names!.items[0].text]).toEqual([0, 'Forge']);
  history.undo();
  expect(snapshot(doc)).toEqual(before);
});

test('beginning another ends the one before, and the same goes on', async () => {
  const ctx = await fakeCtx(map()), { writing, history } = ctx;
  writing.edit('old');
  writing.show({ text: 'Forge' });
  writing.edit('old');
  expect(history.canUndo()).toBe(false);
  writing.edit('n1');
  expect([history.top!.label, writing.id]).toEqual(['Change name', 'n1']);
  writing.edit('gone');
  expect(writing.id).toBeNull();
});

test('it says what the recovery copy lacks', async () => {
  const ctx = await fakeCtx(map()), { writing } = ctx;
  writing.edit('n1');
  expect(writing.unsaved).toBe(false);
  const { count } = writing;
  writing.show({ text: 'x' });
  expect([writing.unsaved, writing.count > count]).toEqual([true, true]);
  writing.land();
  expect(writing.unsaved).toBe(false);
  writing.add('names', name('a', 1, 1, { text: '' }));
  expect(writing.unsaved).toBe(false);
  writing.show({ text: 'x' });
  expect(writing.unsaved).toBe(true);
});

test('what is typed about a thing that is gone is dropped', async () => {
  const ctx = await fakeCtx(map()), { writing, history, doc } = ctx;
  history.apply(addTexts([name('a', 1, 1)], []));
  writing.edit('a');
  delete doc.names;
  writing.show({ text: 'x' });
  writing.land();
  expect(history.top!.label).toBe('Add name');
  expect(doc.names).toBeUndefined();
});
