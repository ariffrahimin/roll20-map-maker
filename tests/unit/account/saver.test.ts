import { expect, it } from 'vitest';
import { AccountError, type SaveLabel, type Trouble } from '../../../src/account/api';
import type { Copy } from '../../../src/account/copies';
import { ProjectSaver, type Snapshot, type Source } from '../../../src/account/saver';

const enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** A clock that the test moves. */
class Clock {
  t = 0;
  private due: { at: number; f: () => void }[] = [];
  now = () => this.t;
  after = (ms: number, f: () => void) => {
    const d = { at: this.t + ms, f };
    this.due.push(d);
    return () => void (this.due = this.due.filter((x) => x !== d));
  };
  async to(seconds: number) {
    await settle();
    for (;;) {
      const next = this.due.filter((d) => d.at <= seconds * 1000).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.due = this.due.filter((d) => d !== next);
      this.t = Math.max(this.t, next.at);
      next.f();
      await settle();
    }
    this.t = seconds * 1000;
  }
}
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** An account that keeps the server's rules. */
class Account {
  projects = new Map<string, { revision: string; text: string; uses: string[] }>();
  pictures = new Set<string>();
  saves: { at: number; from: string[]; text: string }[] = [];
  sends: string[] = [];
  /** What happens to the next calls: a trouble, or 'lost' for a save that is stored but whose answer isn't heard. */
  save1: (Trouble | 'lost')[] = [];
  always: Trouble | null = null;
  picture: (hash: string) => Trouble | null = () => null;
  hold: Promise<void> | null = null;
  deleted = false;
  constructor(private clock: Clock) {}
  store(id: string, label: SaveLabel, text: string): string[] {
    const had = this.projects.get(id);
    if (!label.from.length || label.from.length > 200 || !label.from.every((f) => typeof f === 'string')) throw new AccountError('bad');
    if (this.deleted) throw new AccountError('deleted');
    if (had?.revision !== label.revision) {
      if (had ? !label.from.includes(had.revision) : !label.from.includes('')) throw new AccountError(had ? 'newer' : 'deleted');
      this.projects.set(id, { revision: label.revision, text, uses: label.uses });
    }
    return label.uses.filter((h) => !this.pictures.has(h));
  }
  async save(id: string, label: SaveLabel, file: Uint8Array) {
    this.saves.push({ at: this.clock.t / 1000, from: label.from, text: dec(file) });
    await this.hold;
    const how = this.save1.shift() ?? this.always;
    if (how && how !== 'lost') throw new AccountError(how);
    const lacking = this.store(id, label, dec(file));
    if (how === 'lost') throw new AccountError('offline');
    return { revision: label.revision, edited: 0, lacking };
  }
  async sendPicture(hash: string) {
    this.sends.push(hash);
    const how = this.always ?? this.picture(hash);
    if (how) throw new AccountError(how);
    this.pictures.add(hash);
  }
}

class Kept {
  all = new Map<string, Copy>();
  full = false;
  writes = 0;
  async write(c: Copy) { this.writes++; if (this.full) throw new Error('full'); this.all.set(c.project, c); }
  async drop(id: string) { this.all.delete(id); }
  text = (id = 'p') => (this.all.has(id) ? dec(this.all.get(id)!.file) : null);
}

/** What is open in the editor: its text stands for the map. */
class Editor implements Source {
  text = 'start';
  saved: string | null;
  done: string[] = [];
  edits = 0;
  busy = false;
  uses: string[] = [];
  lacks = new Set<string>();
  saver!: ProjectSaver;
  constructor(isSaved = true) { this.saved = isSaved ? 'start' : null; }
  revision = () => this.edits;
  unsaved = () => this.text !== this.saved;
  midway = () => this.busy;
  /** What the account was said to have, at each take. */
  onlineThen: string[] = [];
  take(online: ReadonlySet<string>): Snapshot {
    const { text } = this;
    this.onlineThen.push([...online].sort().join());
    return { files: Promise.resolve({ zip: enc(text), copy: enc(text) }), uses: [...this.uses], name: 'P', maps: 1, revision: this.edits, done: () => { this.saved = text; this.done.push(text); } };
  }
  picture = (hash: string) => (this.lacks.has(hash) ? undefined : enc(hash));
  edit(text: string) { this.text = text; this.edits++; this.saver.changed(); }
}

