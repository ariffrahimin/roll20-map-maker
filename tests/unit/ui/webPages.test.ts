import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PACKS_URL } from '../../../src/packs/packNet';
import { SITE } from '../../../src/site';
import { pageUrl } from '../../../src/ui/webPages';

test('each page has its address, and only the report page is told the version and the system', () => {
  expect(SITE).toBe('https://map-maker-site.pages.dev/');
  expect(PACKS_URL).toBe(`${SITE}packs/`);
  expect(pageUrl('guide', '0.10.1', true)).toBe(`${SITE}guide/`);
  expect(pageUrl('changelog', '0.10.1', false)).toBe(`${SITE}changelog/`);
  expect(pageUrl('report', '0.10.1', true)).toBe(`${SITE}report/?version=0.10.1&system=Mac`);
  expect(pageUrl('report', '0.10.1', false)).toBe(`${SITE}report/?version=0.10.1&system=Windows`);
});

test('the desktop app may open addresses of the website, and none besides', () => {
  const { permissions } = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')) as { permissions: (string | { identifier: string })[] };
  const opener = permissions.filter((p) => (typeof p === 'string' ? p : p.identifier).startsWith('opener:'));
  expect(opener).toEqual([{ identifier: 'opener:allow-open-url', allow: [{ url: `${SITE}*` }] }]);
});
