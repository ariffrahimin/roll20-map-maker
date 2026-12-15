import type { Platform } from '../platform/types';

export const AUTOSAVE_KEY = 'autosave.mapproject';
export const AUTOSAVE_META_KEY = 'autosave-project.json';
/** Written by versions before projects; offered for restore as a one-map project. */
export const LEGACY_AUTOSAVE_KEY = 'autosave.battlemap';

function same(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Periodically writes the open project to app storage while it has unsaved changes. */
export class Autosaver {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last: Uint8Array | null = null;
  private lastPath: string | null = null;

  constructor(
    private platform: Platform,
    private getSnapshot: () => Uint8Array,
    private isDirty: () => boolean,
    private getPath: () => string | null,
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
    const path = this.getPath();
    if (same(this.last, snap) && path === this.lastPath) return false;
    await this.platform.appDataWrite(AUTOSAVE_KEY, snap);
    await this.platform.appDataWrite(AUTOSAVE_META_KEY, new TextEncoder().encode(JSON.stringify({ path })));
    this.last = snap;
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
    this.last = null;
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
