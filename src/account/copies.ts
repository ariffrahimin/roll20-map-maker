import type { Platform } from '../platform/types';
import { frame, unframe } from './frame';

/** A project as it is in this browser because the account hasn't got it all. */
export interface Copy {
  project: string;
  name: string;
  /** The revisions online that it may replace. */
  from: string[];
  /** Its own: when the account has this one, the copy holds nothing that the account lacks, but perhaps pictures. */
  revision: string;
  /** When it was made, by this computer's clock. */
  at: number;
  /** With the GM's own pictures. */
  file: Uint8Array;
}

/** A copy that was left behind: of which window, and which of the projects it opened one after the other. */
export type LeftCopy = Copy & { window: string; opening: string };

/** Where one opening of a project keeps its copy: nothing else writes there. */
export interface Shelf {
  /** Rejects when the browser has no room for it, or keeps nothing at all. */
  write(c: Copy): Promise<void>;
  drop(project: string): Promise<void>;
}

const LOCK = 'map-maker:';

/** Names this window, for as long as it is open. */
export function holdWindow(): string {
  const id = crypto.randomUUID();
  void navigator.locks?.request(LOCK + id, () => new Promise<void>(() => {}));
  return id;
}

/** The windows that are open now in this browser. */
export async function openWindows(): Promise<Set<string>> {
  const held = (await navigator.locks?.query())?.held ?? [];
  return new Set(held.flatMap(({ name }) => (name?.startsWith(LOCK) ? name.slice(LOCK.length) : [])));
}

/** The copies of one account in this browser: one at most for each time that a window opens a project. */
export class Copies {
  private readonly all: string;
  private readonly watched = new Set<string>();
  private openings = 0;

  constructor(
    private readonly store: Pick<Platform, 'appDataList' | 'appDataRead' | 'appDataWrite' | 'appDataDelete'>,
    account: string,
    readonly window: string,
    private readonly open: () => Promise<ReadonlySet<string>> = openWindows,
  ) {
    this.all = `account:${account}:copy:`;
  }

  /** A place for the project that is opened now: whatever waits here of an earlier time stays as it is. */
  opening(): Shelf {
    const opening = String(++this.openings), key = (project: string) => this.key({ project, window: this.window, opening });
    return {
      write: ({ file, ...label }) => this.store.appDataWrite(key(label.project), frame(label, file)),
      drop: (project) => this.store.appDataDelete(key(project)),
    };
  }

  async discard(c: LeftCopy): Promise<void> {
    await this.store.appDataDelete(this.key(c));
  }

  /** The copies that no other window works on, the newest first. */
  async left(): Promise<LeftCopy[]> {
    const open = await this.open(), out: LeftCopy[] = [];
    for (const key of await this.store.appDataList(this.all)) {
      const [, window, opening] = key.slice(this.all.length).split(':');
      if (window !== this.window && open.has(window)) continue;
      try {
        const { label, file } = unframe((await this.store.appDataRead(key))!);
        out.push({ ...(label as unknown as Omit<Copy, 'file'>), file, window, opening });
      } catch {
        // Gone meanwhile, or not whole.
      }
    }
    return out.sort((a, b) => b.at - a.at);
  }

  /** Calls back each time a window closes that has a copy now: `left` gives it then. */
  async whenOneCloses(call: () => void): Promise<void> {
    const open = await this.open();
    for (const key of await this.store.appDataList(this.all)) {
      const window = key.slice(this.all.length).split(':')[1];
      if (window === this.window || !open.has(window) || this.watched.has(window)) continue;
      this.watched.add(window);
      // Its lock can be had once it is gone.
      void navigator.locks.request(LOCK + window, () => {}).then(() => { this.watched.delete(window); call(); }, () => this.watched.delete(window));
    }
  }

  private key({ project, window, opening }: Pick<LeftCopy, 'project' | 'window' | 'opening'>): string {
    return `${this.all}${project}:${window}:${opening}`;
  }
}
