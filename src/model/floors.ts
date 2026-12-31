import type { Command } from './history';
import { baseGround } from './layers';
import { originOf } from './origin';
import type { FloorOf, GroundState, MapDoc, Vec2 } from './types';

/** Directly above a floor, or directly below it. */
export type FloorWay = 'above' | 'below';

type Listed = { id: string; floor?: FloorOf };

const MAX_LEVEL = 99;

/** A map's floor from whatever a file holds; undefined when it isn't whole. */
export function readFloor(raw: unknown): FloorOf | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { building, level, open } = raw as Record<string, unknown>;
  if (typeof building !== 'string' || !building || building.length > 64) return undefined;
  if (typeof level !== 'number' || !Number.isInteger(level) || Math.abs(level) > MAX_LEVEL) return undefined;
  return { building, level: level || 0, ...(open === true && { open }) };
}

/** Each building's maps, highest first; those of one level in the order of the list. */
function buildings<T extends Listed>(maps: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const m of maps) if (m.floor) out.set(m.floor.building, [...(out.get(m.floor.building) ?? []), m]);
  for (const floors of out.values()) floors.sort((a, b) => b.floor!.level - a.floor!.level);
  return out;
}

/**
 * What each map's floor should be: a building of one map ends, levels follow each other from the ground floor up and
 * down, and two maps of one level stand one above the other. Without a ground floor the next one above it becomes that,
 * else the highest cellar.
 */
export function tidyFloors(maps: Listed[]): Map<string, FloorOf | undefined> {
  const out = new Map<string, FloorOf | undefined>(maps.map((m) => [m.id, undefined]));
  for (const floors of buildings(maps).values()) {
    if (floors.length < 2) continue;
    const ground = Math.max(0, floors.filter((m) => m.floor!.level >= 0).length - 1);
    floors.forEach((m, i) => out.set(m.id, { ...m.floor!, level: ground - i }));
  }
  return out;
}

/** The ids so that each building stands together where its first map is, highest floor first. */
export function floorOrder(maps: Listed[]): string[] {
  const all = buildings(maps), done = new Set<string>();
  return maps.flatMap((m) => {
    if (!m.floor) return [m.id];
    if (done.has(m.floor.building)) return [];
    done.add(m.floor.building);
    return all.get(m.floor.building)!.map((x) => x.id);
  });
}

/** Where a floor goes that is put directly above or below `level`, and where the others are then. The ground floor stays it. */
export function insertLevel(level: number, way: FloorWay): { level: number; moved(old: number): number } {
  const above = way === 'above' ? level >= 0 : level > 0;
  const at = way === 'above' ? (above ? level + 1 : level) : above ? level : level - 1;
  return { level: at, moved: (old) => (above ? (old >= at ? old + 1 : old) : old <= at ? old - 1 : old) };
}

const UP = ['upper floor', 'second upper floor', 'third upper floor'];

/** What a new floor of `ground`'s building is called: by its level, or the next free name like it. */
export function newFloorName(ground: string, level: number, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  for (let n = Math.abs(level); ; n++) {
    const name = `${ground}, ${level > 0 ? UP[n - 1] ?? `upper floor ${n}` : n === 1 ? 'cellar' : n === 2 ? 'lower cellar' : `lower cellar ${n - 1}`}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** What the Floors list shows: the part after the building's name, "Ground floor", or the whole name when it isn't called after the building. */
export function shortFloorName(name: string, level: number, others: readonly string[]): string {
  const cut = name.lastIndexOf(', '), building = name.slice(0, cut), last = name.slice(cut + 2);
  if (cut > 0 && last && others.some((o) => o === building || o.startsWith(`${building}, `))) return last[0].toUpperCase() + last.slice(1);
  return level === 0 && others.some((o) => o.startsWith(`${name}, `)) ? 'Ground floor' : name;
}

/** What a floor of this level is called in the Floors list as long as nobody renames it. */
export const floorCalled = (level: number): string => (level ? shortFloorName(newFloorName('House', level, []), level, ['House']) : 'Ground floor');

/** From a place on `from` to the same place on `to`, in squares. */
export function floorShift(from: Pick<MapDoc, 'origin'>, to: Pick<MapDoc, 'origin'>): Vec2 {
  const a = originOf(from), b = originOf(to);
  return { x: b.x - a.x, y: b.y - a.y };
}

/** Whether slot 0 of this ground is see-through: the base ground of an open floor. */
export const isOpenGround = (doc: MapDoc, ground: Pick<GroundState, 'slots'>): boolean => !!doc.floor?.open && ground.slots === baseGround(doc).slots;

/** Whether what lies beneath shows around the floor. Does nothing on a map that is no floor. */
export function setOpenFloor(open: boolean): Command {
  let was: boolean | undefined;
  const set = (doc: MapDoc, now: boolean) => {
    if (!doc.floor) return;
    const { open: _open, ...rest } = doc.floor;
    doc.floor = { ...rest, ...(now && { open: true as const }) };
  };
  return {
    label: 'Change what lies around this floor',
    do(doc) {
      was = !!doc.floor?.open;
      set(doc, open);
    },
    undo: (doc) => set(doc, was!),
  };
}
