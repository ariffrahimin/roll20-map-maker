import { WebPlatform } from '../platform/web';
import { AccountError, type AccountApi } from './api';

const SETTINGS = 'settings.json', ROOM = 'room-', PACK = 'pack-';
const isKept = (key: string) => key === SETTINGS || key.startsWith(ROOM);

/**
 * The browser for one account. Art packs are everyone's here. The settings and the saved rooms live in the account, with
 * a copy here that is used and written first. All else stays here under the account's name.
 */
export class AccountPlatform extends WebPlatform {
  private readonly mine: string;
  private settingsReady: Promise<unknown> = Promise.resolve();
  private roomsReady: Promise<unknown> = Promise.resolve();
  /** What goes to the account, one after the other. */
  private sending: Promise<unknown> = Promise.resolve();

  /** @param words Says why the account refused a room. */
  constructor(
    account: string,
    private readonly api: Pick<AccountApi, 'kept' | 'readKept' | 'writeKept' | 'deleteKept'>,
    private readonly words: (e: unknown) => string,
    private readonly store: Pick<WebPlatform, 'appDataRead' | 'appDataWrite' | 'appDataList' | 'appDataDelete'> = new WebPlatform(),
  ) {
    super();
    this.mine = `account:${account}:`;
  }

  private at = (key: string) => (key.startsWith(PACK) ? key : `${this.mine}${isKept(key) ? 'kept:' : ''}${key}`);
  /** There while the account hasn't heard of the last change of a room or the settings. */
  private waits = (key: string) => `${this.mine}waits:${key}`;
  private revisions = async (): Promise<Record<string, string>> => JSON.parse(new TextDecoder().decode((await this.store.appDataRead(`${this.mine}revisions`)) ?? undefined) || '{}');
  private async revise(key: string, revision: string | null): Promise<void> {
    const all = await this.revisions();
    if (revision === null) delete all[key]; else all[key] = revision;
    await this.store.appDataWrite(`${this.mine}revisions`, new TextEncoder().encode(JSON.stringify(all)));
  }

  /** Takes what is newer in the account, then sends what waits here. Without a connection all stays as it is. */
  bringUpToDate(): Promise<void> {
    const online = this.api.kept();
    online.catch(() => {});
    const take = (which: (key: string) => boolean) => this.take(online, which).catch(() => {});
    this.settingsReady = take((k) => k === SETTINGS);
    // One after the other: both write down which revisions are here.
    this.roomsReady = this.settingsReady.then(() => take((k) => k.startsWith(ROOM)));
    return this.roomsReady.then(() => this.sendWaiting());
  }

  private async take(online: ReturnType<AccountApi['kept']>, which: (key: string) => boolean): Promise<void> {
    const there = (await online).filter((i) => which(i.key)), have = await this.revisions(), kept = this.at(ROOM).slice(0, -ROOM.length);
    for (const { key, revision } of there) {
      if (have[key] === revision || (await this.store.appDataRead(this.waits(key)))) continue;
      await this.store.appDataWrite(this.at(key), await this.api.readKept(key));
      await this.revise(key, revision);
    }
    for (const at of await this.store.appDataList(kept)) {
      const key = at.slice(kept.length);
      if (!which(key) || there.some((i) => i.key === key) || (await this.store.appDataRead(this.waits(key)))) continue;
      await this.store.appDataDelete(at);
      await this.revise(key, null);
    }
  }

  override async appDataRead(key: string): Promise<Uint8Array | null> {
    // The editor can't start without the settings: on a slow line those from last time will do.
    if (key === SETTINGS) await Promise.race([this.settingsReady, new Promise((r) => setTimeout(r, 5000))]);
    return this.store.appDataRead(this.at(key));
  }

  override async appDataList(prefix: string): Promise<string[]> {
    const start = this.at(prefix), cut = prefix.startsWith(PACK) ? 0 : start.length - prefix.length;
    if (prefix.startsWith(ROOM)) await this.roomsReady;
    const own = (k: string) => cut === 0 || isKept(prefix) || !/^(kept|waits|copy):|^revisions$/.test(k);
    return (await this.store.appDataList(start)).map((k) => k.slice(cut)).filter(own);
  }

  override async appDataWrite(key: string, data: Uint8Array): Promise<void> {
    if (!isKept(key)) return this.store.appDataWrite(this.at(key), data);
    const before = await this.store.appDataRead(this.at(key));
    await this.store.appDataWrite(this.waits(key), new Uint8Array([1]));
    try {
      await this.store.appDataWrite(this.at(key), data);
    } catch (e) {
      await this.store.appDataDelete(this.waits(key));
      throw e;
    }
    const sent = this.send(key);
    if (key === SETTINGS) return void sent.catch(() => {});
    try {
      await sent;
    } catch (e) {
      if (isLater(e)) return;
      // The account won't have it: as if it had never been saved.
      if (before) await this.store.appDataWrite(this.at(key), before); else await this.store.appDataDelete(this.at(key));
      await this.store.appDataDelete(this.waits(key));
      throw new Error(this.words(e));
    }
  }

  override async appDataDelete(key: string): Promise<void> {
    if (isKept(key)) await this.store.appDataWrite(this.waits(key), new Uint8Array([1]));
    await this.store.appDataDelete(this.at(key));
    if (isKept(key)) await this.send(key).catch(() => {});
  }

  /** Tells the account of the last state of one of them, if it hasn't heard yet. */
  private send(key: string): Promise<void> {
    const sent = this.sending.then(async () => {
      if (!(await this.store.appDataRead(this.waits(key)))) return;
      const data = await this.store.appDataRead(this.at(key)), revision = data ? await this.api.writeKept(key, data) : await this.api.deleteKept(key).then(() => null);
      await this.revise(key, revision);
      // Written again meanwhile: that one is on its way too, and waits until then.
      if (same(data, await this.store.appDataRead(this.at(key)))) await this.store.appDataDelete(this.waits(key));
    });
    this.sending = sent.catch(() => {});
    return sent;
  }

  /** Tries again with all that waits. */
  async sendWaiting(): Promise<void> {
    await this.sending;
    for (const at of await this.store.appDataList(this.waits(''))) await this.send(at.slice(this.waits('').length)).catch(() => {});
  }

  /** Whether the account lacks a room or the settings as they are here. */
  waiting = async (): Promise<boolean> => (await this.store.appDataList(this.waits(''))).length > 0;
  /** Whether a window left work here that isn't in the account. */
  hasCopies = async (): Promise<boolean> => (await this.store.appDataList(`${this.mine}copy:`)).length > 0;

  /** Clears everything of this account from the browser. */
  async forget(): Promise<void> {
    for (const key of await this.store.appDataList(this.mine)) await this.store.appDataDelete(key);
  }
}

const isLater = (e: unknown) => !(e instanceof AccountError) || ['offline', 'login', 'other-account'].includes(e.kind);

function same(a: Uint8Array | null, b: Uint8Array | null): boolean {
  return a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
}
