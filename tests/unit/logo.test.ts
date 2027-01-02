import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const size = (png: string) => { const b = readFileSync(png); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('a browser tab shows the tower of Cartogrim', () => {
  const [, file] = /<link rel="icon" type="image\/svg\+xml" href="\/([^"]+)"/.exec(readFileSync('index.html', 'utf8')) ?? [];
  expect(file).toBeDefined();
  expect(readFileSync(file!, 'utf8')).toContain('<svg');
});

test('the desktop app has its own icon, in every size its settings name', () => {
  const { icon } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).bundle as { icon: string[] };
  for (const f of icon) expect(existsSync(`src-tauri/${f}`), f).toBe(true);
  expect(size('src-tauri/icons/32x32.png')).toEqual([32, 32]);
  expect(size('src-tauri/icons/128x128@2x.png')).toEqual([256, 256]);
  // Made from the drawings beside them: docs/logo.md says how.
  for (const f of ['logo-mac.svg', 'logo-windows.svg']) expect(readFileSync(`src-tauri/icons/${f}`, 'utf8')).toContain('#9c3224');
});
