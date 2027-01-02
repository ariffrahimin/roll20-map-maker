import { expect, it } from 'vitest';
import { AccountError, type Trouble } from '../../../src/account/api';
import { createLeave } from '../../../src/account/leave';

function begin({ saved = true, waiting = false, copies = false, sure = true, wrong = null as Trouble | null, me = null as Trouble | null } = {}) {
  const calls: string[] = [], did = <T>(name: string, value: T) => async () => { calls.push(name); return value; };
  const server = (name: string) => async (arg?: unknown) => { calls.push(arg === undefined ? name : `${name} ${arg}`); if (wrong) throw new AccountError(wrong); };
  const leave = createLeave({
    api: { logout: server('logout') as never, deleteAccount: server('delete') as never, me: (async () => { calls.push('me'); if (me) throw new AccountError(me); }) as never },
    platform: { sendWaiting: did('send', undefined), waiting: async () => waiting, hasCopies: async () => copies, forget: did('forget', undefined) },
    windows: { postMessage: (m: string) => void calls.push(`tell ${m}`) },
    home: { saveNow: did('save', saved), giveUp: did('give up', undefined), adopt: () => void calls.push('close') },
    sure: did('sure?', sure),
    toLogin: () => void calls.push('login page'),
  });
  return { calls, leave };
}
const HERE = ['give up', 'close', 'forget'];

it('logs out in this order', async () => {
  const t = begin();
  expect(await t.leave.logOut()).toBe(true);
  expect(t.calls).toEqual(['save', 'send', 'logout false', ...HERE, 'tell logout', 'login page']);
  const all = begin();
  await all.leave.logOut(true);
  expect(all.calls).toContain('logout true');
});

it.each([[{ saved: false }], [{ waiting: true }], [{ copies: true }]])('asks when something is only here: %j', async (only) => {
  const no = begin({ ...only, sure: false });
  expect(await no.leave.logOut()).toBe(false);
  expect(no.calls).toEqual(['save', 'send', 'sure?']);
  const yes = begin(only);
  expect(await yes.leave.logOut()).toBe(true);
  expect(yes.calls.slice(2, 4)).toEqual(['sure?', 'logout false']);
});

it('not reached, nothing is deleted here', async () => {
  const t = begin({ wrong: 'offline', me: 'offline' });
  await expect(t.leave.logOut()).rejects.toMatchObject({ kind: 'offline' });
  expect(t.calls).toEqual(['save', 'send', 'logout false', 'me']);
});

it('a login that has ended already counts as out', async () => {
  const t = begin({ wrong: 'login' });
  expect(await t.leave.logOut()).toBe(true);
  expect(t.calls.at(-1)).toBe('login page');
});

it('deletes at the server first, then here', async () => {
  const t = begin();
  await t.leave.deleteAccount('Mira');
  expect(t.calls).toEqual(['delete Mira', ...HERE, 'tell deleted', 'login page']);
});

it('looks into an answer that was lost', async () => {
  const gone = begin({ wrong: 'offline', me: 'login' });
  await gone.leave.deleteAccount('Mira');
  expect(gone.calls).toEqual(['delete Mira', 'me', ...HERE, 'tell deleted', 'login page']);
  const there = begin({ wrong: 'offline' });
  await expect(there.leave.deleteAccount('Mira')).rejects.toMatchObject({ kind: 'offline' });
  expect(there.calls).toEqual(['delete Mira', 'me']);
});

it('a wrong name or an ended login deletes nothing', async () => {
  for (const wrong of ['bad', 'login'] as const) {
    const t = begin({ wrong });
    await expect(t.leave.deleteAccount('mira')).rejects.toMatchObject({ kind: wrong });
    expect(t.calls).toEqual(['delete mira']);
  }
});

it('another window of a deleted account keeps nothing', async () => {
  const t = begin();
  await t.leave.gone();
  expect(t.calls).toEqual([...HERE, 'login page']);
});
