import { expect, test } from 'vitest';
import { base64Bytes } from '../../../src/export/imageExport';

test.each([0, 1, 2, 3, 4, 5, 100_000])('base64Bytes writes what btoa does for %i bytes', (length) => {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8)) % 256);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  expect(new TextDecoder().decode(base64Bytes(bytes))).toBe(btoa(s));
});

test('base64Bytes leaves the room asked for before and after', () => {
  const out = base64Bytes(Uint8Array.of(255, 254), 3, 2);
  expect([...out]).toEqual([0, 0, 0, ...new TextEncoder().encode('//4='), 0, 0]);
});
