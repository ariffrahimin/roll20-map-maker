import { expect, it } from 'vitest';
import type { LeftCopy } from '../../../src/account/copies';
import { AccountHome } from '../../../src/account/home';
import type { Source } from '../../../src/account/saver';
import type { ProjectSession } from '../../../src/project/session';
import { Account, Clock, Editor, enc, Kept, settle } from './fakeAccount';

/** An open project: a text in an editor, with a name. */
class Open extends Editor {
  constructor(public name: string, isSaved: boolean) { super(isSaved); }
  renameProject(name: string) { this.name = name; this.edits++; }
  take(online: ReadonlySet<string>) { return { ...super.take(online), name: this.name }; }
}

function begin() {
  const clock = new Clock(), account = new Account(clock), copies = new Kept(), asked: string[] = [], discarded: string[] = [];
  const all = { stay: true, finish: (_half: boolean) => {} };
  const home = new AccountHome({
    source: (s) => s as unknown as Source,
    finish: (half) => all.finish(half),
    api: account,
    copies: Object.assign(copies, { discard: async (c: LeftCopy) => void discarded.push(c.window) }),
    clock,
    askToStay: async (name) => { asked.push(name); return all.stay; },
  });
  const open = (o: Open, place: Parameters<typeof home.adopt>[1] = null) => { home.adopt(o as unknown as ProjectSession, place); return o; };
  const edit = (o: Open, text: string) => { o.text = text; o.edits++; home.changed(); };
  const states: string[] = [];
  home.onState(() => { if (home.state.is !== states[states.length - 1]) states.push(home.state.is); });
  return { clock, account, copies, home, open, edit, asked, discarded, all, states };
}
const ids = (a: Account) => [...a.projects.keys()];

it('gives a new project a place of its own', async () => {
  const t = begin();
  expect(t.home.state).toEqual({ is: 'saved' });
  t.open(new Open('Crypt', false));
  await t.clock.to(10);
  const [id] = ids(t.account);
  expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect([t.account.projects.get(id)!.text, t.states]).toEqual(['start', ['saving', 'saved']]);
});

it('finishes what is half done before it saves', async () => {
  const t = begin(), o = t.open(new Open('Crypt', true), { id: 'p', revision: 'r0' });
  t.account.projects.set('p', { revision: 'r0', text: 'start', uses: [] });
  t.all.finish = () => t.edit(o, 'whole');
  expect(await t.home.save()).toBe(true);
  expect(t.account.projects.get('p')!.text).toBe('whole');
});

it('saves before another project opens', async () => {
  const t = begin(), a = t.open(new Open('A', false));
  t.edit(a, 'work');
  expect(await t.home.leave()).toBe(true);
  expect([t.account.saves.map((s) => s.text), t.copies.all.size, t.asked]).toEqual([['work'], 0, []]);
  // What it says is about the next one.
  t.open(new Open('B', true), { id: 'b', revision: 'r0' });
  expect(t.home.state.is).toBe('saved');
});

it('leaves a copy here when it is offline, without asking', async () => {
  const t = begin(), a = t.open(new Open('A', false), { id: 'a', revision: null });
  t.account.always = 'offline';
  t.edit(a, 'work');
  expect(await t.home.leave()).toBe(true);
  expect([t.copies.text('a'), t.asked]).toEqual(['work', []]);
});

it("doesn't wait for a slow connection for ever", async () => {
  const t = begin();
  t.account.hold = new Promise(() => {});
  t.open(new Open('A', false), { id: 'a', revision: null });
  let left = false;
  void t.home.leave().then((l) => (left = l));
  await t.clock.to(9);
  expect(left).toBe(false);
  await t.clock.to(10);
  await settle();
  expect([left, t.copies.text('a'), t.asked]).toEqual([true, 'start', []]);
});

it('asks when neither the account nor the browser has the work', async () => {
  const t = begin(), a = t.open(new Open('A', false), { id: 'a', revision: null });
  t.account.always = 'offline';
  t.copies.full = true;
  expect(await t.home.leave()).toBe(false);
  expect(t.asked).toEqual(['A']);
  // It goes on as before.
  t.account.always = null;
  t.edit(a, 'more');
  await t.clock.to(40);
  expect([t.account.projects.get('a')!.text, t.home.state.is]).toEqual(['more', 'saved']);
  t.account.always = 'offline';
  t.all.stay = false;
  t.edit(a, 'never mind');
  expect(await t.home.leave()).toBe(true);
});

it('takes along what is changed while it leaves', async () => {
  const t = begin(), a = t.open(new Open('A', false), { id: 'a', revision: null }), write = t.copies.write.bind(t.copies);
  t.account.always = 'offline';
  let once = false;
  t.copies.write = async (c, key) => { await write(c, key); if (!once) { once = true; t.edit(a, 'late'); } };
  expect(await t.home.leave()).toBe(true);
  expect(t.copies.text('a')).toBe('late');
});

it('stays with the open project when another could not open', async () => {
  const t = begin(), a = t.open(new Open('A', false), { id: 'a', revision: null });
  await t.home.leave();
  t.home.stay();
  t.edit(a, 'on');
  await t.clock.to(30);
  expect([t.account.projects.get('a')!.text, t.home.state.is]).toEqual(['on', 'saved']);
});

