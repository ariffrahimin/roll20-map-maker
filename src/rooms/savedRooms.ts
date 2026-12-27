import type { StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import type { Platform } from '../platform/types';
import { loadProject, NewerFormatError, type LoadedProject } from '../project/projectFile';
import { readRoomInfo, renameRoom, writeRoom, type RoomInfo } from './roomFile';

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
  saved: number;
  /** The URL of its picture; null without one. */
  picture: string | null;
  /** 'newer': made by a later version of the app, and left alone. */
  state: 'ok' | 'damaged' | 'newer';
}

/** The rooms the GM keeps on this computer, for every project. */
export class SavedRooms {
  /** Whether the rooms on the computer have been read. */
  loaded = false;
  private rooms: SavedRoom[] = [];
  /** Deleted while the others were still being read. */
  private gone = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(private readonly platform: Pick<Platform, 'appDataList' | 'appDataRead' | 'appDataWrite' | 'appDataDelete'>) {}

  /** Reads what is on the computer. Never rejects: a room that can't be read is listed as damaged. */
  async load(): Promise<void> {
    const keys = await this.platform.appDataList(PREFIX).catch(() => []), found: SavedRoom[] = [];
    for (const key of keys) {
      const file = await this.platform.appDataRead(key).catch(() => null);
      found.push(read(key, file ?? new Uint8Array()));
    }
    // One saved meanwhile is listed already, one deleted meanwhile isn't there any more.
    this.rooms.push(...found.filter((r) => !this.gone.has(r.key) && !this.rooms.some((x) => x.key === r.key)));
    this.loaded = true;
    this.changed();
  }

  /** The newest first. */
  list(): readonly SavedRoom[] {
    return this.rooms;
  }

  /** Keeps `doc` as a room. Rejects when it couldn't be written. */
  async add(doc: MapDoc, art: Map<AssetId, StoredAsset>, label: Omit<RoomInfo, 'format' | 'saved'>, picture: Uint8Array): Promise<SavedRoom> {
    // Two saved within a millisecond, or after the clock was set back, still keep their order.
    const saved = this.rooms.reduce((t, r) => Math.max(t, r.saved + 1), Date.now()), key = `${PREFIX}${crypto.randomUUID()}.battlemap`;
    await this.platform.appDataWrite(key, writeRoom(doc, art, { format: 1, ...label, saved }, picture));
    const room: SavedRoom = { key, name: label.name, w: label.w, h: label.h, saved, picture: urlOf(picture), state: 'ok' };
    this.rooms.push(room);
    this.changed();
    return room;
  }

  async rename(key: string, name: string): Promise<void> {
    if (this.get(key).state !== 'ok') throw new Error("This room can't be renamed.");
    await this.platform.appDataWrite(key, renameRoom(await this.file(key), name));
    this.rooms = this.rooms.map((r) => (r.key === key ? { ...r, name } : r));
    this.changed();
  }

  async remove(key: string): Promise<void> {
    const room = this.get(key);
    if (room.state === 'newer') throw new Error('This room was made by a newer version of Map Maker.');
    await this.platform.appDataDelete(key);
    this.gone.add(key);
    this.rooms = this.rooms.filter((r) => r.key !== key);
    if (room.picture) URL.revokeObjectURL(room.picture);
    this.changed();
  }

  /** The room's map, with its art. */
  async open(key: string): Promise<LoadedProject> {
    return loadProject(await this.file(key));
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

  private async file(key: string): Promise<Uint8Array> {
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

/** What to list for a room's file. Its map is read as well, so that one that can't be set down says so at once. */
function read(key: string, file: Uint8Array): SavedRoom {
  const label = readRoomInfo(file), info = label?.info;
  const room = { key, name: info?.name ?? '', w: info?.w ?? 0, h: info?.h ?? 0, saved: info?.saved ?? 0, picture: label?.picture ? urlOf(label.picture) : null };
  if (info && info.format > 1) return { ...room, state: 'newer' };
  try {
    loadProject(file);
    return { ...room, state: info ? 'ok' : 'damaged' };
  } catch (e) {
    return { ...room, state: e instanceof NewerFormatError ? 'newer' : 'damaged' };
  }
}
