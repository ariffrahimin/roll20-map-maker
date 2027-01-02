import { AccountError, type SaveLabel, type Trouble } from '../../../src/account/api';
import type { Copy } from '../../../src/account/copies';
import type { ProjectSaver, Snapshot, Source } from '../../../src/account/saver';

export const enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** A clock that the test moves. */
export class Clock {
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
export const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** An account that keeps the server's rules. */
export class Account {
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

export class Kept {
  all = new Map<string, Copy>();
  full = false;
  writes = 0;
  async write(c: Copy, key = c.project) { this.writes++; if (this.full) throw new Error('full'); this.all.set(key, c); }
  async drop(id: string) { this.all.delete(id); }
  private openings = 0;
  opening() {
    const n = ++this.openings, key = (id: string) => (n === 1 ? id : `${id}#${n}`);
    return {
      write: (c: Copy) => this.write(c, key(c.project)),
      drop: async (id: string) => void this.all.delete(key(id)),
    };
  }
  /** What is kept of a project, by opening. */
  texts = (id = 'p') => [...this.all].filter(([k]) => k.split('#')[0] === id).map(([, c]) => dec(c.file));
  text = (id = 'p') => this.texts(id).at(-1) ?? null;
}

/** What is open in the editor: its text stands for the map. */
export class Editor implements Source {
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
