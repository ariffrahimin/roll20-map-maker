import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const { endpoints, pubkey } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater as { endpoints: string[]; pubkey: string };

test('the website is asked first, then its older address, GitHub last', () => {
  expect(endpoints).toEqual([
    'https://cartogrim.com/api/update',
    'https://map-maker-site.pages.dev/api/update',
    'https://github.com/ariffrahimin/roll20-map-maker/releases/latest/download/latest.json',
  ]);
});

test('the public key is the one that installed apps trust: with another, none of them could update', () => {
  expect(createHash('sha256').update(pubkey).digest('hex')).toBe('d60c4bf4d6128c4ac322266507dc3398013fdedc0c76a334ea87285726da64b9');
});
