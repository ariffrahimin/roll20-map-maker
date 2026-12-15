import type { Platform } from '../platform/types';

export interface RecentEntry {
  path: string;
  name: string;
  maps: number;
  /** ISO time of the last open or save. */
  editedAt: string;
}

export const RECENT_KEY = 'recent.json';
export const RECENT_LIMIT = 10;

const isEntry = (e: unknown): e is RecentEntry => {
  const r = e as Partial<RecentEntry> | null;
  return !!r && typeof r.path === 'string' && typeof r.name === 'string' && typeof r.maps === 'number' && typeof r.editedAt === 'string';
};

/** Recently opened or saved projects, newest first. Empty where the platform has no file paths. */
export async function listRecent(p: Platform): Promise<RecentEntry[]> {
  if (!p.remembersPaths) return [];
  try {
    const raw = await p.appDataRead(RECENT_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(new TextDecoder().decode(raw));
    return Array.isArray(data) ? data.filter(isEntry).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

async function write(p: Platform, list: RecentEntry[]): Promise<void> {
  await p.appDataWrite(RECENT_KEY, new TextEncoder().encode(JSON.stringify(list)));
}

export async function rememberRecent(p: Platform, e: RecentEntry): Promise<void> {
  if (!p.remembersPaths) return;
  const rest = (await listRecent(p)).filter((x) => x.path !== e.path);
  await write(p, [e, ...rest].slice(0, RECENT_LIMIT));
}

export async function forgetRecent(p: Platform, path: string): Promise<void> {
  if (!p.remembersPaths) return;
  await write(p, (await listRecent(p)).filter((x) => x.path !== path));
}
