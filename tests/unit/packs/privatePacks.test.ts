// Packs whose art lives in the private repository, checked out as private-packs/. On GitHub that folder isn't there.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PACKS } from '../../../tools/art/packs';
import { picturesOf } from '../../../tools/packs/folder';
import { PRIVATE_PIECES, PRIVATE_SOURCES, SOURCES } from '../../../tools/packs/sources';
import { isPackId } from '../../../src/packs/packFile';

const ROOT = join(__dirname, '../../..');
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'packs-')); });
afterEach(() => rmSync(root, { recursive: true }));

test("a pack's pictures are in packs/, or for a private one in its own folder", () => {
  mkdirSync(join(root, 'packs/open'), { recursive: true });
  mkdirSync(join(root, 'private-packs/closed'), { recursive: true });
  expect(picturesOf('open', root)).toBe(join(root, 'packs/open/'));
  expect(picturesOf('closed', root)).toBe(join(root, 'private-packs/closed/pictures/'));
  expect(() => picturesOf('jungle', root)).toThrow('There is no pack jungle in packs/ or private-packs/');
});

test('nothing private is in this repository', () => {
  expect(execFileSync('git', ['ls-files', 'private-packs'], { cwd: ROOT, encoding: 'utf8' })).toBe('');
  expect(readdirSync(join(ROOT, 'packs')).filter((d) => d !== 'out')).toEqual(Object.keys(PACKS));
});

test('a private pack is found by its folder, and is never one of the public ones', () => {
  expect(Object.keys(SOURCES)).toEqual(['haunted-valley', 'small-pack', ...Object.keys(PRIVATE_SOURCES)]);
  expect(Object.keys(PRIVATE_PIECES)).toEqual(Object.keys(PRIVATE_SOURCES));
  for (const [id, source] of Object.entries(PRIVATE_SOURCES)) {
    expect(isPackId(id), id).toBe(true);
    expect(source.needs, id).toMatch(/^\d+\.\d+\.\d+$/);
    expect(source.pieces, id).toBe(PRIVATE_PIECES[id]);
  }
});
