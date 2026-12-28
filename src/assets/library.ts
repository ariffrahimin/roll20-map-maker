import type { AssetId } from '../model/types';
import type { FolderRef, Platform } from '../platform/types';
import { describeArt, isPackArt } from './artRules';
import { STARTER_PROPS, STARTER_PX_PER_SQUARE, STARTER_ROOF_TEXTURES, STARTER_TEXTURES, starterSize } from './starterArt';
import type { AssetCategory, AssetMeta, StoredAsset } from './types';

/** Images wider or taller than this can't be uploaded to the GPU reliably. */
export const MAX_ASSET_SIDE = 8192;

export type Decoder = (bytes: Uint8Array) => Promise<{ width: number; height: number } | null>;

export interface RememberedFolder {
  folder: FolderRef;
  category: AssetCategory;
  pxPerSquare: number;
}

const FOLDERS_KEY = 'folders.json';
const enc = new TextEncoder();
const dec = new TextDecoder();

async function sha256hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const titleCase = (s: string) => s.replace(/(^|-)(\w)/g, (_m, sep: string, c: string) => (sep ? ' ' : '') + c.toUpperCase());

const same = (a: Uint8Array, b: Uint8Array): boolean => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));

/** What adding a folder did, in pictures. Those that were here already may have another size now, another kind, or both. */
export interface FolderResult {
  added: number;
  skipped: number;
  resized: number;
  moved: number;
}

/** All assets the editor can use: built-in starter art, art from packs, and user-imported and project-embedded images. */
export class AssetLibrary {
  private metas = new Map<AssetId, AssetMeta>();
  private data = new Map<AssetId, Uint8Array>();
  /** The other versions of pack pictures. */
  private more = new Map<AssetId, Uint8Array[]>();
  /** The pack each picture of an installed pack is from. */
  private installed = new Map<AssetId, string>();
  /** The GM's own pictures that a folder on this computer brought. What was said about that folder counts, not what a project says. */
  private fromFolder = new Set<AssetId>();
  /** The folder being read, if any: they are read one after the other. */
  private reading: Promise<unknown> = Promise.resolve();
  /** Off the lists, though a map or a step to undo may still use them. */
  private hidden = new Set<AssetId>();

  private listeners = new Set<() => void>();
  private swapListeners = new Set<(ids: AssetId[]) => void>();

  constructor(private platform: Platform, private decode: Decoder) {}

  /** Called after art comes in or goes, so the panels can show it. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Hears which pictures are others now under the same id, or were not there before: whoever drew a map with them, or without them, has to draw it anew. */
  onSwap(cb: (ids: AssetId[]) => void): () => void {
    this.swapListeners.add(cb);
    return () => this.swapListeners.delete(cb);
  }

  /** Loads again the art folders added in earlier sessions. Returns how many images came back and which folders couldn't be read. */
  async reloadRemembered(): Promise<{ added: number; failed: string[] }> {
    let added = 0;
    const failed: string[] = [];
    for (const { folder } of await this.rememberedFolders()) {
      try {
        added += await this.inTurn(async () => {
          // The GM may have added it again since, with another size: only what is kept about it now counts.
          const r = (await this.rememberedFolders()).find((x) => x.folder.id === folder.id);
          if (!r) return 0;
          const { result, ids } = await this.readFolder(r);
          this.swapped(ids);
          this.changed();
          return result.added;
        });
      } catch {
        failed.push(folder.label);
      }
    }
    return { added, failed };
  }

