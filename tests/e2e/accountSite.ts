import { createHash, randomUUID } from 'node:crypto';
import type { BrowserContext, Page, Route } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { createMap } from '../../src/model/mapDoc';
import { listingOf, SMALL } from './packSite';

interface Project { id: string; name: string; maps: number; size: number; edited: number; revision: string; deleted: number | null; uses: string[]; file: Buffer }
interface Kept { revision: string; file: Buffer }
export interface Call { method: string; path: string; answer: string }

const refusal = (code: string, more = {}) => ({ code, more });
const STATUS: Record<string, number> = { bad: 400, login: 401, origin: 403, 'other-account': 403, 'not-found': 404, newer: 409, deleted: 410, large: 413, kind: 415, down: 503, projects: 507, space: 507, ceiling: 507 };

/** One person's account on a made-up website, by the same rules as the real one. Several browsers may use it. */
export class AccountSite {
  me = { id: 'acc-mira', name: 'Mira', plan: 'free', joined: Date.UTC(2027, 0, 2, 12), logins: ['google'], limits: { projects: 10, bytes: 100_000_000 } };
  projects = new Map<string, Project>();
  pictures = new Map<string, Buffer>();
  kept = new Map<string, Kept>();
  calls: Call[] = [];
  /** Who is logged in now, when that is somebody else; null for nobody. */
  someone: { id: string; name: string } | null | undefined = undefined;
  /** Whether the account was deleted. */
  gone = false;
  offline = false;
  /** The editor that the website has now. */
  editor = 'test';
  packs = true;
  /** Answers in place of the account: a refusal's word, or null for the account's own answer. */
  on: (method: string, path: string) => string | null | Promise<string | null> = () => null;
  now = () => Date.now();

  async serve(to: Page | BrowserContext): Promise<this> {
    await to.route('**/api/my/**', (r) => this.answer(r));
    await to.route('**/packs/**', async (r) => {
      const file = new URL(r.request().url()).pathname.slice('/packs/'.length);
      if (this.offline || !this.packs) return r.abort();
      if (file === 'packs.json') return r.fulfill({ json: { format: 1, packs: [listingOf(SMALL)] } });
      if (file.endsWith('.zip')) return r.fulfill({ contentType: 'application/zip', body: Buffer.from(SMALL) });
      return r.fulfill({ contentType: 'image/webp', body: Buffer.from(unzipSync(SMALL)['cover.webp']) });
    });
    await to.route(/\/(login|account|guide|changelog|report|privacy)\//, (r) => r.fulfill({ contentType: 'text/html', body: '<title>A page of the website</title>' }));
    return this;
  }

  /** The saves that were asked for, and what became of each. */
  saves = () => this.calls.filter((c) => c.method === 'PUT' && c.path.startsWith('projects/')).map((c) => c.answer);
  living = () => [...this.projects.values()].filter((p) => p.deleted === null);
  /** A project's maps as they are online. */
  maps = (p = this.living()[0]) => {
    const files = unzipSync(new Uint8Array(p.file)), text = (k: string) => JSON.parse(Buffer.from(files[k]).toString());
    return Object.keys(files).filter((k) => k.endsWith('/map.json')).map(text) as { name: string; objects: { id: string; asset: string; pos: { x: number; y: number } }[]; names?: { items: { text: string }[] } }[];
  };
  get used() {
    const sum = (list: Iterable<{ length: number }>) => [...list].reduce((n, b) => n + b.length, 0);
    return sum([...this.projects.values()].map((p) => p.file)) + sum(this.pictures.values()) + sum([...this.kept.values()].map((k) => k.file));
  }

  private async answer(route: Route): Promise<void> {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.slice('/api/my/'.length), method = req.method(), call: Call = { method, path: path + url.search, answer: '' };
    this.calls.push(call);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: { 'X-Editor': this.editor } });
    try {
      if (this.offline) {
        call.answer = 'offline';
        return await route.abort();
      }
      const who = this.someone === undefined ? this.me : this.someone, said = await this.on(method, path);
      if (!who || said === 'login') throw refusal('login');
      const meant = req.headers()['x-account'];
      if (meant && meant !== who.id) throw refusal('other-account');
      if (said) throw refusal(said);
      const body = req.postDataBuffer() ?? Buffer.alloc(0), [kind, id] = path.split('/');
      call.answer = 'ok';
      if (path === 'account' && method === 'PATCH') {
        const name = String(JSON.parse(body.toString()).name ?? '').replace(/\s+/g, ' ').trim();
        if (!name) throw refusal('bad');
        this.me.name = [...name].slice(0, 80).join('');
        return await json({ name: this.me.name });
      }
      if (path === 'account' && method === 'DELETE') {
        if (JSON.parse(body.toString()).name?.trim() !== who.name) throw refusal('bad');
        this.gone = true;
        this.someone = null;
        for (const all of [this.projects, this.pictures, this.kept]) all.clear();
        return await json({});
      }
      if (path === 'account') return await json({ ...this.me, ...who, used: { projects: this.living().length, bytes: this.used } });
      if (path === 'logout') { this.someone = null; return await json({}); }
      if (kind === 'projects') return await this.project(route, method, id, body, url, json);
      if (kind === 'pictures') {
        if (method === 'PUT') {
          if (createHash('sha256').update(body).digest('hex') !== id) throw refusal('bad');
          this.pictures.set(id, body);
          return await json({});
        }
        if (!this.pictures.has(id)) throw refusal('not-found');
        return await route.fulfill({ body: this.pictures.get(id)!, headers: { ETag: `"${id}"`, 'Content-Type': 'image/png' } });
      }
      if (!id) return await json({ items: [...this.kept].map(([key, k]) => ({ key, size: k.file.length, revision: k.revision })) });
      if (method === 'PUT') { const revision = randomUUID(); this.kept.set(id, { revision, file: body }); return await json({ revision }); }
      if (method === 'DELETE') { this.kept.delete(id); return await json({}); }
      const k = this.kept.get(id);
      if (!k) throw refusal('not-found');
      return await route.fulfill({ body: k.file, headers: { 'X-Revision': k.revision, 'Content-Type': 'application/octet-stream' } });
    } catch (e) {
      const r = e as { code?: string; more?: object };
      if (!r.code) throw e;
      call.answer = r.code;
      await json({ error: r.code, ...r.more }, STATUS[r.code]);
    }
  }

  private async project(route: Route, method: string, id: string | undefined, body: Buffer, url: URL, json: (b: unknown, s?: number) => Promise<void>): Promise<void> {
    if (!id) return json({ now: this.now(), projects: [...this.projects.values()].sort((a, b) => b.edited - a.edited).map(({ uses: _u, file: _f, ...p }) => p) });
    const row = this.projects.get(id);
    if (method === 'PUT') {
      const end = body.indexOf(10), label = JSON.parse(body.subarray(0, end).toString()), file = body.subarray(end + 1);
      if (!label.from?.length || !/^[\w-]{22}$/.test(label.revision) || file.subarray(0, 2).toString() !== 'PK') throw refusal('bad');
      if (row?.deleted) throw refusal('deleted');
      if (!row && !label.from.includes('')) throw refusal('deleted');
      if (row && row.revision !== label.revision && !label.from.includes(row.revision)) throw refusal('newer', { revision: row.revision, edited: row.edited });
      if (!row && this.living().length >= this.me.limits.projects) throw refusal('projects');
      if (row?.revision !== label.revision) this.projects.set(id, { id, name: label.name, maps: label.maps, size: file.length, edited: this.now(), revision: label.revision, deleted: null, uses: label.uses, file });
      return json({ revision: label.revision, edited: this.projects.get(id)!.edited, lacking: label.uses.filter((h: string) => !this.pictures.has(h)) });
    }
    if (!row) throw refusal('not-found');
    if (method === 'GET') return route.fulfill({ body: row.file, headers: { 'X-Revision': row.revision, 'X-Name': encodeURIComponent(row.name), 'Content-Type': 'application/zip' } });
    if (method === 'DELETE') {
      if (url.searchParams.has('forever')) this.projects.delete(id);
      else row.deleted = this.now();
      return json({});
    }
    const { name, deleted } = JSON.parse(body.toString());
    if (deleted === false) {
      if (this.living().length >= this.me.limits.projects) throw refusal('projects');
      row.deleted = null;
    } else {
      if (row.deleted) throw refusal('deleted');
      Object.assign(row, { name, revision: randomUUID() });
    }
    return json({ revision: row.revision });
  }
}

