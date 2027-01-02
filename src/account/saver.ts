import { AccountError, type AccountApi, type Trouble } from './api';
import type { Shelf } from './copies';

/** The open project at one moment. */
export interface Snapshot {
  /** `zip` without pictures, `copy` with those of the GM's own that the account lacks. */
  files: Promise<{ zip: Uint8Array; copy: Uint8Array }>;
  /** The GM's own pictures in it, by SHA-256. */
  uses: string[];
  name: string;
  maps: number;
  revision: number;
  /** This state is saved. */
  done(): void;
}

/** What the saver needs of the open project. */
export interface Source {
  /** Moves on every change, never back. */
  revision(): number;
  /** Whether it is another than what was last `done`. */
  unsaved(): boolean;
  /** Whether something is half done, such as a drag. */
  midway(): boolean;
  /** `online`: pictures that the account has. In a hurry the files have to be ready at once. */
  take(online: ReadonlySet<string>, hurry: boolean): Snapshot;
  picture(hash: string): Uint8Array | undefined;
}

type Refused = 'projects' | 'space' | 'ceiling' | 'large' | 'kind' | 'bad';

export type SaveState =
  | { is: 'saved' | 'saving' | 'offline' | 'login' | 'other-account' }
  /** The project online is somebody's newer one, or gone. */
  | { is: 'asks'; why: 'newer' | 'deleted' }
  /** With `picture` only that one is missing, and the project goes on being saved. */
  | { is: 'refused'; why: Refused; picture?: string };

export interface Clock {
  now(): number;
  /** Calls `f` after a while, unless what it gives back is called first. */
  after(ms: number, f: () => void): () => void;
}

const AFTER_LAST = 10_000, AFTER_FIRST = 30_000, MIDWAY = 250, AGAIN = [30_000, 60_000, 120_000], AT_ONCE = 2;
/** The account reads 200 earlier revisions; nothing sent so long ago still comes in. */
const MOST_FROM = 150;

/** A new revision's name. */
export const fresh = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll('+', '-').replaceAll('/', '_').slice(0, 22);

/** Where a project is in the account: its id, the revision there or null for none yet, and if known the GM's own pictures it has. */
export interface Place {
  id: string;
  revision: string | null;
  /** In place of `revision`: all that it may replace. */
  from?: string[];
  online?: Iterable<string>;
}

interface Round { content: number; online: boolean; over: Promise<boolean> }
interface Press { snapshot: Snapshot; over: Promise<boolean>; end(saved: boolean): void }

/**
 * Saves the open project by itself: first as a copy in this browser, then in the account, which refuses it when it holds
 * something newer that isn't from this window. The copy goes once the account has everything.
 */
export class ProjectSaver {
  /** The project's id in the account. */
  id: string;
  private is: SaveState = { is: 'saved' };
  private listeners = new Set<() => void>();
  /** The revisions this window knows to be its own or to have been there: the last one stored, then those without an answer. */
  private from: string[];
  /** What was last sent, so that the same again is the same revision. */
  private sent: { content: number; revision: string } | null = null;
  private seen: number;
  private first: number | null = null;
  /** The first change that no copy in this browser was begun of. */
  private bare: number | null = null;
  /** What the account stored last was never `done`, such as with a picture that was refused. */
  private apart = false;
  private last = 0;
  private timer: (() => void) | null = null;
  private running: Round | null = null;
  private press: Press | null = null;
  private tries = 0;
  private againAt = 0;
  /** The GM's own pictures that the account is known to have. */
  private online: Set<string>;
  /** Pictures that were refused: not sent again until the GM saves. */
  private refused = new Map<string, Refused>();
  /** The state that the copy in this browser holds. */
  private copyOf: number | null = null;
  /** The newest state that a copy was begun of: no older one takes its place. */
  private newest: Snapshot | null = null;
  /** The last copy could not be written. */
  noCopy = false;
  /** The project whose copy goes once there is one of the new project. */
  private leftBehind: string | null = null;
  /** Writes of the copy, one after the other. */
  private writing: Promise<unknown> = Promise.resolve();
  /** Once stopped, the state at that moment. */
  private ended: number | null = null;

  constructor(
    private readonly source: Source,
    place: Place,
    private readonly api: Pick<AccountApi, 'save' | 'sendPicture'>,
    private readonly copies: Shelf,
    private readonly clock: Clock,
  ) {
    this.id = place.id;
    this.from = place.from ?? [place.revision ?? ''];
    this.online = new Set(place.online);
    this.seen = source.revision();
    if (source.unsaved()) this.note();
  }

  get state(): SaveState {
    return this.is;
  }

