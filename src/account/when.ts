import type { Me } from './api';

const DAY = 86_400_000, KEPT_DAYS = 30;
const dayOf = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/** When something was, for a list: "today 21:04", "yesterday 9:30", "28 December", "3 May 2026". */
export function whenWords(t: number, now: number): string {
  const d = new Date(t), days = Math.round((dayOf(now) - dayOf(t)) / DAY), time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (days <= 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });
}

/** How long a deleted project can still be brought back. */
export function daysLeft(deleted: number, now: number): string {
  const n = Math.max(1, Math.ceil(KEPT_DAYS - (now - deleted) / DAY));
  return n === 1 ? '1 day left' : `${n} days left`;
}

/** Megabytes as people read them: 0, 0.4, 12. */
export function megabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return String(mb && mb < 9.95 ? Math.max(0.1, Math.round(mb * 10) / 10) : Math.round(mb));
}

/** The month of a day long ago: "January 2027". */
export const sinceWords = (t: number): string => new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** How full the account is: "3 of 10 projects · 12 of 100 MB". */
export const roomWords = ({ used, limits }: Pick<Me, 'used' | 'limits'>): string => `${used.projects} of ${limits.projects} projects · ${megabytes(used.bytes)} of ${megabytes(limits.bytes)} MB`;
