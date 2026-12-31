import type { AssetLibrary } from '../assets/library';
import type { AssetId, MapDoc } from '../model/types';
import type { MapTemplate } from '../templates/templates';
import { atLeast, PackError, type Pack, type PackListing } from './packFile';
import * as website from './packNet';
import { NET_WORDS, NetError, pictureUrl } from './packNet';
import type { KeptPack, PackStore } from './packStore';

/** A pack as the Art packs window shows it. */
export interface PackRow {
  id: string;
  name: string;
  blurb: string;
  pieces: number;
  maps: number;
  rooms: number;
  /** Of its file, in bytes. */
  size: number;
  picture: string | null;
  state: 'available' | 'downloading' | 'installed' | 'outdated' | 'needsNewer' | 'damaged' | 'held';
  /** Whether a file of it is on this computer, of whatever version. */
  kept: boolean;
  /** How much of it is there while it is downloading, up to 1. */
  progress: number;
  /** The app version it needs, if it says so; for one that is installed, what the website's new version of it needs. */
  needs?: string;
  /** What went wrong the last time, in words. */
  problem: string | null;
}

/** A finished map of a pack. Its id is `pack:<pack>:<map>`; `pack` is the pack's name. */
export type PackMap = MapTemplate & { pack: string; picture: string | null; floors: number };

/** A room of a pack. Its id is `pack:<pack>:<room>`. */
export interface PackRoomTile {
  id: string;
  name: string;
  w: number;
  h: number;
  words: string[];
  picture: string | null;
  build(): MapDoc;
}

/** What the packs need of the editor. */
export interface PackHost {
  /** The pictures the open project uses. */
  usedArt(): ReadonlySet<AssetId>;
  /** These are no longer in the Library: whatever tool holds one takes another. */
  letGoOf(ids: AssetId[]): void;
}

/** What the window, New map and the Saved tab show of a pack that can be used. */
interface Shown {
  cover: string | null;
  maps: PackMap[];
  rooms: PackRoomTile[];
  urls: string[];
}

interface Running {
  over: Promise<'done' | 'cancelled' | 'failed'>;
  stop: AbortController;
  progress: number;
}

/** The art packs: those on this computer, whose art, maps and rooms are in the app, and those the website has. */
export class ArtPacks {
  /** The kept packs have been read. */
  readonly ready: Promise<void>;
  /** Why the website's list isn't there, in words. */
  listProblem: string | null = null;

  private loaded!: () => void;
  private list: PackListing[] | null = null;
  private shown = new Map<Pack, Shown>();
  private running = new Map<string, Running>();
  private problems = new Map<string, string>();
  private listeners = new Set<() => void>();