function begin({ saved = true }: { saved?: boolean } = {}) {
  const clock = new Clock(), account = new Account(clock), copies = new Kept(), editor = new Editor(saved);
  if (saved) account.projects.set('p', { revision: 'r0', text: 'start', uses: [] });
  const saver = (editor.saver = new ProjectSaver(editor, { id: 'p', revision: saved ? 'r0' : null }, account, copies, clock));
  const states: string[] = [];
  saver.onState(() => { const s = saver.state, t = 'why' in s ? `${s.is} ${s.why}` : s.is; if (t !== states[states.length - 1]) states.push(t); });
  return { clock, account, copies, editor, saver, states, online: (id = 'p') => account.projects.get(id)?.text };
}

it('saves 10 seconds after the last change', async () => {
  const { clock, account, editor, saver, states, online, copies } = begin();
  await clock.to(5);
  editor.edit('a');
  await clock.to(10);
  editor.edit('b');
  await clock.to(19.9);
  expect([online(), saver.state.is]).toEqual(['start', 'saving']);
  await clock.to(20);
  expect([online(), account.saves, states, copies.all.size, editor.done]).toEqual(['b', [{ at: 20, from: ['r0'], text: 'b' }], ['saving', 'saved'], 0, ['b']]);
  await clock.to(300);
  expect(account.saves).toHaveLength(1);
});

it('saves a new project by itself', async () => {
  const { clock, account, online } = begin({ saved: false });
  await clock.to(10);
  expect([online(), account.saves[0].from]).toEqual(['start', ['']]);
});

it('saves after 30 seconds of steady work', async () => {
  const { clock, account, editor } = begin();
  for (let t = 5; t <= 60; t += 5) { await clock.to(t); editor.edit(`t${t}`); }
  expect(account.saves.map((s) => [s.at, s.text])).toEqual([[35, 't30']]);
});

it('never takes half a drag', async () => {
  const { clock, account, editor } = begin();
  editor.edit('a');
  await clock.to(9);
  editor.busy = true;
  editor.edit('half');
  await clock.to(50);
  expect(account.saves).toEqual([]);
  editor.text = 'whole';
  editor.busy = false;
  await clock.to(51);
  expect(account.saves.map((s) => s.text)).toEqual(['whole']);
});

it('saves nothing when everything was undone, unless the account may have it', async () => {
  const { clock, account, editor, saver, online } = begin();
  editor.edit('a');
  await clock.to(3);
  editor.edit('start');
  await clock.to(60);
  expect([account.saves, saver.state.is]).toEqual([[], 'saved']);
  account.save1 = ['lost'];
  editor.edit('b');
  await clock.to(70);
  expect([online(), saver.state.is]).toEqual(['b', 'offline']);
  editor.edit('start');
  await clock.to(120);
  expect([online(), saver.state.is]).toEqual(['start', 'saved']);
});

it('keeps a copy until the account has everything', async () => {
  const { clock, account, copies, editor } = begin();
  let go!: () => void;
  account.hold = new Promise((r) => (go = r));
  editor.edit('a');
  await clock.to(10);
  expect([copies.text(), copies.all.get('p')!.from, editor.done]).toEqual(['a', ['r0'], []]);
  go();
  await settle();
  expect([copies.text(), editor.done]).toEqual([null, ['a']]);
});

it('sends the pictures the account lacks, two at a time', async () => {
  const { clock, account, editor } = begin();
  let now = 0, most = 0;
  const send = account.sendPicture.bind(account);
  account.sendPicture = async (h) => { most = Math.max(most, ++now); await settle(); now--; return send(h); };
  editor.uses = ['a', 'b', 'c', 'd', 'e'];
  editor.lacks.add('d');
  account.pictures.add('b');
  editor.edit('x');
  await clock.to(10);
  for (let i = 0; i < 9; i++) await settle();
  expect([account.sends, most, editor.done]).toEqual([['a', 'c', 'e'], 2, ['x']]);
});

