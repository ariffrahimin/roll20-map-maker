import { AccountError, type AccountApi, type Me } from './api';

/** What is known about the person whose account is open. The circle, its menu and the profile show this, and hear when it changes. */
export class Person {
  private known: Me;
  private out = false;
  private asked = 0;
  private answered = 0;
  private listeners = new Set<() => void>();

  /** @param windows The other windows hear 'person' when something changed here. */
  constructor(me: Me, private readonly api: Pick<AccountApi, 'me' | 'changeName'>, private readonly windows: Pick<BroadcastChannel, 'postMessage'>) {
    this.known = me;
  }

  get me(): Me { return this.known; }
  /** Whether the login has ended. The person stays the one whose work is open. */
  get loggedOut(): boolean { return this.out; }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Asks the account again. Without an answer everything stays as it was. */
  async refresh(): Promise<void> {
    const asked = ++this.asked;
    try {
      const me = await this.api.me();
      if (asked !== this.asked) return;
      this.answered = asked;
      this.known = me;
      this.out = false;
      this.tell();
    } catch (e) {
      if (asked !== this.asked) return;
      this.answered = asked;
      if (e instanceof AccountError && e.kind === 'login') this.ended(true);
    }
  }

  async changeName(name: string): Promise<void> {
    const given = await this.api.changeName(name);
    this.known = { ...this.known, name: given };
    this.tell();
    this.windows.postMessage('person');
    // An answer that is still on its way may have the old name.
    if (this.answered !== this.asked) void this.refresh();
  }

  /** A save found that the login has ended, or that it is back. */
  ended(is: boolean): void {
    if (this.out === is) return;
    this.out = is;
    this.tell();
  }

  private tell(): void {
    for (const cb of [...this.listeners]) cb();
  }
}

/** The first whole character of a name, for the circle. */
export function firstLetter(name: string): string {
  const [first] = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name.trim());
  return (first?.segment ?? '').toUpperCase();
}