/** A project of plain maps, as an earlier visit left it online. */
export function putProject(site: AccountSite, name: string, edited: number, maps = 1): string {
  const id = randomUUID(), files: Record<string, Uint8Array> = {}, index: { id: string; name: string }[] = [];
  for (let i = 1; i <= maps; i++) {
    const { layers, ...map } = createMap({ name: `Map ${i}`, width: 12, height: 10 }), at = `maps/map0000${i}`;
    const plain = layers.map((l) => {
      if (l.kind !== 'paint' || !l.ground) return l;
      const { weights, ...ground } = l.ground;
      weights.forEach((w, n) => { files[`${at}/ground/weights-${n}.bin`] = new Uint8Array(w); });
      return { ...l, ground };
    });
    files[`${at}/map.json`] = strToU8(JSON.stringify({ ...map, layers: plain }));
    index.push({ id: `map0000${i}`, name: map.name });
  }
  files['project.json'] = strToU8(JSON.stringify({ format: 1, name, maps: index }));
  site.projects.set(id, { id, name, maps, size: 1000, edited, revision: randomUUID().replaceAll('-', '').slice(0, 22), deleted: null, uses: [], file: Buffer.from(zipSync(files)) });
  return id;
}

/** The editor as part of the website, on a clock that the test moves, with a new project open. */
export async function openEditor(page: Page, site: AccountSite, { project = true } = {}): Promise<void> {
  await page.clock.install({ time: site.now() });
  await site.serve(page);
  await page.goto('/editor/');
  await page.waitForFunction(() => (window as any).__app?.ready === true && !!(window as any).__shell, null, { timeout: 30_000 });
  if (!project) return;
  await page.evaluate(() => (window as any).__shell.actions.startBlank());
  await page.locator('section.start-screen').waitFor({ state: 'hidden' });
  await page.evaluate(() => (window as any).__app.renderer.settled());
}
