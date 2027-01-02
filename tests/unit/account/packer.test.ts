import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import { Packer, stored, writeZip } from '../../../src/account/packer';

const big = (seed: number) => Uint8Array.from({ length: 300_000 }, (_, i) => ((i >> 5) * seed) & 255);
const files = () => ({ 'project.json': strToU8('{"a":1}'), 'maps/a/ground/weights-0.bin': big(3), 'maps/a/map.json': strToU8('x'.repeat(5000)), 'maps/a/empty.bin': new Uint8Array() });

it.each([false, true])('packs files that any reader opens (in a hurry: %s)', async (hurry) => {
  const picture = new Uint8Array([137, 80, 78, 71, 1, 2, 3]), zip = writeZip([...(await new Packer().pack(files(), hurry)), stored('assets/höhle.png', picture)]);
  expect(unzipSync(zip)).toEqual({ ...files(), 'assets/höhle.png': picture });
  expect(zip.length).toBeLessThan(30_000);
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  try {
    writeFileSync(join(dir, 'a.zip'), zip);
    expect(execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))', join(dir, 'a.zip')], { encoding: 'utf8' }).trim()).toBe('None 5');
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it('packs only what changed', async () => {
  const packer = new Packer(), first = await packer.pack(files()), next = files();
  next['maps/a/ground/weights-0.bin'][123_456] ^= 1;
  const second = await packer.pack(next);
  expect(second.map((p, i) => p === first[i])).toEqual([true, false, true, true]);
  expect(unzipSync(writeZip(second))).toEqual(next);
  // What is gone isn't remembered.
  await packer.pack({ 'project.json': files()['project.json'] });
  expect((await packer.pack(files())).map((p, i) => p === second[i])).toEqual([true, false, false, false]);
});

it('takes the files as they are at the call', async () => {
  const now = files(), parts = new Packer().pack(now);
  now['maps/a/ground/weights-0.bin'].fill(0);
  now['project.json'].fill(0);
  expect(unzipSync(writeZip(await parts))).toEqual(files());
});

it("doesn't wait for a part that is still being packed when it is in a hurry", async () => {
  const packer = new Packer(), slow = packer.pack(files());
  let done = false;
  void packer.pack(files(), true).then(() => (done = true));
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(done).toBe(true);
  await slow;
});