it('gives up what is here for the newer one', async () => {
  const t = begin(), a = t.open(new Open('A', true), { id: 'a', revision: 'r0' });
  t.account.projects.set('a', { revision: 'r9', text: 'theirs', uses: [] });
  t.edit(a, 'mine');
  await t.home.save();
  expect([t.home.state, t.copies.text('a')]).toEqual([{ is: 'asks', why: 'newer' }, 'mine']);
  await t.home.giveUp();
  await t.clock.to(300);
  expect([t.copies.all.size, t.account.projects.get('a')!.text]).toEqual([0, 'theirs']);
});

it('keeps mine as a copy', async () => {
  const t = begin(), a = t.open(new Open('A', true), { id: 'a', revision: 'r0' });
  t.account.projects.set('a', { revision: 'r9', text: 'theirs', uses: [] });
  t.edit(a, 'mine');
  await t.home.save();
  await t.home.keepAsCopy();
  const [, copy] = ids(t.account);
  expect([a.name, t.account.projects.get('a')!.text, t.account.projects.get(copy)!.text, t.copies.all.size, t.home.state.is]).toEqual(['A (copy)', 'theirs', 'mine', 0, 'saved']);
});

const left = (over: Partial<LeftCopy> = {}): LeftCopy => ({ project: 'a', name: 'A', from: ['r0'], revision: 'r1', at: 0, file: enc('kept'), window: 'closed', opening: '1', ...over });

it('goes on with a copy, and lets go of it once the work is safe', async () => {
  const t = begin();
  // The closed window's last save had come in, only its answer was lost.
  t.account.projects.set('a', { revision: 'r1', text: 'kept', uses: [] });
  await t.home.goOn(new Open('A', false) as unknown as ProjectSession, left());
  expect([t.account.projects.get('a')!.text, t.discarded]).toEqual(['start', ['closed']]);
});

it("lets go of the copy it went on with, also one of this window, and keeps its own fresh one", async () => {
  const t = begin();
  t.account.always = 'offline';
  await t.home.goOn(new Open('A', false) as unknown as ProjectSession, left({ window: 'this' }));
  expect([t.copies.text('a'), t.discarded]).toEqual(['start', ['this']]);
});

it('never writes over work that waits here when its project is opened afresh', async () => {
  const t = begin(), a = t.open(new Open('A', true), { id: 'a', revision: 'r0' });
  t.account.projects.set('a', { revision: 'r0', text: 'start', uses: [] });
  t.account.always = 'offline';
  t.edit(a, 'three hours of work');
  expect(await t.home.leave()).toBe(true);
  t.home.adopt(null);
  // Online again, the GM presses the project itself and not "Go on with it".
  t.account.always = null;
  const again = t.open(new Open('A', true), { id: 'a', revision: 'r0' });
  t.edit(again, 'a barrel');
  await t.clock.to(60);
  expect([t.account.projects.get('a')!.text, t.copies.texts('a')]).toEqual(['a barrel', ['three hours of work']]);
});

it('saves without ending what is half done when the GM only looks elsewhere', async () => {
  const t = begin(), a = t.open(new Open('A', true), { id: 'a', revision: 'r0' }), ended: unknown[] = [];
  t.account.projects.set('a', { revision: 'r0', text: 'start', uses: [] });
  t.all.finish = (half: boolean) => void ended.push(half);
  t.edit(a, 'work');
  t.home.saveAlong(true);
  await settle();
  expect([ended, t.account.projects.get('a')!.text]).toEqual([[false], 'work']);
  // A drag is no whole state: that waits.
  a.busy = true;
  t.edit(a, 'half a drag');
  t.home.saveAlong(true);
  await settle();
  expect([t.account.projects.get('a')!.text, t.copies.text('a')]).toEqual(['work', null]);
  a.text = 'dragged';
  a.busy = false;
  await t.clock.to(1);
  expect(t.account.projects.get('a')!.text).toBe('dragged');
});

it('holds on to a copy while nothing else has the work', async () => {
  const t = begin();
  t.account.always = 'offline';
  t.copies.full = true;
  await t.home.goOn(new Open('A', false) as unknown as ProjectSession, left());
  expect(t.discarded).toEqual([]);
});

it("keeps the open project's copy when an older save of it comes in late", async () => {
  const t = begin();
  let go!: () => void;
  t.account.hold = new Promise((r) => (go = r));
  t.open(new Open('A', false), { id: 'a', revision: null });
  const leaving = t.home.leave();
  await t.clock.to(10);
  await leaving;
  const again = t.open(new Open('A', false), { id: 'a', revision: null });
  t.account.always = 'offline';
  t.edit(again, 'newer work');
  await t.clock.to(21);
  expect(t.copies.text('a')).toBe('newer work');
  t.account.always = null;
  go();
  await settle();
  expect(t.copies.text('a')).toBe('newer work');
});

it('says whether leaving the page would lose work', async () => {
  const t = begin(), a = t.open(new Open('A', true), { id: 'a', revision: 'r0' });
  t.account.always = 'offline';
  expect(t.home.atRisk()).toBe(false);
  t.edit(a, 'work');
  expect(t.home.atRisk()).toBe(true);
  // By then the copy was written.
  await settle();
  expect(t.home.atRisk()).toBe(false);
  t.copies.full = true;
  t.edit(a, 'more');
  t.home.atRisk();
  await settle();
  expect([t.home.atRisk(), t.home.noCopy]).toEqual([true, true]);
});
