import { expect, test } from 'vitest';
import { noticeMs } from '../../../src/ui/noticeBar';

test('a message stays 5 to 9 seconds, longer for longer ones', () => {
  expect([5, 40, 200].map((n) => noticeMs('x'.repeat(n)))).toEqual([5000, 6200, 9000]);
});
