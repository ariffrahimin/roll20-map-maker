import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]));
const text = (f: string) => readFileSync(f, 'utf8');

test('the app calls itself Cartogrim everywhere, never by its old name', () => {
  const seen = ['index.html', ...files('src').filter((f) => /\.(ts|css)$/.test(f)), ...files('src-tauri/src')];
  expect(seen.filter((f) => text(f).includes('Map Maker'))).toEqual([]);
  expect(text('index.html')).toContain('<title>Cartogrim</title>');
});

test('what saved maps, settings and updates are found by keeps its old name', () => {
  const conf = JSON.parse(text('src-tauri/tauri.conf.json'));
  expect(conf.identifier).toBe('app.mapmaker.desktop');
  // The installer's own name changes with the next desktop version: on Windows a new name installs beside the old app.
  expect(conf.productName).toBe('Map Maker');
  expect(conf.app.windows[0].title).toBe('Cartogrim');
  expect(text('src/platform/web.ts')).toContain("indexedDB.open('map-maker', 1)");
});
