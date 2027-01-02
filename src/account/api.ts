import { frame } from './frame';

/** Why the account didn't do what was asked. `offline` is everything that time may heal; `bad` is a call that it doesn't understand. */
const KINDS = ['login', 'other-account', 'not-found', 'newer', 'deleted', 'large', 'kind', 'projects', 'space', 'ceiling', 'bad'] as const;
export type Trouble = 'offline' | (typeof KINDS)[number];

export class AccountError extends Error {
  /** `revision`: the one online, when that is newer. */
  constructor(readonly kind: Trouble, readonly more: { revision?: string } = {}) {
    super(kind);
    this.name = 'AccountError';
  }
}

export type LoginWay = 'google' | 'discord';

export interface Me {
  id: string;
  name: string;
  plan: string;
  /** When the account was made, in ms. */
  joined: number;
  logins: LoginWay[];
  limits: { projects: number; bytes: number };
  used: { projects: number; bytes: number };
}

export interface OnlineProject {
  id: string;
  name: string;
  maps: number;
  size: number;
  /** In ms, by the website's clock. */
  edited: number;
  revision: string;
  /** Since when it is among the recently deleted ones, or null. */
  deleted: number | null;
}

/** What goes with a project: the revisions it may replace ('' for none there yet), the new one, and its own pictures by SHA-256. */
export interface SaveLabel {
  from: string[];
  revision: string;
  name: string;
  maps: number;
  uses: string[];
}

/** A saved room or the settings. */
export interface KeptItem {
  key: string;
  size: number;
  revision: string;
}

const WAIT = 30_000, WAIT_LONG = 120_000, SLOWEST = 50; // bytes in a millisecond, for what is sent

/** The calls to the account. Each rejects with an AccountError. */
export class AccountApi {
  private newVersion: (version: string) => void = () => {};
  private told = '';

  /** @param account Whose calls these are: the website refuses them once somebody else is logged in. @param version This editor's. */
  constructor(private readonly account: string | null, private readonly get: typeof fetch = (...a) => fetch(...a), private readonly version = '') {}

  /** Hears, once, which version of the editor the website has when it is another than this. */
  onNewVersion(cb: (version: string) => void): void {
    this.newVersion = cb;
  }

  me = () => this.json<Me>('account');
  projects = () => this.json<{ now: number; projects: OnlineProject[] }>('projects');
  rename = (id: string, name: string) => this.send(`projects/${id}`, 'PATCH', JSON.stringify({ name }));
  bringBack = (id: string) => this.send(`projects/${id}`, 'PATCH', JSON.stringify({ deleted: false }));
  /** `forever` only from the recently deleted ones. */
  remove = (id: string, forever = false) => this.send(`projects/${id}${forever ? '?forever' : ''}`, 'DELETE');
  sendPicture = (hash: string, bytes: Uint8Array) => this.send(`pictures/${hash}`, 'PUT', bytes);
  kept = async () => (await this.json<{ items: KeptItem[] }>('kept')).items;
  writeKept = async (key: string, data: Uint8Array) => (await this.json<{ revision: string }>(`kept/${key}`, { method: 'PUT', body: data as BodyInit })).revision;
  deleteKept = (key: string) => this.send(`kept/${key}`, 'DELETE');
  /** What the account made of the name. */
  changeName = async (name: string) => (await this.json<{ name: string }>('account', { method: 'PATCH', body: JSON.stringify({ name }) })).name;
  logout = (everywhere = false) => this.send('logout', 'POST', everywhere ? '{"everywhere":true}' : '{}');
  deleteAccount = (name: string) => this.send('account', 'DELETE', JSON.stringify({ name }));

  async open(id: string): Promise<{ file: Uint8Array; revision: string; name: string }> {
    const { bytes, headers } = await this.file(`projects/${id}`, 'X-Revision');
    return { file: bytes, revision: headers.get('X-Revision')!, name: decodeURIComponent(headers.get('X-Name') ?? '') };
  }

  save(id: string, label: SaveLabel, file: Uint8Array): Promise<{ revision: string; edited: number; lacking: string[] }> {
    return this.json(`projects/${id}`, { method: 'PUT', body: frame(label, file) });
  }

  async picture(hash: string): Promise<Uint8Array> {
    return (await this.file(`pictures/${hash}`, 'ETag')).bytes;
  }

  async readKept(key: string): Promise<Uint8Array> {
    return (await this.file(`kept/${key}`, 'X-Revision')).bytes;
  }

  private async send(path: string, method: string, body?: BodyInit | Uint8Array): Promise<void> {
    await this.json(path, { method, body: body as BodyInit });
  }

  private async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const { bytes } = await this.call(path, init, WAIT);
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    } catch {
      throw new AccountError('offline');
    }
  }

  /** Something in the way, such as a hotel's login page, doesn't send the header that the account always does. */
  private async file(path: string, sign: string): Promise<{ bytes: Uint8Array; headers: Headers }> {
    const got = await this.call(path, {}, WAIT_LONG);
    if (!got.headers.has(sign)) throw new AccountError('offline');
    return got;
  }

  private async call(path: string, init: RequestInit, wait: number): Promise<{ bytes: Uint8Array; headers: Headers }> {
    const stop = new AbortController(), { body } = init;
    // How much of it is sent isn't known, so what is large gets its time at once.
    const limit = body instanceof Uint8Array ? Math.max(WAIT_LONG, body.length / SLOWEST) : wait;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), limit);
    };
    let answer: Response, bytes: Uint8Array;
    try {
      alive();
      answer = await this.get(`/api/my/${path}`, { ...init, signal: stop.signal, headers: { ...(typeof body === 'string' && { 'Content-Type': 'application/json' }), ...(this.account !== null && { 'X-Account': this.account }) } });
      bytes = await readAll(answer, alive);
    } catch {
      throw new AccountError('offline');
    } finally {
      clearTimeout(timer);
    }
    const names = answer.headers.get('X-Editor');
    if (this.version && names && names !== this.version && names !== this.told) {
      this.told = names;
      this.newVersion(names);
    }
    if (!answer.ok) throw refusal(answer.status, bytes);
    return { bytes, headers: answer.headers };
  }
}

async function readAll(answer: Response, alive: () => void): Promise<Uint8Array> {
  const parts: Uint8Array[] = [], reader = answer.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    alive();
    parts.push(part.value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function refusal(status: number, bytes: Uint8Array): AccountError {
  let said: { error?: unknown; revision?: unknown } | null = null;
  try {
    said = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // Not from the account.
  }
  const kind = KINDS.find((k) => k === said?.error);
  if (!kind || (status >= 500 && status !== 507) || status === 429) return new AccountError('offline');
  return new AccountError(kind, typeof said!.revision === 'string' ? { revision: said!.revision } : {});
}
