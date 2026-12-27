import type { AssetId } from '../model/types';
import type { FolderRef, Platform } from '../platform/types';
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

/** All assets the editor can use: built-in starter art plus user-imported and project-embedded images. */
export class AssetLibrary {
  private metas = new Map<AssetId, AssetMeta>();
  private data = new Map<AssetId, Uint8Array>();

  private listeners = new Set<() => void>();

  constructor(private platform: Platform, private decode: Decoder) {}

  /** Called after art folders are imported, so the panels can show the new art. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Loads again the art folders added in earlier sessions. Returns how many images came back and which folders couldn't be read. */
  async reloadRemembered(): Promise<{ added: number; failed: string[] }> {
    let added = 0;
    const failed: string[] = [];
    for (const r of await this.rememberedFolders()) {
      try {
        added += (await this.importFolder(r.folder, r.category, r.pxPerSquare)).added;
      } catch {
        failed.push(r.folder.label);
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

  async importFolder(f: FolderRef, category: AssetCategory, pxPerSquare = 256): Promise<{ added: number; skipped: number }> {
    let added = 0, skipped = 0;
    for (const entry of await this.platform.listImages(f)) {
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
        skipped++;
        continue;
      }
      const id = `user:${await sha256hex(bytes)}`;
      if (this.metas.has(id)) continue;
      this.metas.set(id, { id, name: entry.name, category, group: entry.group, pxPerSquare, width: size.width, height: size.height });
      this.data.set(id, bytes);
      added++;
    }
    await this.remember({ folder: f, category, pxPerSquare });
    for (const cb of this.listeners) cb();
    return { added, skipped };
  }

  /** Adds a project's embedded image only if it decodes; returns false (and adds nothing) if it doesn't. */
  async addEmbeddedIfReadable(id: AssetId, meta: AssetMeta, bytes: Uint8Array): Promise<boolean> {
    if (!(await this.readable(bytes))) return false;
    this.addEmbedded(id, meta, bytes);
    return true;
  }

  async readable(bytes: Uint8Array): Promise<boolean> {
    return (await this.decode(bytes)) !== null;
  }

  /** Adds pictures that are known to be readable, and tells the panels. */
  addArt(art: [AssetId, StoredAsset][]): void {
    for (const [id, a] of art) this.addEmbedded(id, a.meta, a.bytes);
    if (art.length) for (const cb of this.listeners) cb();
  }

  addEmbedded(id: AssetId, meta: AssetMeta, bytes: Uint8Array): void {
    this.metas.set(id, meta);
    this.data.set(id, bytes);
  }

  list(category: AssetCategory): AssetMeta[] {
    return [...this.metas.values()].filter((m) => m.category === category);
  }

  groups(category: AssetCategory): string[] {
    return [...new Set(this.list(category).map((m) => m.group))];
  }

  get(id: AssetId): AssetMeta | undefined {
    return this.metas.get(id);
  }

  /** Image bytes of a user or embedded asset; starter assets ship with the app as files and have none. */
  bytes(id: AssetId): Uint8Array | undefined {
    return this.data.get(id);
  }

  /** Every user/embedded asset, in the shape saveProject expects. */
  userAssets(): Map<AssetId, StoredAsset> {
    const out = new Map<AssetId, StoredAsset>();
    for (const [id, bytes] of this.data) out.set(id, { meta: this.metas.get(id)!, bytes });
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