it('keeps the copy when a picture finds no room, and goes on saving the project', async () => {
  const { clock, account, copies, editor, saver, states, online } = begin();
  account.picture = (h) => (h === 'big' ? 'space' : null);
  editor.uses = ['big', 'small'];
  editor.edit('a');
  await clock.to(10);
  expect([saver.state, online(), copies.text(), editor.done, [...account.pictures]]).toEqual([{ is: 'refused', why: 'space', picture: 'big' }, 'a', 'a', [], ['small']]);
  states.length = 0;
  editor.edit('b');
  await clock.to(40);
  // The picture isn't sent again until the GM asks for it.
  expect([online(), copies.text(), states, account.sends]).toEqual(['b', 'b', ['saving', 'refused space'], ['big', 'small']]);
  account.picture = () => null;
  expect([await saver.now(), saver.state, copies.text(), editor.done]).toEqual([true, { is: 'saved' }, null, ['b']]);
});

it('goes on after a lost answer', async () => {
  const { clock, account, editor, saver, states, online } = begin();
  account.save1 = ['lost'];
  editor.edit('a');
  await clock.to(10);
  const mine = account.projects.get('p')!.revision;
  editor.edit('b');
  await clock.to(40);
  expect([account.saves.map((s) => s.from), online(), states, saver.state.is]).toEqual([[['r0'], ['r0', mine]], 'b', ['saving', 'offline', 'saving', 'saved'], 'saved']);
});

it('sends the same again under the same revision, and never more than the account reads', async () => {
  const { clock, account, editor } = begin();
  account.always = 'offline';
  editor.edit('a');
  await clock.to(3600);
  expect([account.saves.length > 20, new Set(account.saves.map((s) => s.from.length))]).toEqual([true, new Set([1])]);
  for (let t = 1; t <= 300; t++) { editor.edit(`t${t}`); await clock.to(3600 + t * 130); }
  const last = account.saves[account.saves.length - 1].from;
  expect([last.length > 100, last.length <= 200, last[0]]).toEqual([true, true, 'r0']);
});

it('asks instead of overwriting', async () => {
  const { clock, account, copies, editor, saver, online } = begin();
  account.projects.set('p', { revision: 'theirs', text: 'theirs', uses: [] });
  editor.edit('a');
  await clock.to(10);
  editor.edit('b');
  await clock.to(300);
  expect([saver.state, online(), copies.text(), account.saves.length]).toEqual([{ is: 'asks', why: 'newer' }, 'theirs', 'b', 1]);
  expect([await saver.now(), account.saves.length, online()]).toEqual([false, 2, 'theirs']);
  account.deleted = true;
  expect([await saver.now(), saver.state]).toEqual([false, { is: 'asks', why: 'deleted' }]);
});

it('moves to a new project when the GM keeps theirs', async () => {
  const { clock, account, copies, editor, saver, online } = begin();
  account.projects.set('p', { revision: 'theirs', text: 'theirs', uses: [] });
  editor.edit('a');
  await clock.to(10);
  saver.moveTo('q');
  expect([await saver.now(), online(), online('q'), account.saves[1].from, [...copies.all.keys()], saver.state.is, saver.id]).toEqual([true, 'theirs', 'a', [''], [], 'saved', 'q']);
});

it('knows which pictures the account has', async () => {
  const { clock, account, editor } = begin();
  account.picture = (h) => (h === 'big' ? 'space' : null);
  account.pictures.add('old');
  editor.uses = ['a', 'big', 'old', 'gone'];
  editor.lacks.add('gone');
  for (const t of [10, 20, 30]) { editor.edit(`t${t}`); await clock.to(t); }
  expect(editor.onlineThen).toEqual(['', 'a,old', 'a,old']);
});

