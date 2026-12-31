import { parseOverrides, type KeyOverrides } from '../editor/keyEdits';
import type { ExportOptions } from '../export/exportFlow';
import { DEFAULT_PPG, PPG_OPTIONS } from '../export/sizing';
import type { Platform } from '../platform/types';

/** App settings file in app data. Writes keep keys this version doesn't know. */
export const SETTINGS_KEY = 'settings.json';

export type ThemeChoice = 'system' | 'light' | 'dark';

/** What the GM chose for the app on this computer; never part of a project. */
export interface Settings {
  theme: ThemeChoice;
  textSize: 'normal' | 'large';
  /** Draw the map with all the screen's pixels, up to twice as many each way. */
  sharpMap: boolean;
  /** Minutes between the copies the start screen can bring back after a crash. */
  recoveryMinutes: 1 | 5 | 10;
  /** Look for a newer version when the app starts. */
  checkUpdates: boolean;
  gridAtStart: boolean;
  /** Show the walls of the next floor towards the ground as dashed lines. */
  floorGuide: boolean;
  /** Things land on the grid when placed or moved; Alt does the opposite. */
  snap: boolean;
  /** A house that is picked whole is moved and turned with its parts on the other floors. */
  allFloors: boolean;
  wheelSpeed: 'slow' | 'normal' | 'fast';
  wheelReversed: boolean;
  exportKind: ExportOptions['kind'];
  exportPpg: number;
  exportFormat: ExportOptions['format'];
  keys: KeyOverrides;
}

export const FIRST_SETTINGS: Readonly<Settings> = {
  theme: 'system', textSize: 'normal', sharpMap: true, recoveryMinutes: 1, checkUpdates: true,
  gridAtStart: true, floorGuide: true, snap: true, allFloors: true, wheelSpeed: 'normal', wheelReversed: false,
  exportKind: 'uvtt', exportPpg: DEFAULT_PPG, exportFormat: 'png',
  keys: {},
};

/** The values each setting can have; `keys` is read by `parseOverrides`. */
const ALLOWED: { [K in Exclude<keyof Settings, 'keys'>]: readonly Settings[K][] } = {
  theme: ['system', 'light', 'dark'], textSize: ['normal', 'large'], sharpMap: [true, false], recoveryMinutes: [1, 5, 10], checkUpdates: [true, false],
  gridAtStart: [true, false], floorGuide: [true, false], snap: [true, false], allFloors: [true, false], wheelSpeed: ['slow', 'normal', 'fast'], wheelReversed: [true, false],
  exportKind: ['uvtt', 'image'], exportPpg: PPG_OPTIONS, exportFormat: ['png', 'webp'],
};
const NAMES = Object.keys(FIRST_SETTINGS) as (keyof Settings)[];

const equal = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export interface SettingsStore {
  get(): Readonly<Settings>;
  /** Changes at once and saves. Resolves false when it couldn't be saved; the change still holds. */
  set(patch: Partial<Settings>): Promise<boolean>;
  onChange(cb: (s: Readonly<Settings>, changed: ReadonlySet<keyof Settings>) => void): () => void;
}

type SettingsPlatform = Pick<Platform, 'appDataRead' | 'appDataWrite' | 'isMac'>;

async function readFile(p: SettingsPlatform): Promise<Record<string, unknown>> {
  try {
    const raw = await p.appDataRead(SETTINGS_KEY);
    if (!raw) return {};
    const data: unknown = JSON.parse(new TextDecoder().decode(raw));
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Reads the saved settings; anything missing or damaged has its first value. */
export async function openSettings(p: SettingsPlatform): Promise<SettingsStore> {
  const file = await readFile(p);
  const pick = <K extends keyof typeof ALLOWED>(k: K): Settings[K] => {
    const v = file[k] as Settings[K];
    return (ALLOWED[k] as readonly Settings[K][]).includes(v) ? v : FIRST_SETTINGS[k];
  };
  const read = Object.fromEntries((Object.keys(ALLOWED) as (keyof typeof ALLOWED)[]).map((k) => [k, pick(k)]));
  let now = { ...read, keys: parseOverrides(file.keys, p.isMac) } as Settings;
  const others = Object.fromEntries(Object.entries(file).filter(([k]) => !(k in FIRST_SETTINGS)));
  const listeners = new Set<(s: Readonly<Settings>, changed: ReadonlySet<keyof Settings>) => void>();

  /** Only what differs from the first values is written, so a later version can improve those. */
  const contents = () => ({ ...others, ...Object.fromEntries(NAMES.filter((k) => !equal(now[k], FIRST_SETTINGS[k])).map((k) => [k, now[k]])) });
  // One write at a time, each with the newest values, so an older write can't land last.
  let last: Promise<boolean> = Promise.resolve(true);
  const save = (): Promise<boolean> => (last = last.then(async () => {
    try {
      await p.appDataWrite(SETTINGS_KEY, new TextEncoder().encode(JSON.stringify(contents())));
      return true;
    } catch {
      return false;
    }
  }));

  return {
    get: () => now,
    set(patch) {
      const changed = new Set(NAMES.filter((k) => patch[k] !== undefined && !equal(patch[k], now[k])));
      if (!changed.size) return last;
      now = { ...now, ...patch };
      listeners.forEach((cb) => cb(now, changed));
      return save();
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
