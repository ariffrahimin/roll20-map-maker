import { expect, it } from 'vitest';
import { AccountError, type Trouble } from '../../../src/account/api';
import { AccountPlatform } from '../../../src/account/platform';
import { memoryStore } from './memoryStore';

const enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array | null) => b && new TextDecoder().decode(b);
const ROOM = 'room-11111111-1111-4111-8111-111111111111.battlemap', OTHER = 'room-22222222-2222-4222-8222-222222222222.battlemap';

/** What the account keeps. */
class Shelf {
  files = new Map<string, { text: string; revision: string }>();
  n = 0;
  reads: string[] = [];
  wrong: Trouble | null = null;
  hold: Promise<void> | null = null;
  private async check() { await this.hold; if (this.wrong) throw new AccountError(this.wrong); }
  put(key: string, text: string) { const revision = `r${++this.n}`; this.files.set(key, { text, revision }); return revision; }
  async kept() { await this.check(); return [...this.files].map(([key, f]) => ({ key, size: f.text.length, revision: f.revision })); }
  async readKept(key: string) { await this.check(); this.reads.push(key); const f = this.files.get(key); if (!f) throw new AccountError('not-found'); return enc(f.text); }
  async writeKept(key: string, data: Uint8Array) { await this.check(); return this.put(key, dec(data)!); }
  async deleteKept(key: string) { await this.check(); this.files.delete(key); }
  text = (key: string) => this.files.get(key)?.text;
}
const begin = (shelf = new Shelf(), store = memoryStore()) => ({ shelf, store, at: (account = 'mira') => new AccountPlatform(account, shelf, (e) => `No: ${(e as AccountError).kind}`, store) });

it('takes newer rooms from the account and drops deleted ones', async () => {
  const { shelf, store, at } = begin();
  shelf.put(ROOM, 'cellar');
  shelf.put(OTHER, 'attic');
  shelf.put('settings.json', '{"a":1}');
  const first = at();
  await first.bringUpToDate();
  expect([await first.appDataList('room-'), dec(await first.appDataRead(ROOM)), dec(await first.appDataRead('settings.json'))]).toEqual([[ROOM, OTHER], 'cellar', '{"a":1}']);
  // Another browser renames one and deletes the other.
  shelf.put(ROOM, 'wine cellar');
  shelf.files.delete(OTHER);
  shelf.reads = [];
  const next = at();
  await next.bringUpToDate();
  expect([await next.appDataList('room-'), dec(await next.appDataRead(ROOM)), await next.appDataRead(OTHER), shelf.reads]).toEqual([[ROOM], 'wine cellar', null, [ROOM]]);
  expect([...store.files.keys()].every((k) => k.startsWith('account:mira:'))).toBe(true);
});

it('waits with the rooms and the settings until they are up to date', async () => {
  const { shelf, at } = begin();
  shelf.put(ROOM, 'cellar');
  shelf.put('settings.json', '{}');
  let go!: () => void;
  shelf.hold = new Promise((r) => (go = r));
  const p = at(), ready = p.bringUpToDate(), rooms = p.appDataList('room-'), settings = p.appDataRead('settings.json');
  go();
  expect([await rooms, dec(await settings)]).toEqual([[ROOM], '{}']);
  await ready;
});

it('keeps a room saved offline, and sends it later', async () => {
  const { shelf, store, at } = begin();
  shelf.wrong = 'offline';
  const p = at();
  await p.bringUpToDate();
  await p.appDataWrite(ROOM, enc('cellar'));
  expect([dec(await p.appDataRead(ROOM)), await p.waiting(), store.files.has(`account:mira:waits:${ROOM}`)]).toEqual(['cellar', true, true]);
  // It isn't taken away by an account that doesn't know it yet.
  shelf.wrong = null;
  const later = at();
  await later.bringUpToDate();
  expect([shelf.text(ROOM), dec(await later.appDataRead(ROOM)), await later.waiting()]).toEqual(['cellar', 'cellar', false]);
});

it('deletes offline too', async () => {
  const { shelf, at } = begin();
  shelf.put(ROOM, 'cellar');
  const p = at();
  await p.bringUpToDate();
  shelf.wrong = 'offline';
  await p.appDataDelete(ROOM);
  expect(await p.appDataList('room-')).toEqual([]);
  shelf.wrong = null;
  const later = at();
  await later.bringUpToDate();
  expect([shelf.files.size, await later.appDataList('room-')]).toEqual([0, []]);
});

it('takes back a room the account has no space for', async () => {
  const { shelf, at } = begin(), p = at();
  await p.bringUpToDate();
  await p.appDataWrite(ROOM, enc('cellar'));
  shelf.wrong = 'space';
  await expect(p.appDataWrite(OTHER, enc('huge'))).rejects.toThrow('No: space');
  await expect(p.appDataWrite(ROOM, enc('larger'))).rejects.toThrow('No: space');
  expect([await p.appDataList('room-'), dec(await p.appDataRead(ROOM)), await p.waiting()]).toEqual([[ROOM], 'cellar', false]);
});

it("doesn't hold up the settings, and sends the last of them", async () => {
  const { shelf, at } = begin(), p = at();
  await p.bringUpToDate();
  let go!: () => void;
  shelf.hold = new Promise((r) => (go = r));
  await p.appDataWrite('settings.json', enc('1'));
  await p.appDataWrite('settings.json', enc('2'));
  expect(dec(await p.appDataRead('settings.json'))).toBe('2');
  go();
  await p.sendWaiting();
  expect([shelf.text('settings.json'), await p.waiting()]).toEqual(['2', false]);
});

it('keeps packs for everyone and everything else apart', async () => {
  const { shelf, store, at } = begin(), mira = at(), tom = new AccountPlatform('tom', new Shelf(), String, store);
  await Promise.all([mira.bringUpToDate(), tom.bringUpToDate()]);
  await mira.appDataWrite('pack-haunted-valley.zip', enc('pack'));
  await mira.appDataWrite('folders.json', enc('[]'));
  await mira.appDataWrite(ROOM, enc('cellar'));
  expect([dec(await tom.appDataRead('pack-haunted-valley.zip')), await tom.appDataRead('folders.json'), await tom.appDataList('room-'), await tom.appDataList('pack-')]).toEqual(['pack', null, [], ['pack-haunted-valley.zip']]);
  expect(await mira.appDataList('')).toEqual(['folders.json']);
  await mira.forget();
  expect([...store.files.keys()]).toEqual(['pack-haunted-valley.zip']);
  expect(shelf.text(ROOM)).toBe('cellar');
});