it('tries again when only a picture was lost', async () => {
  const { clock, account, editor, saver, online } = begin();
  account.picture = () => 'offline';
  editor.uses = ['a'];
  editor.edit('x');
  await clock.to(10);
  expect([saver.state.is, online(), editor.done]).toEqual(['offline', 'x', []]);
  account.picture = () => null;
  await clock.to(40);
  expect([saver.state.is, editor.done, [...account.pictures]]).toEqual(['saved', ['x'], ['a']]);
});

it('asks the account also when a lost save was undone', async () => {
  const { clock, account, editor, saver, online } = begin();
  account.save1 = ['lost'];
  editor.edit('a');
  await clock.to(10);
  editor.edit('start');
  expect([await saver.now(), online(), saver.state.is]).toEqual([true, 'start', 'saved']);
});

it('saves online when it is asked while only the copy is being written', async () => {
  const { clock, account, editor, saver, copies, online } = begin();
  account.save1 = ['login'];
  editor.edit('a');
  await clock.to(10);
  let go!: () => void;
  const write = copies.write.bind(copies), wait = new Promise<void>((r) => (go = r));
  copies.write = async (c) => { await wait; return write(c); };
  editor.edit('b');
  await clock.to(20);
  const saved = saver.now();
  go();
  expect([await saved, online(), copies.text()]).toEqual([true, 'b', null]);
});

it('comes back by itself', async () => {
  const { clock, account, editor, states, copies } = begin();
  account.always = 'offline';
  editor.edit('a');
  await clock.to(20);
  editor.edit('b');
  await clock.to(35);
  expect([states, copies.text(), account.saves.length]).toEqual([['saving', 'offline'], 'b', 1]);
  account.always = null;
  await clock.to(40);
  expect([account.saves.map((s) => [s.at, s.text]), states]).toEqual([[[10, 'a'], [40, 'b']], ['saving', 'offline', 'saving', 'saved']]);
});

it('waits longer and longer', async () => {
  const { clock, account, editor } = begin();
  account.always = 'offline';
  editor.edit('a');
  await clock.to(600);
  expect(account.saves.map((s) => s.at)).toEqual([10, 40, 100, 220, 340, 460, 580]);
});

it.each(['login', 'other-account', 'projects', 'space', 'ceiling', 'large', 'bad'] as const)('waits at %s until it is asked again', async (trouble) => {
  const { clock, account, editor, saver, copies, online } = begin();
  account.always = trouble;
  editor.edit('a');
  await clock.to(10);
  editor.edit('b');
  await clock.to(600);
  expect([saver.state, account.saves.length, copies.text(), online()]).toEqual([trouble === 'login' || trouble === 'other-account' ? { is: trouble } : { is: 'refused', why: trouble }, 1, 'b', 'start']);
  account.always = null;
  expect([await saver.now(), online(), copies.text()]).toEqual([true, 'b', null]);
});

it('saves online also when the browser keeps nothing', async () => {
  const { clock, account, copies, editor, saver, online } = begin();
  copies.full = true;
  editor.edit('a');
  await clock.to(10);
  expect([online(), saver.state.is]).toEqual(['a', 'saved']);
  account.always = 'offline';
  editor.edit('b');
  await clock.to(20);
  expect([saver.state.is, saver.kept]).toEqual(['offline', false]);
  copies.full = false;
  editor.edit('c');
  await clock.to(31);
  expect([saver.state.is, saver.kept]).toEqual(['offline', true]);
});

it('puts a second press into the next round', async () => {
  const { account, editor, saver, online } = begin();
  let go!: () => void;
  account.hold = new Promise((r) => (go = r));
  editor.edit('a');
  const one = saver.now();
  await settle();
  const same = saver.now();
  editor.edit('b');
  const two = saver.now();
  // What is begun after the press isn't in it.
  editor.edit('half');
  editor.busy = true;
  go();
  expect([await one, await same, await two, online(), account.saves.map((s) => s.text), editor.done]).toEqual([true, true, true, 'b', ['a', 'b'], ['a', 'b']]);
});

