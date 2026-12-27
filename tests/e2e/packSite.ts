import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export const SMALL: Uint8Array = new Uint8Array(readFileSync(new URL('../fixtures/small-pack.zip', import.meta.url)));
export const SITE = 'https://map-maker-site.pages.dev/packs/';

/** The small pack with another label or other pictures. */
export function changed(edit: (label: any, files: Record<string, Uint8Array>) => void): Uint8Array {
  const files = unzipSync(SMALL), label = JSON.parse(strFromU8(files['pack.json']));
  edit(label, files);
  return zipSync({ ...files, 'pack.json': strToU8(JSON.stringify(label)) });
}
/** Its second version: the lawn is plain grey. */
export const SECOND = changed((label, files) => { label.version = 2; files['art/test-lawn.webp'] = files['rooms/test-room.webp']; });

export function listingOf(zip: Uint8Array, more: object = {}) {
  const { pieces, maps, rooms, id, name, version, needs, blurb } = JSON.parse(strFromU8(unzipSync(zip)['pack.json']));
  return {
    id, name, version, needs, blurb, pieces: pieces.length, maps: maps.length, rooms: rooms.length, size: zip.length,
    file: `${id}-${version}.zip`, picture: `${id}.webp`, sha256: createHash('sha256').update(zip).digest('hex'), ...more,
  };
}

/** Answers for the website; `asked` has every address asked for. `zip` and `list` can be changed on the way, and `on` can answer first. */
export async function website(page: Page, zip = SMALL) {
  const site = { zip, list: null as object[] | null, asked: [] as string[], on: null as ((route: Route, file: string) => Promise<boolean>) | null };
  await page.route('https://map-maker-site.pages.dev/**', async (route) => {
    const url = route.request().url(), file = url.slice(SITE.length);
    site.asked.push(url);
    if (await site.on?.(route, file)) return;
    const headers = { 'access-control-allow-origin': '*' };
    if (file === 'packs.json') await route.fulfill({ headers, json: { format: 1, packs: site.list ?? [listingOf(site.zip)] } });
    else if (file.endsWith('.zip')) await route.fulfill({ headers, contentType: 'application/zip', body: Buffer.from(site.zip) });
    else await route.fulfill({ headers, contentType: 'image/webp', body: Buffer.from(unzipSync(SMALL)['cover.webp']) });
  });
  return site;
}