  /** Registers the built-in art, sized from its manifest (a prop by its first version). */
  async loadStarter(): Promise<void> {
    for (const kind of STARTER_TEXTURES) {
      const id = `starter:${kind}`;
      const size = starterSize(id, 0) ?? { width: 6 * STARTER_PX_PER_SQUARE, height: 6 * STARTER_PX_PER_SQUARE };
      this.metas.set(id, { id, name: titleCase(kind), category: 'ground', group: 'Starter', pxPerSquare: STARTER_PX_PER_SQUARE, ...size });
    }
    for (const kind of STARTER_ROOF_TEXTURES) {
      const id = `starter:${kind}`;
      const size = starterSize(id, 0) ?? { width: 3 * STARTER_PX_PER_SQUARE, height: 3 * STARTER_PX_PER_SQUARE };
      this.metas.set(id, { id, name: titleCase(kind), category: 'roof', group: 'Starter', pxPerSquare: STARTER_PX_PER_SQUARE, ...size });
    }
    for (const [kind, p] of Object.entries(STARTER_PROPS)) {
      const id = `starter:${kind}`;
      const size = starterSize(id, 0) ?? { width: p.w * STARTER_PX_PER_SQUARE, height: p.h * STARTER_PX_PER_SQUARE };
      this.metas.set(id, { id, name: p.label, category: 'object', group: p.group ?? 'Starter', pxPerSquare: size.width / p.w, ...size });
    }
  }

  /** Adds a folder's pictures. Those that are here already take over its kind and its pixels per square, also on the maps that use them. */
  importFolder(folder: FolderRef, category: AssetCategory, pxPerSquare = 256): Promise<FolderResult> {
    return this.inTurn(async () => {
      const r = { folder, category, pxPerSquare }, { result, ids } = await this.readFolder(r);
      // First, so that maps show what the Library has even when the folder can't be remembered.
      this.swapped(ids);
      this.changed();
      await this.remember(r);
      return result;
    });
  }

