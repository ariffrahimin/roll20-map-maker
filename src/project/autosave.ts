import type { Platform } from '../platform/types';

export const AUTOSAVE_KEY = 'autosave.mapproject';
export const AUTOSAVE_META_KEY = 'autosave-project.json';
/** Written by versions before projects; offered for restore as a one-map project. */
export const LEGACY_AUTOSAVE_KEY = 'autosave.battlemap';

/** Periodically writes the open project to app storage while it has unsaved changes. */
export class Autosaver {
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The project revision last written; null when nothing is written since the last clear. */
  private lastRevision: number | null = null;
  private lastPath: string | null = null;

  constructor(
    private platform: Platform,
    private getSnapshot: () => Uint8Array,
    private isDirty: () => boolean,
    private getPath: () => string | null,
    /** Moves on every change to the project; the snapshot is only taken when it has moved. */
    private getRevision: () => number,
    private intervalMs = 60_000,
  ) {}

  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  /** Another time between copies, counted from now; it doesn't start the timer. */
  setInterval(ms: number): void {
    this.intervalMs = ms;
    if (this.timer) this.start();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Writes a snapshot if there are unsaved changes since the last one. Returns whether it wrote. */
  async tick(): Promise<boolean> {
    if (!this.isDirty()) return false;
    const revision = this.getRevision();
    const path = this.getPath();
    if (revision === this.lastRevision && path === this.lastPath) return false;
    const snap = this.getSnapshot();
    await this.platform.appDataWrite(AUTOSAVE_KEY, snap);
    await this.platform.appDataWrite(AUTOSAVE_META_KEY, new TextEncoder().encode(JSON.stringify({ path })));
    this.lastRevision = revision;
    this.lastPath = path;
    return true;
  }

  static async restore(platform: Platform): Promise<{ data: Uint8Array; path: string | null; legacy: boolean } | null> {
    const data = await platform.appDataRead(AUTOSAVE_KEY);
    if (data && data.length > 0) return { data, path: await readPath(platform), legacy: false };
    const old = await platform.appDataRead(LEGACY_AUTOSAVE_KEY);
    return old && old.length > 0 ? { data: old, path: null, legacy: true } : null;
  }

  async clear(): Promise<void> {
    this.lastRevision = null;
    this.lastPath = null;
    await Promise.all([AUTOSAVE_KEY, AUTOSAVE_META_KEY, LEGACY_AUTOSAVE_KEY].map((key) => this.platform.appDataWrite(key, new Uint8Array())));
  }
}

async function readPath(platform: Platform): Promise<string | null> {
  try {
    const raw = await platform.appDataRead(AUTOSAVE_META_KEY);
    if (!raw || raw.length === 0) return null;
    const path = (JSON.parse(new TextDecoder().decode(raw)) as { path?: unknown }).path;
    return typeof path === 'string' ? path : null;
  } catch {
    return null;
  }
}
