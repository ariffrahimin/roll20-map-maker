import { SITE } from '../site';
import { isAppVersion, isPackId, type PackListing } from './packFile';

/** Where the packs are; the tests answer for it. */
export const PACKS_URL = `${SITE}packs/`;
const LIST_FORMAT = 1, MAX_SIZE = 25_000_000;
/** How long nothing may come before a request is given up, in ms. */
const STALL = 30_000;

/** `offline`: nothing answered. `down`: the website did, with an error. `newer`: the list is for a later version of the app. */
export type NetProblem = 'offline' | 'down' | 'unreadable' | 'broken' | 'damaged' | 'cancelled' | 'newer';

export class NetError extends Error {
  constructor(readonly kind: NetProblem) {
    super(kind === 'cancelled' ? 'The download was cancelled.' : NET_WORDS[kind]);
    this.name = 'NetError';
  }
}

export const NET_WORDS: Record<Exclude<NetProblem, 'cancelled'>, string> = {
  offline: "Map Maker can't reach the website. Check your internet connection, or try again later.",
  down: 'The website has a problem right now. Try again later.',
  unreadable: "The website's list of packs can't be read. Try again later.",
  broken: 'The download broke off. Nothing was changed. Try again.',
  damaged: 'What came down is damaged. Nothing was changed. Try again.',
  newer: "The website's packs need a newer Map Maker. Update Map Maker first.",
};

/** Always the website's present files, and nothing about the user goes along. */
const HOW: RequestInit = { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };

export const pictureUrl = (l: Pick<PackListing, 'picture'>): string => PACKS_URL + l.picture;

const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isListing = (p: any): p is PackListing =>
  isPackId(p?.id) && typeof p.name === 'string' && !!p.name.trim() && typeof p.blurb === 'string' && count(p.version) && p.version > 0 && isAppVersion(p.needs) &&
  count(p.pieces) && count(p.maps) && count(p.rooms) && count(p.size) && p.size > 0 && p.size <= MAX_SIZE &&
  // Names of files beside the list, never another address.
  /^[a-z0-9-]+\.zip$/.test(p.file) && /^[a-z0-9-]+\.webp$/.test(p.picture) && /^[0-9a-f]{64}$/.test(p.sha256);

/** The packs on the website. Rejects with a NetError. */
export async function fetchList(get: typeof fetch = fetch, stallMs = STALL): Promise<PackListing[]> {
  let text: string;
  // Not `AbortSignal.timeout`: Macs before Safari 16 lack it.
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), stallMs);
  try {
    const answer = await get(`${PACKS_URL}packs.json`, { ...HOW, signal: stop.signal });
    if (!answer.ok) throw new NetError('down');
    text = await answer.text();
  } catch (e) {
    throw e instanceof NetError ? e : new NetError('offline');
  } finally {
    clearTimeout(timer);
  }
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    // The website answers with its own page for what it doesn't have.
    throw new NetError('unreadable');
  }
  if (raw?.format > LIST_FORMAT) throw new NetError('newer');
  if (raw?.format !== LIST_FORMAT || !Array.isArray(raw.packs)) throw new NetError('unreadable');
  const seen = new Set<string>();
  return raw.packs.filter((p: unknown): p is PackListing => isListing(p) && !seen.has(p.id) && !!seen.add(p.id));
}

/** A pack's file, checked against its listing; `progress` hears how much of it is there, up to 1. Rejects with a NetError. */
export async function fetchPack(l: PackListing, progress: (fraction: number) => void, signal: AbortSignal, get: typeof fetch = fetch, stallMs = STALL): Promise<Uint8Array> {
  const stop = new AbortController(), cancel = () => stop.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopped = new Promise<never>((_, no) => stop.signal.addEventListener('abort', () => no(new NetError(signal.aborted ? 'cancelled' : 'broken'))));
  stopped.catch(() => {});
  /** Waits for `p`, but not longer than nothing may come, and not after a cancel. */
  const soon = <T>(p: Promise<T>): Promise<T> => {
    clearTimeout(timer);
    timer = setTimeout(cancel, stallMs);
    return Promise.race([p, stopped]);
  };
  signal.addEventListener('abort', cancel);
  if (signal.aborted) cancel();
  let started = false;
  try {
    if (signal.aborted) throw new NetError('cancelled');
    const answer = await soon(get(PACKS_URL + l.file, { ...HOW, signal: stop.signal }));
    if (!answer.ok || !answer.body) throw new NetError('down');
    started = true;
    const all = new Uint8Array(l.size), reader = answer.body.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await soon(reader.read());
      if (done) break;
      if (at + value.length > all.length) {
        void reader.cancel().catch(() => {});
        throw new NetError('damaged');
      }
      all.set(value, at);
      at += value.length;
      progress(at / all.length);
    }
    if (at !== all.length || (await sha256(all)) !== l.sha256) throw new NetError('damaged');
    if (signal.aborted) throw new NetError('cancelled');
    return all;
  } catch (e) {
    if (signal.aborted) throw new NetError('cancelled');
    if (e instanceof NetError) throw e;
    throw new NetError(started ? 'broken' : 'offline');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    stop.abort();
  }
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