  /** Does `work` once what was begun before it is done, however that ended. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.reading.then(work);
    this.reading = done.catch(() => {});
    return done;
  }

  /** Takes in a folder's pictures. `ids` are those that are new or others now. */
  private async readFolder({ folder, category, pxPerSquare }: RememberedFolder): Promise<{ result: FolderResult; ids: AssetId[] }> {
    const ids: AssetId[] = [], seen = new Set<AssetId>(), result: FolderResult = { added: 0, skipped: 0, resized: 0, moved: 0 };
    for (const entry of await this.platform.listImages(folder)) {
      let bytes: Uint8Array;
      let size: { width: number; height: number } | null;
      try {
        bytes = await this.platform.readFile(entry.path);
        size = await this.decode(bytes);
      } catch {
        size = null;
        bytes = new Uint8Array();
      }
      if (!size || size.width > MAX_ASSET_SIDE || size.height > MAX_ASSET_SIDE || size.width < 1 || size.height < 1) {
        result.skipped++;
        continue;
      }
      const id = `user:${await sha256hex(bytes)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      this.fromFolder.add(id);
      const had = this.metas.get(id);
      if (had) {
        if (had.pxPerSquare === pxPerSquare && had.category === category) continue;
        if (had.pxPerSquare !== pxPerSquare) result.resized++;
        if (had.category !== category) result.moved++;
        this.metas.set(id, { ...had, category, pxPerSquare });
        ids.push(id);
        continue;
      }
      this.metas.set(id, { id, name: entry.name, category, group: entry.group, pxPerSquare, width: size.width, height: size.height });
      this.data.set(id, bytes);
      ids.push(id);
      result.added++;
    }
    return { result, ids };
  }

  /** Adds a project's embedded image only if it decodes; returns false (and adds nothing) if it doesn't. */
  async addEmbeddedIfReadable(id: AssetId, meta: AssetMeta, bytes: Uint8Array, more?: Uint8Array[]): Promise<boolean> {
    if (this.installed.has(id)) return true;
    for (const picture of [bytes, ...(more ?? [])]) if (!(await this.readable(picture))) return false;
    this.addEmbedded(id, meta, bytes, more);
    return true;
  }

  async readable(bytes: Uint8Array): Promise<boolean> {
    return (await this.decode(bytes)) !== null;
  }

  /** Adds pictures that are known to be readable, and tells the panels. */
  addArt(art: [AssetId, StoredAsset][]): void {
    this.swapped(art.filter(([id, a]) => !this.installed.has(id) && this.put(id, a)).map(([id]) => id));
    if (art.length) this.changed();
  }

  /** Adds a picture that a project or a room carries. An installed pack's own picture of the same piece stays. */
  addEmbedded(id: AssetId, meta: AssetMeta, bytes: Uint8Array, more?: Uint8Array[]): void {
    if (this.installed.has(id)) return;
    if (this.put(id, { meta, bytes, ...(more?.length ? { more } : {}) })) this.swapped([id]);
  }

  /** Puts an installed pack's art in, in place of an older version of it and of what projects carry. */
  setPack(pack: string, art: [AssetId, StoredAsset][]): void {
    const now = new Set(art.map(([id]) => id));
    for (const [id, from] of this.installed) {
      if (from !== pack || now.has(id)) continue;
      this.installed.delete(id);
      this.hidden.add(id);
    }
    const others: AssetId[] = [];
    for (const [id, a] of art) {
      if (this.put(id, a)) others.push(id);
      this.installed.set(id, pack);
    }
    this.swapped(others);
    this.changed();
  }

  /** Takes a pack's art off the lists, but for `keep`, and says what went. The pictures stay until the app closes: maps and steps to undo may use them. */
  dropPack(pack: string, keep: ReadonlySet<AssetId>): AssetId[] {
    const gone: AssetId[] = [];
    for (const [id, from] of this.installed) {
      if (from !== pack) continue;
      this.installed.delete(id);
      if (keep.has(id)) continue;
      this.hidden.add(id);
      gone.push(id);
    }
    this.changed();
    return gone;
  }

  /** Whether there was none under this id, or another one, or one with other rules. */
  private put(id: AssetId, { meta, bytes, more }: StoredAsset): boolean {
    const had = this.data.get(id), hadMore = this.more.get(id) ?? [];
    // The GM's own pictures are named by what is in them.
    const other = !had || (isPackArt(id) && !(same(had, bytes) && hadMore.length === (more?.length ?? 0) && hadMore.every((m, i) => same(m, more![i])) && JSON.stringify(this.metas.get(id)) === JSON.stringify(meta)));
    if (!this.fromFolder.has(id)) this.metas.set(id, meta);
    this.data.set(id, bytes);
    if (more?.length) this.more.set(id, more);
    else this.more.delete(id);
    this.hidden.delete(id);
    if (isPackArt(id)) describeArt(meta, 1 + (more?.length ?? 0));
    return other;
  }

  private swapped(ids: AssetId[]): void {
    if (ids.length) for (const cb of this.swapListeners) cb(ids);
  }

  private changed(): void {
    for (const cb of this.listeners) cb();
  }

  list(category: AssetCategory): AssetMeta[] {
    return [...this.metas.values()].filter((m) => m.category === category && !this.hidden.has(m.id));
  }

  groups(category: AssetCategory): string[] {
    return [...new Set(this.list(category).map((m) => m.group))];
  }

  get(id: AssetId): AssetMeta | undefined {
    return this.metas.get(id);
  }

  /** Image bytes of a user, embedded or pack picture's version (0-based); starter assets ship with the app as files and have none. */
  bytes(id: AssetId, version = 0): Uint8Array | undefined {
    return version ? this.more.get(id)?.[version - 1] : this.data.get(id);
  }

  /** Every user, embedded and pack picture, in the shape saveProject expects. */
  userAssets(): Map<AssetId, StoredAsset> {
    const out = new Map<AssetId, StoredAsset>();
    for (const [id, bytes] of this.data) {
      const more = this.more.get(id);
      out.set(id, { meta: this.metas.get(id)!, bytes, ...(more ? { more } : {}) });
    }
    return out;
  }

  async rememberedFolders(): Promise<RememberedFolder[]> {
    const raw = await this.platform.appDataRead(FOLDERS_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(dec.decode(raw)) as RememberedFolder[];
    } catch {
      return [];
    }
  }

  private async remember(r: RememberedFolder): Promise<void> {
    const list = (await this.rememberedFolders()).filter((x) => x.folder.id !== r.folder.id);
    list.push(r);
    await this.platform.appDataWrite(FOLDERS_KEY, enc.encode(JSON.stringify(list)));
  }
}
