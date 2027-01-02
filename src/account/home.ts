import type { ProjectSession } from '../project/session';
import type { AccountApi } from './api';
import type { Copies, LeftCopy } from './copies';
import { ProjectSaver, type Clock, type Place, type SaveState, type Source } from './saver';

/** Where the open project lives when that isn't a file. */
export interface ProjectHome {
  /** Of the open project. */
  readonly state: SaveState;
  onState(cb: () => void): () => void;
  /** Another project is open now: `place` is where it is in the account, null for a new one. */
  adopt(s: ProjectSession | null, place?: Place | null): void;
  /** The GM asks for it: true once the account has everything. */
  save(): Promise<boolean>;
  /**
   * Right before another project takes the place of the open one, which must come with the next `adopt`, or else `stay`.
   * False only when neither the account nor the browser could keep it and the GM chose to stay.
   */
  leave(): Promise<boolean>;
  /** The open project stays after all. */
  stay(): void;
}

export interface HomeNeeds {
  source(s: ProjectSession): Source;
  /** Ends what is half done or being typed, so that it is saved whole. */
  finish(): void;
  api: Pick<AccountApi, 'save' | 'sendPicture'>;
  copies: Pick<Copies, 'write' | 'drop' | 'discard' | 'window'>;
  clock: Clock;
  /** The work would be lost: whether the GM stays with it. */
  askToStay(name: string): Promise<boolean>;
}

const LEAVE_WAIT = 10_000;

/** Keeps the open project in the account, one after the other. */
export class AccountHome implements ProjectHome {
  private open: { session: ProjectSession; source: Source; saver: ProjectSaver } | null = null;
  private listeners = new Set<() => void>();
  /** How often the GM asked for a save: what is wrong then is told again. */
  presses = 0;

  constructor(private readonly needs: HomeNeeds) {}

  get state(): SaveState {
    return this.open?.saver.state ?? { is: 'saved' };
  }

  onState(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Whether this browser had no room for a copy, or keeps nothing at all. */
  get noCopy(): boolean {
    return this.open?.saver.noCopy ?? false;
  }

  /** The open project's id in the account. */
  get id(): string | null {
    return this.open?.saver.id ?? null;
  }

  adopt(s: ProjectSession | null, place: Place | null = null): void {
    this.open = null;
    if (s) this.start(s, place ?? { id: crypto.randomUUID(), revision: null });
    this.tell();
  }

  private start(session: ProjectSession, place: Place): void {
    const { copies, api, clock } = this.needs, source = this.needs.source(session);
    const saver: ProjectSaver = new ProjectSaver(source, place, api, {
      write: (c) => copies.write(c),
      // A save may come in after its project was closed and opened again: the copy is no longer about that one.
      drop: async (id) => { if (this.open?.saver === saver || this.open?.saver.id !== id) await copies.drop(id); },
    }, clock);
    this.open = { session, source, saver };
    saver.onState(() => { if (this.open?.saver === saver) this.tell(); });
  }

  private tell(): void {
    for (const cb of [...this.listeners]) cb();
  }

  /** The project may have changed. */
  changed(): void {
    this.open?.saver.changed();
  }

  save(): Promise<boolean> {
    this.presses++;
    return this.saveNow();
  }

  /** Saves without the GM asking. In a hurry, such as when the page is being closed, the copy is begun at once. */
  saveNow(hurry = false): Promise<boolean> {
    if (!this.open) return Promise.resolve(true);
    this.needs.finish();
    return this.open.saver.now(hurry);
  }

  async leave(): Promise<boolean> {
    for (;;) {
      if (!this.open) return true;
      const { session, source, saver } = this.open, { clock } = this.needs, saved = this.saveNow();
      await Promise.race([saved, new Promise<void>((r) => void clock.after(LEAVE_WAIT, r))]);
      const at = source.revision();
      await saver.stop();
      if (source.revision() === at) {
        if (!source.unsaved() || saver.kept || !(await this.needs.askToStay(session.name))) return true;
        this.stay();
        return false;
      }
      this.stay();
    }
  }

  stay(): void {
    if (this.open) this.start(this.open.session, this.open.saver.place);
    this.tell();
  }

  /** Ends the open project's place without keeping what the account lacks. */
  async giveUp(): Promise<void> {
    if (!this.open) return;
    const { saver } = this.open;
    await saver.stop();
    await this.needs.copies.drop(saver.id).catch(() => {});
  }

  /** The open project becomes another one in the account, under another name. */
  keepAsCopy(): Promise<boolean> {
    if (!this.open) return Promise.resolve(false);
    const { session, saver } = this.open;
    session.renameProject(`${session.name} (copy)`);
    saver.moveTo(crypto.randomUUID());
    return this.saveNow();
  }

  /** Opens the project of a copy; the copy goes once the work is safe elsewhere. */
  async goOn(s: ProjectSession, copy: LeftCopy): Promise<void> {
    this.adopt(s, { id: copy.project, revision: null, from: [...copy.from, copy.revision] });
    const { saver } = this.open!;
    // This window's own has been written over by then.
    if (((await this.saveNow()) || saver.kept) && copy.window !== this.needs.copies.window) await this.needs.copies.discard(copy).catch(() => {});
  }

  /** Whether closing the page now would lose work. Asking also has it kept. */
  atRisk(): boolean {
    if (!this.open) return false;
    const { source, saver } = this.open;
    this.needs.finish();
    if (!source.unsaved() || saver.kept) return false;
    void saver.now(true);
    return true;
  }
}
