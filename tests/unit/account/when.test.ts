import { expect, it } from 'vitest';
import { daysLeft, megabytes, roomWords, sinceWords, whenWords } from '../../../src/account/when';

const at = (...d: [number, number, number, number?, number?]) => new Date(d[0], d[1], d[2], d[3] ?? 0, d[4] ?? 0).getTime();

it('says when', () => {
  const now = at(2027, 0, 2, 22, 0), w = (...d: [number, number, number, number?, number?]) => whenWords(at(...d), now);
  expect([w(2027, 0, 2, 21, 4), w(2027, 0, 1, 23, 59), w(2026, 11, 31, 23, 59), w(2026, 4, 3)]).toEqual(['today 21:04', 'yesterday 23:59', '31 December 2026', '3 May 2026']);
  expect(whenWords(at(2027, 11, 28), at(2027, 11, 31))).toBe('28 December');
  // The website's clock may be a little behind or ahead.
  expect(whenWords(now + 60_000, now)).toBe('today 22:01');
  // The night the clocks change has an hour more or less.
  expect(whenWords(at(2027, 2, 27, 12), at(2027, 2, 28, 12))).toBe('yesterday 12:00');
});

it('counts the days left, and megabytes', () => {
  const day = 86_400_000;
  expect([daysLeft(0, 0), daysLeft(0, day * 1.5), daysLeft(0, day * 29.5), daysLeft(0, day * 40)]).toEqual(['30 days left', '29 days left', '1 day left', '1 day left']);
  expect([0, 1, 440_000, 12_400_000, 100_000_000].map(megabytes)).toEqual(['0', '0.1', '0.4', '12', '100']);
});

it('says since when, and how full the account is', () => {
  expect(sinceWords(new Date(2027, 0, 2, 12).getTime())).toBe('January 2027');
  expect(roomWords({ limits: { projects: 10, bytes: 100_000_000 }, used: { projects: 3, bytes: 12_000_000 } })).toBe('3 of 10 projects · 12 of 100 MB');
});
