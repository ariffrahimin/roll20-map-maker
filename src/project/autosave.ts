import type { Platform } from '../platform/types';

export const AUTOSAVE_KEY = 'autosave.battlemap';

function same(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Periodically writes the open map to app storage while it has unsaved changes. */
export class Autosaver {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last: Uint8Array | null = null;

  constructor(
    private platform: Platform,
    private getSnapshot: () => Uint8Array,
    private isDirty: () => boolean,
    private intervalMs = 60_000,
  ) {}

  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Writes a snapshot if there are unsaved changes since the last one. Returns whether it wrote. */
  async tick(): Promise<boolean> {
    if (!this.isDirty()) return false;
    const snap = this.getSnapshot();
    if (same(this.last, snap)) return false;
    await this.platform.appDataWrite(AUTOSAVE_KEY, snap);
    this.last = snap;
    return true;
  }

  static async restore(platform: Platform): Promise<Uint8Array | null> {
    const data = await platform.appDataRead(AUTOSAVE_KEY);
    return data && data.length > 0 ? data : null;
  }

  async clear(): Promise<void> {
    this.last = null;
    await this.platform.appDataWrite(AUTOSAVE_KEY, new Uint8Array());
  }
}