it('counts a change made while saving as unsaved', async () => {
  const { clock, account, editor, saver, copies, online } = begin();
  let go!: () => void;
  account.hold = new Promise((r) => (go = r));
  editor.edit('a');
  await clock.to(10);
  editor.edit('b');
  go();
  await settle();
  expect([saver.state.is, online(), copies.text()]).toEqual(['saving', 'a', 'a']);
  await clock.to(20);
  expect([saver.state.is, online(), copies.text()]).toEqual(['saved', 'b', null]);
});

it('leaves the copy when it is stopped', async () => {
  const { clock, account, editor, saver, copies, online } = begin();
  account.always = 'offline';
  editor.edit('a');
  await clock.to(10);
  editor.edit('b');
  await saver.stop();
  account.always = null;
  await clock.to(600);
  expect([online(), copies.text(), account.saves.length, await saver.now()]).toEqual(['start', 'b', 1, false]);
});

it('takes the copy away when a save ends after it was stopped', async () => {
  for (const later of [false, true]) {
    const { clock, account, editor, saver, copies, online } = begin();
    let go!: () => void;
    account.hold = new Promise((r) => (go = r));
    editor.edit('a');
    await clock.to(10);
    if (later) editor.edit('b');
    await saver.stop();
    editor.text = 'another project';
    editor.edits += 5;
    go();
    await settle();
    expect([online(), copies.text()]).toEqual(['a', later ? 'b' : null]);
  }
});

it('loses nothing, whatever the order', async () => {
  for (let seed = 1; seed <= 500; seed++) {
    let n = seed * 7919;
    const random = (k: number) => (n = (n * 48271) % 2147483647) % k;
    const { clock, account, copies, editor, saver } = begin({ saved: seed % 3 > 0 }), all = ['start'], told: string[] = [];
    /** Every text the account ever had from this window, in order. */
    const had: string[] = [], late: (() => void)[] = [], store = account.store.bind(account);
    account.store = (id, label, text) => { const r = store(id, label, text); if (text !== 'theirs') had.push(text); return r; };
    const save = account.save.bind(account);
    account.save = async (id, label, file) => {
      if (random(6) === 0) {
        // It arrives only later, and its answer never does.
        late.push(() => { try { account.store(id, label, dec(file)); } catch { /* refused */ } });
        throw new AccountError('offline');
      }
      return save(id, label, file);
    };
    let t = 0, asked = false;
    for (let step = 0; step < 30; step++) {
      switch (random(10)) {
        case 0: case 1: case 2: { const text = `e${step}`; all.push(text); editor.edit(text); break; }
        case 3: await saver.now(); break;
        case 4: account.save1.push('lost'); break;
        case 5: late.shift()?.(); break;
        case 6: account.always = random(2) ? 'offline' : null; break;
        case 7: if (random(4) === 0 && account.projects.has('p')) { account.projects.set('p', { revision: `theirs${step}`, text: 'theirs', uses: [] }); } break;
        case 8: editor.edit(all[random(all.length)]); break;
        default: t += random(45); await clock.to(t);
      }
      // What counts as saved is there, or something newer of this window, or somebody else's work.
      for (const text of editor.done.slice(told.length)) { told.push(text); expect(had, `seed ${seed}`).toContain(text); }
      if (saver.state.is === 'saved') expect(account.projects.get('p')!.text === editor.text || account.projects.get('p')!.text === 'theirs', `seed ${seed} step ${step}`).toBe(true);
      if (saver.state.is === 'asks') asked = true;
      if (asked && !account.projects.get('p')?.text.startsWith('theirs')) expect(account.projects.get('p')!.revision.startsWith('theirs')).toBe(false);
    }
    await saver.stop();
    if (editor.unsaved()) expect(copies.text(), `seed ${seed}`).toBe(editor.text);
    // Whoever goes on with the copy is asked only about somebody else's work.
    const copy = copies.all.get('p'), there = account.projects.get('p');
    while (late.length) late.shift()!();
    const now = account.projects.get('p');
    if (copy && now && !now.text.startsWith('theirs') && now === there) expect([...copy.from, copy.revision], `seed ${seed}`).toContain(now.revision);
  }
}, 30_000);
