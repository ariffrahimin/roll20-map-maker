import type { StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import type { Platform } from '../platform/types';
import { NewerFormatError } from '../project/projectFile';
import { readRoom, readRoomInfo, renameRoom, writeRoom, type RoomInfo, type RoomMaps } from './roomFile';
import { checkRoomFile } from './sentRoom';

/** How long to wait before a list or a room that couldn't be read is tried again, in ms: a virus scanner may have it for a moment. */
const WAITS = [100, 400, 1500];

/** Saved rooms are the app's own files with names like this, one for each room. */
const PREFIX = 'room-';

export interface SavedRoom {
  /** The name of its file. */
  key: string;
  /** '' when it can't be read. */
  name: string;
  /** In squares; 0 when it can't be read. */
  w: number;
  h: number;
  /** How many floors it has; missing unless its state is 'ok'. */
  floors?: number;
  saved: number;
  /** The URL of its picture; null without one. */
  picture: string | null;
  /** 'newer': made by a later version of the app. 'held': its file couldn't be opened, and may be whole. Both are left alone. */
  state: 'ok' | 'damaged' | 'newer' | 'held';
}

/** The rooms the GM keeps on this computer, for every project. */
export class SavedRooms {
  /** Whether the rooms on the computer have been read. */
  loaded = false;
  /** Whether there may be rooms here that couldn't be listed. */
  unread = false;
  private rooms: SavedRoom[] = [];
  /** Deleted while the others were still being read. */
  private gone = new Set<string>();
  /** The last reading of them, until it ends. */
  private loading: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly platform: Pick<Platform, 'appDataList' | 'appDataRead' | 'appDataWrite' | 'appDataDelete'>, private readonly wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))) {}

  /** Reads what is on the computer. Never rejects: what is wrong with a room is in its `state`. */
  load(): Promise<void> {
    return (this.loading = this.readRooms());
  }

  private async readRooms(): Promise<void> {
    let keys: string[] | null = null, held: string[] = [];
    for (const ms of [0, ...WAITS]) {
      if (ms) await this.wait(ms);
      keys ??= await this.platform.appDataList(PREFIX).then((all) => (held = all), () => null);
      if (!keys) continue;
      held = await this.readAll(held);
      // The others needn't wait for those that are held.
      this.loaded = true;
      this.changed();
      if (!held.length) return;
    }
    this.unread = !keys;
    for (const key of held) this.rooms.push({ key, name: '', w: 0, h: 0, saved: 0, picture: null, state: 'held' });
    this.loaded = true;
    this.changed();
  }

  /** Lists these rooms, but for those whose files couldn't be opened: it gives those back. */
  private async readAll(keys: string[]): Promise<string[]> {
    const held: string[] = [];
    for (const key of keys) {
      const file = await this.platform.appDataRead(key).catch(() => 'held' as const);
      if (file === 'held') held.push(key);
      // One saved meanwhile is listed already, one deleted meanwhile isn't there any more.
      else if (file && !this.gone.has(key) && !this.rooms.some((r) => r.key === key)) this.rooms.push(read(key, file));
    }
    return held;
  }

  /** The newest first. */
  list(): readonly SavedRoom[] {
    return this.rooms;
  }

  /** Keeps `docs`, the floors of a house or one map, as a room. Rejects when it couldn't be written. */
  async add(docs: MapDoc[], art: Map<AssetId, StoredAsset>, label: Pick<RoomInfo, 'name' | 'w' | 'h'>, picture: Uint8Array | null): Promise<SavedRoom> {
    // Two saved within a millisecond, or after the clock was set back, still keep their order.
    const saved = this.rooms.reduce((t, r) => Math.max(t, r.saved + 1), Date.now()), key = `${PREFIX}${crypto.randomUUID()}.battlemap`;
    await this.platform.appDataWrite(key, writeRoom(docs, art, { ...label, saved }, picture));
    const room: SavedRoom = { key, name: label.name, w: label.w, h: label.h, floors: docs.length, saved, picture: picture && urlOf(picture), state: 'ok' };
    this.rooms.push(room);
    this.changed();
    return room;
  }

  /** Keeps a room that somebody sent, under a name that is free. Rejects with SentRoomError when it can't be read here. */
  async addFile(data: Uint8Array): Promise<SavedRoom> {
    const { docs, userAssets, info, picture } = checkRoomFile(data);
    // Which names are free is only known then.
    await this.loading;
    return this.add(docs, userAssets, { ...info, name: this.freeName(info.name) }, picture);
  }

  async rename(key: string, name: string): Promise<void> {
    if (this.get(key).state !== 'ok') throw new Error("This room can't be renamed.");
    await this.platform.appDataWrite(key, renameRoom(await this.bytes(key), name));
    this.rooms = this.rooms.map((r) => (r.key === key ? { ...r, name } : r));
    this.changed();
  }

  async remove(key: string): Promise<void> {
    const room = this.get(key);
    if (room.state === 'held') throw new Error("This room's file can't be opened now.");
    if (room.state === 'newer') throw new Error('This room was made by a newer version of Cartogrim.');
    await this.platform.appDataDelete(key);
    this.gone.add(key);
    this.rooms = this.rooms.filter((r) => r.key !== key);
    if (room.picture) URL.revokeObjectURL(room.picture);
    this.changed();
  }

  /** The room's maps, with their art. */
  async open(key: string): Promise<RoomMaps> {
    return readRoom(await this.bytes(key));
  }

  /** `base`, or with the first number from 2 that makes it a name no room has. */
  freeName(base: string): string {
    const taken = new Set(this.rooms.map((r) => r.name.toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    return name;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private get(key: string): SavedRoom {
    const room = this.rooms.find((r) => r.key === key);
    if (!room) throw new Error('This room is no longer there.');
    return room;
  }

  /** The room's file as it is kept. */
  async bytes(key: string): Promise<Uint8Array> {
    const file = await this.platform.appDataRead(key);
    if (!file) throw new Error('This room is no longer there.');
    return file;
  }

  private changed(): void {
    this.rooms.sort((a, b) => b.saved - a.saved);
    for (const cb of this.listeners) cb();
  }
}

const urlOf = (picture: Uint8Array): string => URL.createObjectURL(new Blob([picture as BlobPart]));

/** What to list for a room's file. Its maps are read as well, so that one that can't be set down says so at once. */
function read(key: string, file: Uint8Array): SavedRoom {
  const label = readRoomInfo(file), info = label?.info;
  const room = { key, name: info?.name ?? '', w: info?.w ?? 0, h: info?.h ?? 0, saved: info?.saved ?? 0, picture: label?.picture ? urlOf(label.picture) : null };
  try {
    return { ...room, floors: readRoom(file).docs.length, state: 'ok' };
  } catch (e) {
    return { ...room, state: e instanceof NewerFormatError ? 'newer' : 'damaged' };
  }
}
