import type { Platform } from '../platform/types';
import { PackError, isPackId, readPack, type Pack } from './packFile';

/** How long to wait before files that couldn't be opened are tried again, in ms: a virus scanner may have them for a moment. */
const WAITS = [100, 400, 1500];

/** Kept packs are the app's own files with names like this. */
const PREFIX = 'pack-', END = '.zip';
const fileOf = (id: string) => PREFIX + id + END;

export interface KeptPack {
  id: string;
  /** 'newer': only a later version of the app can use it. 'held': its file couldn't be opened, and may be whole. */
  state: 'ok' | 'damaged' | 'newer' | 'held';
  pack: Pack | null;
  /** The app version it needs, when it is 'newer' and says so. */
  needs?: string;
  /** Of its file, in bytes; 0 when it couldn't be opened. */
  size: number;
}

/** The art packs on this computer. */
export class PackStore {
  private packs: KeptPack[] = [];
  /** Kept or removed since the start: what was read from the disk about these is out of date. */
  private touched = new Set<string>();

  constructor(
    private readonly platform: Pick<Platform, 'appDataList' | 'appDataRead' | 'appDataWrite' | 'appDataDelete'>,
    private readonly appVersion: string,
    private readonly wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  ) {}

  /** Reads what is on the computer. Never rejects: what is wrong with a pack is in its `state`. */
  async load(): Promise<void> {
    let held: string[] | null = null;
    for (const ms of [0, ...WAITS]) {
      if (ms) await this.wait(ms);
      held ??= await this.platform.appDataList(PREFIX).then((all) => all.filter((k) => k.endsWith(END)).map((k) => k.slice(PREFIX.length, -END.length)).filter(isPackId), () => null);
      if (!held) continue;
      const tried: string[] = held;
      held = [];
      for (const id of tried) if (!(await this.loadOne(id))) held.push(id);
      if (!held.length) return;
    }
    for (const id of held ?? []) if (!this.touched.has(id)) this.packs.push({ id, state: 'held', pack: null, size: 0 });
  }

  /** False when its file couldn't be opened. */
  private async loadOne(id: string): Promise<boolean> {
    let file: Uint8Array | null;
    try {
      file = await this.platform.appDataRead(fileOf(id));
    } catch {
      return false;
    }
    if (file && !this.touched.has(id)) this.packs.push(this.read(id, file));
    return true;
  }

  private read(id: string, file: Uint8Array): KeptPack {
    const size = file.length;
    try {
      const pack = readPack(file, this.appVersion);
      return pack.info.id === id ? { id, state: 'ok', pack, size } : { id, state: 'damaged', pack: null, size };
    } catch (e) {
      const { kind, needs } = e as PackError;
      return { id, state: kind, pack: null, ...(needs ? { needs } : {}), size };
    }
  }

  list(): readonly KeptPack[] {
    return this.packs;
  }

  /** Keeps a pack, in place of an older version of it. Rejects, with nothing changed, when it can't be read or written. */
  async keep(zip: Uint8Array): Promise<Pack> {
    const pack = readPack(zip, this.appVersion), { id } = pack.info;
    await this.platform.appDataWrite(fileOf(id), zip);
    this.touched.add(id);
    const now: KeptPack = { id, state: 'ok', pack, size: zip.length };
    this.packs = this.packs.some((k) => k.id === id) ? this.packs.map((k) => (k.id === id ? now : k)) : [...this.packs, now];
    return pack;
  }

  /** Rejects, with nothing changed, when its file can't be deleted. */
  async remove(id: string): Promise<void> {
    await this.platform.appDataDelete(fileOf(id));
    this.touched.add(id);
    this.packs = this.packs.filter((k) => k.id !== id);
  }
}
