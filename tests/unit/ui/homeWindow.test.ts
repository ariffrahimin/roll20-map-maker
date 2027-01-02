import { expect, it } from 'vitest';
import { AccountError } from '../../../src/account/api';
import type { SaveState } from '../../../src/account/saver';
import { refusedWords, saveWords, troubleWords } from '../../../src/ui/homeWindow';

const me = { limits: { projects: 10, bytes: 100_000_000 } };

it('says where the work is, and never that it is kept when it is not', () => {
  const words = (state: SaveState, noCopy = false) => saveWords({ state, noCopy });
  expect([words({ is: 'saved' }), words({ is: 'saving' }), words({ is: 'saving' }, true)]).toEqual(['Saved', 'Saving…', 'Saving…']);
  expect([words({ is: 'offline' }), words({ is: 'offline' }, true)]).toEqual(['Not online: kept on this computer', 'Not online: only in this window']);
  for (const state of [{ is: 'login' }, { is: 'other-account' }, { is: 'asks', why: 'newer' }, { is: 'refused', why: 'space', picture: 'x' }] as SaveState[]) {
    expect([words(state), words(state, true)]).toEqual(['Not saved online: kept on this computer', 'Not saved online: only in this window']);
  }
});

it('names the limit, and the picture', () => {
  for (const why of ['projects', 'space', 'ceiling', 'large', 'kind', 'bad'] as const) {
    expect(refusedWords(why, me)).toMatch(/\.$|…\.$/);
    expect(refusedWords(why, me, 'owlbear.png')).toMatch(/“owlbear\.png”.*Everything else in this project is saved\.$/);
  }
  expect(refusedWords('projects', me)).toContain('10 projects');
  expect(refusedWords('space', me)).toContain('100 MB');
  expect(refusedWords('space', me, 'a')).toContain('100 MB');
  expect(refusedWords('large', me, 'a')).toContain('15 MB');
});

it('has words for every trouble', () => {
  expect(troubleWords(new AccountError('offline'), me)).toContain('internet connection');
  expect(troubleWords(new Error('something'), me)).toContain('internet connection');
  expect(troubleWords(new AccountError('login'), me)).toContain('logged out');
  expect(troubleWords(new AccountError('deleted'), me)).toBe('This project was deleted.');
  expect(troubleWords(new AccountError('projects'), me)).toContain('10 projects');
});
