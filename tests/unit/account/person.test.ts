import { expect, it } from 'vitest';
import { AccountError, type Me } from '../../../src/account/api';
import { Person, firstLetter } from '../../../src/account/person';

const ME: Me = { id: 'a', name: 'Mira', plan: 'free', joined: 0, logins: ['google'], limits: { projects: 10, bytes: 100 }, used: { projects: 3, bytes: 12 } };
const used = (projects: number): Me => ({ ...ME, used: { projects, bytes: 0 } });

function begin() {
  const answers: (Me | AccountError | Promise<Me>)[] = [], posted: string[] = [], given: (string | AccountError)[] = [];
  const api = {
    me: async () => { const a = answers.shift()!; if (a instanceof AccountError) throw a; return a; },
    changeName: async (_: string) => { const a = given.shift()!; if (a instanceof AccountError) throw a; return a; },
  };
  const person = new Person(ME, api, { postMessage: (m: unknown) => void posted.push(String(m)) });
  let told = 0;
  person.onChange(() => told++);
  return { person, answers, given, posted, told: () => told };
}

it.each([['mira', 'M'], ['élan', 'É'], ['e\u0301lan', 'E\u0301'], ['👩‍🚀 Ada', '👩‍🚀'], ['龍', '龍'], ['<img src=x>', '<'], ['ß', 'SS']])('%s has the letter %s', (name, letter) => {
  expect(firstLetter(name)).toBe(letter);
});

it('asks again and tells once', async () => {
  const t = begin();
  t.answers.push(used(4));
  await t.person.refresh();
  expect([t.person.me.used.projects, t.told()]).toEqual([4, 1]);
});

it('offline or with somebody else logged in everything stays as it was', async () => {
  const t = begin();
  t.answers.push(new AccountError('offline'), new AccountError('other-account'));
  await t.person.refresh();
  await t.person.refresh();
  expect([t.person.me, t.person.loggedOut, t.told()]).toEqual([ME, false, 0]);
});

it('knows when the login has ended, and when it is back', async () => {
  const t = begin();
  t.answers.push(new AccountError('login'), ME);
  await t.person.refresh();
  expect([t.person.loggedOut, t.person.me.name, t.told()]).toEqual([true, 'Mira', 1]);
  await t.person.refresh();
  expect([t.person.loggedOut, t.told()]).toEqual([false, 2]);
  t.person.ended(true);
  t.person.ended(true);
  expect([t.person.loggedOut, t.told()]).toEqual([true, 3]);
});

it('of two answers the one asked for later counts', async () => {
  const t = begin();
  let late!: (m: Me) => void;
  t.answers.push(new Promise((r) => (late = r)), used(5));
  const first = t.person.refresh();
  await t.person.refresh();
  late(used(4));
  await first;
  expect(t.person.me.used.projects).toBe(5);
});

it('changes the name to what the account made of it, and tells the other windows', async () => {
  const t = begin();
  t.given.push('Mira of Ash', new AccountError('offline'));
  await t.person.changeName(' Mira  of Ash');
  expect([t.person.me.name, t.posted, t.told()]).toEqual(['Mira of Ash', ['person'], 1]);
  await expect(t.person.changeName('Tom')).rejects.toMatchObject({ kind: 'offline' });
  expect([t.person.me.name, t.posted.length]).toEqual(['Mira of Ash', 1]);
});

it('an answer from before a new name does not bring the old one back', async () => {
  const t = begin();
  let late!: (m: Me) => void;
  t.answers.push(new Promise((r) => (late = r)), { ...ME, name: 'Ash', logins: ['google', 'discord'] });
  t.given.push('Ash');
  const before = t.person.refresh();
  await t.person.changeName('Ash');
  late(ME);
  await before;
  await expect.poll(() => t.person.me.logins).toEqual(['google', 'discord']);
  expect(t.person.me.name).toBe('Ash');
});