  onState(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Whether this browser holds the project as it is now. */
  get kept(): boolean {
    return this.copyOf === this.content;
  }

  /** For another saver that goes on with the same project. */
  get place(): Place {
    return { id: this.id, revision: null, from: [...this.from], online: this.online };
  }

  private get content(): number {
    return this.ended ?? this.source.revision();
  }

  private set(state: SaveState): void {
    this.is = state;
    for (const cb of [...this.listeners]) cb();
  }

  /** Something may have changed. */
  changed(): void {
    if (this.ended !== null || this.source.revision() === this.seen) return;
    this.note();
  }

  private note(): void {
    this.seen = this.source.revision();
    this.last = this.clock.now();
    this.first ??= this.last;
    this.bare ??= this.last;
    if (this.is.is === 'saved') this.set({ is: 'saving' });
    this.plan();
  }

  /** Whether it waits for the GM, or for a connection. */
  private get held(): boolean {
    const s = this.is;
    return !(s.is === 'saved' || s.is === 'saving' || (s.is === 'refused' && !!s.picture));
  }

  /** Whether the account may have another state than the one that is open. */
  private get needed(): boolean {
    return this.source.unsaved() || this.from.length > 1 || this.apart;
  }

  /** Whether the account or this browser holds the project as it is now. */
  get safe(): boolean {
    return !this.needed || this.kept;
  }

  private plan(): void {
    this.timer?.();
    this.timer = null;
    if (this.ended !== null) return;
    if (this.running) {
      // However long that takes, this browser keeps what is done meanwhile.
      if (!this.running.online || this.bare === null) return;
      const copy = () => {
        if (this.source.midway()) this.timer = this.clock.after(MIDWAY, copy);
        else void this.keep(this.take(), fresh());
      };
      this.timer = this.clock.after(Math.max(0, Math.min(this.last + AFTER_LAST, this.bare + AFTER_FIRST) - this.clock.now()), copy);
      return;
    }
    const due = this.first === null ? Infinity : Math.min(this.last + AFTER_LAST, this.first + AFTER_FIRST);
    const again = this.is.is === 'offline' ? this.againAt : Infinity, at = Math.min(due, again);
    if (at === Infinity) return;
    const look = () => {
      // Half a drag must not be saved: undoing it would be another step than the GM made.
      if (this.source.midway()) this.timer = this.clock.after(MIDWAY, look);
      else if (again <= this.clock.now()) void this.start(this.take());
      else if (this.held) void this.start(this.take(), false);
      else if (this.needed) void this.start(this.take());
      else this.settle();
    };
    this.timer = this.clock.after(Math.max(0, at - this.clock.now()), look);
  }

  /** Nothing is left to save: it was undone. */
  private settle(): void {
    this.first = null;
    void this.dropCopy(this.id);
    this.set({ is: 'saved' });
  }

  /**
   * Saves at once, whatever was wrong before. What is half done should be finished first. True once the account has
   * everything as it was at this call.
   */
  now(hurry = false): Promise<boolean> {
    if (this.ended !== null) return Promise.resolve(false);
    this.refused.clear();
    const { running } = this;
    if (!running) return this.needed ? this.start(this.take(hurry)) : Promise.resolve(true);
    if (!this.press && running.online && running.content === this.source.revision()) return running.over;
    if (!this.press) {
      let end!: (saved: boolean) => void;
      const over = new Promise<boolean>((r) => (end = r));
      this.press = { snapshot: this.take(hurry), over, end };
    } else this.press.snapshot = this.take(hurry);
    if (hurry && running.content !== this.source.revision() && !this.kept) void this.keep(this.press.snapshot, fresh());
    return this.press.over;
  }

  /** From here on it is another project, which the account doesn't have yet. */
  moveTo(id: string): void {
    const before = this.id;
    this.id = id;
    this.from = [''];
    this.sent = null;
    this.apart = false;
    this.copyOf = this.newest = null;
    this.first = this.bare = this.last = this.clock.now();
    this.set({ is: 'saving' });
    this.plan();
    this.leftBehind = before;
  }

  /** Ends it. What the account hasn't got stays as a copy in this browser; a save that is on its way goes on. */
  async stop(): Promise<void> {
    if (this.ended !== null) return;
    this.timer?.();
    const { running } = this, content = this.source.revision();
    // The round that runs has written the copy, or is about to.
    const snapshot = this.needed && !(running?.content === content) ? this.take(true) : null;
    this.ended = content;
    if (snapshot) void this.keep(snapshot, fresh());
    await this.writing;
  }

  private take(hurry = false): Snapshot {
    return this.source.take(this.online, hurry);
  }

  private start(snapshot: Snapshot, online = true): Promise<boolean> {
    this.timer?.();
    this.timer = null;
    if (snapshot.revision === this.source.revision()) this.first = null;
    const over = (online ? this.round(snapshot) : this.keep(snapshot, fresh()).then(() => false)).then((saved) => {
      this.running = null;
      const { press } = this;
      this.press = null;
      if (this.ended !== null) press?.end(false);
      else if (press) void this.start(press.snapshot).then(press.end);
      else this.plan();
      return saved;
    });
    this.running = { content: snapshot.revision, online, over };
    this.plan();
    return over;
  }

  /** Writes the copy; whether that worked is in `kept`. */
  private keep(snapshot: Snapshot, revision: string, from = [...this.from]): Promise<void> {
    if (snapshot.revision === this.source.revision()) this.bare = null;
    this.newest = snapshot;
    const { id } = this, { name, files } = snapshot, at = this.clock.now();
    const write = this.writing.then(async () => {
      try {
        await this.copies.write({ project: id, name, from, revision, at, file: (await files).copy });
        this.copyOf = snapshot.revision;
        this.tellCopy(false);
        if (this.leftBehind) await this.copies.drop(this.leftBehind);
      } catch {
        this.copyOf = null;
        this.tellCopy(true);
      }
      this.leftBehind = null;
    });
    this.writing = write;
    return write;
  }

  private tellCopy(none: boolean): void {
    if (this.noCopy === none) return;
    this.noCopy = none;
    this.set(this.is);
  }

  private dropCopy(id: string): Promise<unknown> {
    this.copyOf = this.newest = null;
    return (this.writing = this.writing.then(() => this.copies.drop(id)).catch(() => {}));
  }

  private async round(snapshot: Snapshot): Promise<boolean> {
    const { id } = this, { name, maps, uses, revision: content } = snapshot;
    const revision = this.sent?.content === content ? this.sent.revision : fresh(), others = this.from.filter((r) => r !== revision);
    // Stored already, and only its pictures weren't.
    const before = others.length ? [others[0], ...others.slice(1).slice(-MOST_FROM)] : [revision];
    if (!(this.is.is === 'saving')) this.set({ is: 'saving' });
    this.sent = { content, revision };
    // From now on it may be there, whatever answer comes.
    this.from = [...new Set([...before, revision])];
    await (this.newest && this.newest.revision > content ? this.keep(this.newest, fresh()) : this.keep(snapshot, revision, before));
    if (this.id !== id) return false;
    let wrong: SaveState | null;
    try {
      const { lacking } = await this.api.save(id, { from: before, revision, name, maps, uses }, (await snapshot.files).zip);
      if (this.id !== id) return false;
      this.from = [revision];
      this.apart = true;
      for (const hash of uses) if (!lacking.includes(hash)) this.online.add(hash);
      wrong = await this.sendPictures(lacking);
    } catch (e) {
      wrong = stateOf(e);
    }
    if (this.id !== id) return false;
    if (wrong?.is === 'offline') this.againAt = this.clock.now() + AGAIN[Math.min(this.tries++, AGAIN.length - 1)];
    else this.tries = 0;
    if (!wrong) {
      this.apart = false;
      snapshot.done();
      // What changed meanwhile is in neither: the copy stays until the next one takes its place.
      if (this.content === content && !this.press) await this.dropCopy(id);
    }
    if (this.ended === null) this.set(wrong ?? { is: this.first !== null || this.press ? 'saving' : 'saved' });
    return !wrong;
  }

  /** Sends pictures; the first trouble, or null. One that is refused doesn't keep the others. */
  private async sendPictures(lacking: string[]): Promise<SaveState | null> {
    const left = [...lacking];
    let wrong: SaveState | null = null;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let hash = left.shift(); hash !== undefined; hash = left.shift()) {
        const bytes = this.refused.has(hash) ? undefined : this.source.picture(hash);
        if (!bytes) continue; // refused before, or missing here too
        try {
          await this.api.sendPicture(hash, bytes);
          this.online.add(hash);
        } catch (e) {
          const state = stateOf(e);
          if (state.is === 'refused') this.refused.set(hash, state.why);
          else {
            wrong = state;
            left.length = 0;
          }
        }
      }
    }));
    const picture = lacking.find((h) => this.refused.has(h));
    return wrong ?? (picture === undefined ? null : { is: 'refused', why: this.refused.get(picture)!, picture });
  }
}

function stateOf(e: unknown): SaveState {
  const kind: Trouble = e instanceof AccountError ? e.kind : 'offline';
  switch (kind) {
    case 'offline': case 'login': case 'other-account': return { is: kind };
    case 'newer': return { is: 'asks', why: 'newer' };
    case 'deleted': case 'not-found': return { is: 'asks', why: 'deleted' };
    default: return { is: 'refused', why: kind };
  }
}
