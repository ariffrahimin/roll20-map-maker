import type { ProjectSession } from '../project/session';
import type { AccountApi } from './api';
import type { Copies, LeftCopy, Shelf } from './copies';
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
  /** Ends what is being typed, so that it is saved whole, and with `half` also what is half drawn. */
  finish(half: boolean): void;
  api: Pick<AccountApi, 'save' | 'sendPicture'>;
  copies: Pick<Copies, 'opening' | 'discard'>;
  clock: Clock;
  /** The work would be lost: whether the GM stays with it. */
  askToStay(name: string): Promise<boolean>;
}

const LEAVE_WAIT = 10_000, MIDWAY = 250;

/** Keeps the open project in the account, one after the other. */
export class AccountHome implements ProjectHome {
  private open: { session: ProjectSession; source: Source; saver: ProjectSaver; shelf: Shelf } | null = null;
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

  /** `before` has a copy of the same work, made when it was to be closed: it goes once there is another, or nothing to keep. */
  private start(session: ProjectSession, place: Place, before?: Shelf): void {
    const { copies, api, clock } = this.needs, source = this.needs.source(session), own = copies.opening();
    const shelf: Shelf = {
      async write(c) { await own.write(c); await before?.drop(c.project); },
      async drop(id) { await own.drop(id); await before?.drop(id); },
    };
    const saver = new ProjectSaver(source, place, api, shelf, clock);
    this.open = { session, source, saver, shelf };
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
    this.needs.finish(true);
    return this.open.saver.now(hurry);
  }

  /** Saves while the GM may go on: what is half drawn stays so, and is waited for where it can't be left out. */
  saveAlong(hurry = false): void {
    const { open } = this;
    if (!open) return;
    this.needs.finish(false);
    if (!open.source.midway()) void open.saver.now(hurry);
    else this.needs.clock.after(MIDWAY, () => { if (this.open === open) this.saveAlong(hurry); });
  }

  async leave(): Promise<boolean> {
    for (;;) {
      if (!this.open) return true;
      const { session, source, saver } = this.open, { clock } = this.needs, saved = this.saveNow();
      await Promise.race([saved, new Promise<void>((r) => void clock.after(LEAVE_WAIT, r))]);
      const at = source.revision();
      await saver.stop();
      if (source.revision() === at) {
        if (saver.safe || !(await this.needs.askToStay(session.name))) return true;
        this.stay();
        return false;
      }
      this.stay();
    }
  }

  stay(): void {
    if (this.open) this.start(this.open.session, this.open.saver.place, this.open.shelf);
    this.tell();
  }

  /** Ends the open project's place without keeping what the account lacks. */
  async giveUp(): Promise<void> {
    if (!this.open) return;
    const { saver, shelf } = this.open;
    await saver.stop();
    await shelf.drop(saver.id).catch(() => {});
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
    if ((await this.saveNow()) || saver.kept) await this.needs.copies.discard(copy).catch(() => {});
  }

  /** Whether closing the page now would lose work. Asking also has it kept. */
  atRisk(): boolean {
    if (!this.open) return false;
    const { saver } = this.open;
    this.needs.finish(true);
    if (saver.safe) return false;
    void saver.now(true);
    return true;
  }
}
