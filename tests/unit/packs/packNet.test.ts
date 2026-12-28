import { createHash } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import type { PackListing } from '../../../src/packs/packFile';
import { NET_WORDS, NetError, PACKS_URL, fetchList, fetchPack, pictureUrl } from '../../../src/packs/packNet';

const bytes = Uint8Array.from({ length: 300 }, (_, i) => i % 251);
const listing: PackListing = {
  id: 'tiny', name: 'Tiny pack', version: 1, needs: '0.10.0', blurb: 'A few things.', pieces: 2, maps: 1, rooms: 1,
  size: bytes.length, file: 'tiny-1.zip', picture: 'tiny-1.webp', sha256: createHash('sha256').update(bytes).digest('hex'),
};
const kind = (p: Promise<unknown>) => p.then(() => 'done', (e) => (e instanceof NetError ? e.kind : String(e)));
const page = () => new Response('<!doctype html><title>Map Maker</title>', { headers: { 'content-type': 'text/html' } });

describe('the list', () => {
  const list = (raw: unknown) => vi.fn(async (..._: Parameters<typeof fetch>) => new Response(JSON.stringify(raw)));

  test('is asked for anew each time, with nothing about the user', async () => {
    const get = list({ format: 1, packs: [listing] });
    expect(await fetchList(get)).toEqual([listing]);
    expect(get).toHaveBeenCalledTimes(1);
    const [url, how] = get.mock.calls[0];
    expect(url).toBe(`${PACKS_URL}packs.json`);
    expect(how).toMatchObject({ cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(how?.headers).toBeUndefined();
  });

  test('that does not come says why', async () => {
    expect(await kind(fetchList(async () => { throw new TypeError('Failed to fetch'); }))).toBe('offline');
    expect(await kind(fetchList(async () => new Response('', { status: 500 })))).toBe('down');
    expect(await kind(fetchList(async () => new Response('', { status: 404 })))).toBe('down');
    expect(await kind(fetchList(async () => page()))).toBe('unreadable');
    expect(await kind(fetchList(list([])))).toBe('unreadable');
    expect(await kind(fetchList(list({ format: 1, packs: 'none' })))).toBe('unreadable');
    expect(await kind(fetchList(list({ format: 2, packs: 'elsewhere' })))).toBe('newer');
  });

  test('that never comes ends after a while', async () => {
    const get = (_: unknown, how?: RequestInit) => new Promise<Response>((_ok, no) => how!.signal!.addEventListener('abort', () => no(how!.signal!.reason)));
    expect(await kind(fetchList(get as typeof fetch, 20))).toBe('offline');
  });

  test('comes on a Mac whose web view has no AbortSignal.timeout', async () => {
    const { timeout } = AbortSignal;
    (AbortSignal as any).timeout = undefined;
    try {
      expect(await fetchList(list({ format: 1, packs: [listing] }))).toEqual([listing]);
    } finally {
      AbortSignal.timeout = timeout;
    }
  });

  test('leaves out entries that make no sense', async () => {
    const bad = [
      { file: '../tiny.zip' }, { file: 'https://example.com/a.zip' }, { picture: 'a b.webp' }, { size: 25_000_001 }, { size: 0 }, { id: 'A' }, { id: undefined },
      { name: '' }, { version: 0 }, { needs: 'soon' }, { sha256: 'abc' }, { pieces: '2' }, { blurb: 7 },
    ].map((x) => ({ ...listing, ...x }));
    const other = { ...listing, id: 'other', extra: 1 };
    expect((await fetchList(list({ format: 1, packs: [...bad, null, listing, { ...listing, name: 'Twice' }, other] }))).map((l) => [l.id, l.name])).toEqual([['tiny', 'Tiny pack'], ['other', 'Tiny pack']]);
  });
});

test('a picture is beside the list', () => {
  expect(pictureUrl(listing)).toBe('https://map-maker-site.pages.dev/packs/tiny-1.webp');
});

describe('a download', () => {
  /** A response in these pieces; after them it ends, breaks off or hangs. */
  const response = (pieces: Uint8Array[], then: 'end' | 'break' | 'hang' = 'end', cancelled = () => {}) => {
    let i = 0;
    return new Response(new ReadableStream<Uint8Array>({
      pull(c) {
        if (i < pieces.length) c.enqueue(pieces[i++]);
        else if (then === 'end') c.close();
        else if (then === 'break') c.error(new TypeError('network error'));
        else return new Promise(() => {});
      },
      cancel: cancelled,
    }, { highWaterMark: 0 }));
  };
  const three = [bytes.slice(0, 100), bytes.slice(100, 250), bytes.slice(250)];
  const load = (get: typeof fetch, { progress = (_: number) => {}, signal = new AbortController().signal, stall = 1000 } = {}) => fetchPack(listing, progress, signal, get, stall);

  test('gives the file and tells how far it is', async () => {
    const get = vi.fn(async (..._: Parameters<typeof fetch>) => response(three)), seen: number[] = [];
    expect(await load(get, { progress: (f) => void seen.push(f) })).toEqual(bytes);
    expect(seen.map((f) => Math.round(f * 300))).toEqual([100, 250, 300]);
    expect(get.mock.calls[0][0]).toBe(`${PACKS_URL}tiny-1.zip`);
    expect(get.mock.calls[0][1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  });

  test('that is not the file is damaged', async () => {
    const wrong = bytes.slice();
    wrong[7]++;
    expect(await kind(load(async () => response([wrong])))).toBe('damaged');
    expect(await kind(load(async () => page()))).toBe('damaged');
    expect(await kind(load(async () => response(three.slice(0, 2))))).toBe('damaged');
    const stopped = vi.fn();
    expect(await kind(load(async () => response([bytes, bytes, bytes], 'hang', stopped)))).toBe('damaged');
    expect(stopped).toHaveBeenCalled();
  });

  test('that breaks off or stops coming is broken', async () => {
    expect(await kind(load(async () => response(three.slice(0, 1), 'break')))).toBe('broken');
    let signal: AbortSignal | undefined;
    expect(await kind(load(async (_, how) => { signal = how!.signal!; return response(three.slice(0, 1), 'hang'); }, { stall: 20 }))).toBe('broken');
    expect(signal!.aborted).toBe(true);
    expect(await kind(load(((_: unknown, how: RequestInit) => new Promise((_ok, no) => how.signal!.addEventListener('abort', () => no(how.signal!.reason)))) as typeof fetch, { stall: 20 }))).toBe('broken');
  });

  test('that never starts says whether the website or the connection is at fault', async () => {
    expect(await kind(load(async () => { throw new TypeError('Failed to fetch'); }))).toBe('offline');
    expect(await kind(load(async () => new Response('', { status: 503 })))).toBe('down');
    expect(await kind(load(async () => new Response('', { status: 404 })))).toBe('down');
  });

  test('can be cancelled, at any time', async () => {
    const early = AbortSignal.abort();
    expect(await kind(load(async (_, how) => { how!.signal!.throwIfAborted(); return response(three); }, { signal: early }))).toBe('cancelled');
    const later = new AbortController();
    const loading = kind(load(async () => response(three.slice(0, 1), 'hang'), { signal: later.signal, progress: () => later.abort() }));
    expect(await loading).toBe('cancelled');
  });
});

test('there are words for every problem', () => {
  expect(NET_WORDS).toEqual({
    offline: "Map Maker can't reach the website. Check your internet connection, or try again later.",
    down: 'The website has a problem right now. Try again later.',
    unreadable: "The website's list of packs can't be read. Try again later.",
    broken: 'The download broke off. Nothing was changed. Try again.',
    damaged: 'What came down is damaged. Nothing was changed. Try again.',
    newer: "The website's packs need a newer Map Maker. Update Map Maker first.",
  });
});