  constructor(
    private readonly library: AssetLibrary,
    private readonly store: PackStore,
    private readonly appVersion: string,
    private readonly host: PackHost,
    private readonly net: Pick<typeof website, 'fetchList' | 'fetchPack'> = website,
  ) {
    this.ready = new Promise((done) => (this.loaded = done));
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private changed(): void {
    for (const cb of this.listeners) cb();
  }

  /** Reads the kept packs into the app. It asks the website for nothing. */
  async load(): Promise<void> {
    try {
      await this.store.load();
      for (const { pack } of this.store.list()) if (pack) this.library.setPack(pack.info.id, pack.art);
    } finally {
      this.loaded();
      this.changed();
    }
  }

  /** Whether the website has told its list since the app started. */
  get listed(): boolean {
    return this.list !== null;
  }

  /** Asks the website for its list. */
  async look(): Promise<void> {
    try {
      this.list = await this.net.fetchList();
      this.listProblem = null;
    } catch (e) {
      this.listProblem = wordsOf(e);
    }
    this.changed();
  }

  /** The website's packs in its order, then those it doesn't list. */
  rows(): PackRow[] {
    const kept = this.store.list(), list = this.list ?? [], listed = new Set(list.map((l) => l.id));
    return [...list.map((l) => this.row(l.id, l, kept.find((k) => k.id === l.id))), ...kept.filter((k) => !listed.has(k.id)).map((k) => this.row(k.id, undefined, k))];
  }

  private row(id: string, l?: PackListing, k?: KeptPack): PackRow {
    const pack = k?.pack ?? null, running = this.running.get(id), about = l ?? pack?.info;
    const fits = !l || atLeast(this.appVersion, l.needs);
    const state = running ? 'downloading'
      : k?.state === 'held' ? k.state
      : k?.state === 'newer' || (k?.state === 'damaged' && !fits) ? 'needsNewer'
      : k?.state === 'damaged' ? k.state
      : pack && (!l || l.version <= pack.info.version || !fits) ? 'installed'
      : !fits ? 'needsNewer'
      : pack ? 'outdated' : 'available';
    const needs = state === 'needsNewer' ? k?.needs ?? (fits ? undefined : l!.needs)
      : state === 'installed' && !fits && l!.version > pack!.info.version ? l!.needs : undefined;
    return {
      id, state, kept: !!k, progress: running?.progress ?? 0, ...(needs ? { needs } : {}), problem: this.problems.get(id) ?? null,
      name: about?.name ?? nameFrom(id), blurb: about?.blurb ?? '',
      pieces: l?.pieces ?? pack?.art.length ?? 0, maps: l?.maps ?? pack?.maps.length ?? 0, rooms: l?.rooms ?? pack?.rooms.length ?? 0, size: l?.size ?? k?.size ?? 0,
      picture: (pack && this.show(pack).cover) ?? (l ? pictureUrl(l) : null),
    };
  }

  /** Downloads a pack, or its new version. Asked again on the way, it is the same download. */
  download(id: string): Promise<'done' | 'cancelled' | 'failed'> {
    const going = this.running.get(id);
    if (going) return going.over;
    const stop = new AbortController(), run: Running = { stop, progress: 0, over: Promise.resolve('failed') };
    this.running.set(id, run);
    this.problems.delete(id);
    run.over = this.bring(id, run).then(() => 'done' as const, (e) => {
      if (e instanceof NetError && e.kind === 'cancelled') return 'cancelled' as const;
      this.problems.set(id, wordsOf(e));
      return 'failed' as const;
    }).finally(() => {
      this.running.delete(id);
      this.changed();
    });
    this.changed();
    return run.over;
  }

  private async bring(id: string, run: Running): Promise<void> {
    await this.ready;
    const l = this.list?.find((x) => x.id === id);
    if (!l) throw new NetError('unreadable');
    const zip = await this.net.fetchPack(l, (f) => { run.progress = f; this.changed(); }, run.stop.signal);
    const before = this.store.list().find((k) => k.id === id)?.pack, pack = await this.store.keep(zip);
    this.library.setPack(id, pack.art);
    if (!before) return;
    this.forget(before);
    const now = new Set(pack.art.map(([a]) => a)), gone = before.art.map(([a]) => a).filter((a) => !now.has(a));
    if (gone.length) this.host.letGoOf(gone);
  }

  cancel(id: string): void {
    this.running.get(id)?.stop.abort();
  }

  /** Takes a pack off this computer. What the open project uses stays in the Library. Rejects, with nothing changed, when its file can't be deleted. */
  async remove(id: string): Promise<void> {
    this.cancel(id);
    await this.running.get(id)?.over;
    await this.ready;
    const pack = this.store.list().find((k) => k.id === id)?.pack;
    await this.store.remove(id);
    this.problems.delete(id);
    if (pack) this.forget(pack);
    const gone = this.library.dropPack(id, this.host.usedArt());
    if (gone.length) this.host.letGoOf(gone);
    this.changed();
  }

  private usable(): Pack[] {
    return this.store.list().flatMap((k) => k.pack ?? []);
  }

  /** Every pack's finished maps. */
  maps(): PackMap[] {
    return this.usable().flatMap((p) => this.show(p).maps);
  }

  /** The rooms of each pack that has some. A pack's list is the same one until the pack changes. */
  rooms(): { pack: string; name: string; rooms: PackRoomTile[] }[] {
    return this.usable().filter((p) => p.rooms.length).map((p) => ({ pack: p.info.id, name: p.info.name, rooms: this.show(p).rooms }));
  }

  private show(p: Pack): Shown {
    const had = this.shown.get(p);
    if (had) return had;
    const { id, name } = p.info, urls: string[] = [];
    const url = (picture: Uint8Array | null) => {
      if (!picture) return null;
      urls.push(URL.createObjectURL(new Blob([picture as BlobPart], { type: 'image/webp' })));
      return urls[urls.length - 1];
    };
    const made: Shown = {
      cover: url(p.cover), urls,
      maps: p.maps.map((m) => ({ id: `pack:${id}:${m.id}`, name: m.name, blurb: m.blurb, width: m.w, height: m.h, pack: name, picture: url(m.picture), floors: m.floors, build: m.build, others: m.others })),
      rooms: p.rooms.map((r) => ({ id: `pack:${id}:${r.id}`, name: r.name, w: r.w, h: r.h, words: r.words, picture: url(r.picture), build: r.build })),
    };
    this.shown.set(p, made);
    return made;
  }

  private forget(p: Pack): void {
    for (const u of this.shown.get(p)?.urls ?? []) URL.revokeObjectURL(u);
    this.shown.delete(p);
  }
}

function wordsOf(e: unknown): string {
  if (e instanceof NetError && e.kind !== 'cancelled') return NET_WORDS[e.kind];
  if (e instanceof PackError) return NET_WORDS[e.kind];
  return `The pack couldn't be saved on this computer: ${e instanceof Error ? e.message : String(e)}`;
}

/** What to call a pack that can't say its name: 'haunted-valley' is "Haunted Valley". */
const nameFrom = (id: string): string => id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
