import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountApi, AccountError } from '../../../src/account/api';

const H = 'a'.repeat(64), ID = '11111111-2222-4333-8444-555555555555', bytes = (s: string) => new TextEncoder().encode(s);
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
/** An api whose calls all get this answer, and the calls it made. */
function api(answer: (path: string) => Response | Promise<Response>, account: string | null = 'acc', version = '') {
  const calls: { path: string; init: RequestInit }[] = [];
  const get = (async (path: string, init: RequestInit = {}) => { calls.push({ path, init }); return answer(path); }) as typeof fetch;
  return { calls, api: new AccountApi(account, get, version) };
}
const trouble = (p: Promise<unknown>) => p.then(() => 'fine', (e) => (e instanceof AccountError ? [e.kind, e.more] : e));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it.each([
  [400, 'bad', 'bad'], [401, 'login', 'login'], [403, 'other-account', 'other-account'], [404, 'not-found', 'not-found'], [410, 'deleted', 'deleted'], [413, 'large', 'large'],
  [415, 'kind', 'kind'], [507, 'projects', 'projects'], [507, 'space', 'space'], [507, 'ceiling', 'ceiling'], [403, 'origin', 'offline'], [503, 'down', 'offline'], [418, 'teapot', 'offline'],
])('turns refusal %i %s into %s', async (status, error, kind) => {
  expect(await trouble(api(() => json({ error }, status)).api.projects())).toEqual([kind, {}]);
});

it('says which revision is newer', async () => {
  expect(await trouble(api(() => json({ error: 'newer', revision: 'r2', edited: 5 }, 409)).api.rename(ID, 'x'))).toEqual(['newer', { revision: 'r2' }]);
});

it("takes what isn't from the account for no connection", async () => {
  const page = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
  const answers = [page, () => new Response('bad gateway', { status: 502 }), () => json({ error: 'login' }, 500), () => new Response('', { status: 429 }), () => { throw new TypeError('Failed to fetch'); }];
  for (const answer of answers) {
    const { api: a } = api(answer);
    for (const call of [() => a.me(), () => a.open(ID), () => a.picture(H), () => a.readKept('settings.json'), () => a.sendPicture(H, bytes('x'))]) expect(await trouble(call())).toEqual(['offline', {}]);
  }
});

it('gives up when nothing comes for too long, and not while something does', async () => {
  const stuck = (init: RequestInit) => new Promise<Response>((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)));
  const wait = async (call: (a: AccountApi) => Promise<unknown>, ms: number) => {
    let over = false;
    const got = trouble(call(new AccountApi('acc', ((_: string, init: RequestInit) => stuck(init)) as typeof fetch))).then((r) => ((over = true), r));
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await got).toEqual(['offline', {}]);
  };
  await wait((a) => a.projects(), 30_000);
  await wait((a) => a.sendPicture(H, bytes('x')), 120_000);
  await wait((a) => a.sendPicture(H, new Uint8Array(15_000_000)), 300_000);
  // Five pieces, 25 seconds apart.
  let n = 0;
  const slow = () => new Response(new ReadableStream({ async pull(c) { await new Promise((r) => setTimeout(r, 25_000)); if (++n > 5) c.close(); else c.enqueue(bytes(String(n))); } }), { headers: { 'X-Revision': 'r1', 'Content-Type': 'application/octet-stream' } });
  const got = api(slow).api.readKept('settings.json');
  await vi.advanceTimersByTimeAsync(200_000);
  expect(new TextDecoder().decode(await got)).toBe('12345');
});

it('frames a save as the server reads it, and says whose it is', async () => {
  const { api: a, calls } = api(() => json({ revision: 'r2', edited: 7, lacking: [H] }));
  const label = { from: ['r1'], revision: 'r2', name: 'Höhle\nx', maps: 2, uses: [H] };
  expect(await a.save(ID, label, bytes('PK\n\x01'))).toEqual({ revision: 'r2', edited: 7, lacking: [H] });
  const [{ path, init }] = calls, body = init.body as Uint8Array, end = body.indexOf(10);
  expect([path, init.method, new Headers(init.headers).get('X-Account')]).toEqual([`/api/my/projects/${ID}`, 'PUT', 'acc']);
  expect([JSON.parse(new TextDecoder().decode(body.subarray(0, end))), body.slice(end + 1)]).toEqual([label, bytes('PK\n\x01')]);
});

it('reads a name in any script', async () => {
  const { api: a } = api(() => new Response(bytes('PK') as BodyInit, { headers: { 'X-Revision': 'r1', 'X-Name': encodeURIComponent('Höhle 洞窟 100%') } }));
  expect(await a.open(ID)).toEqual({ file: bytes('PK'), revision: 'r1', name: 'Höhle 洞窟 100%' });
});

it('calls each thing by its address', async () => {
  const { api: a, calls } = api((p) => json(p.endsWith('/kept') ? { items: [] } : p.endsWith('/projects') ? { now: 1, projects: [] } : { revision: 'r' }));
  await a.me(), await a.projects(), await a.rename(ID, 'x'), await a.bringBack(ID), await a.remove(ID), await a.remove(ID, true);
  await a.sendPicture(H, bytes('x')), await a.kept(), await a.writeKept('settings.json', bytes('{}')), await a.deleteKept('settings.json'), await a.logout();
  expect(calls.map(({ path, init }) => `${init.method ?? 'GET'} ${path.slice('/api/my/'.length)}${typeof init.body === 'string' ? ` ${init.body}` : ''}`)).toEqual([
    'GET account', 'GET projects', `PATCH projects/${ID} {"name":"x"}`, `PATCH projects/${ID} {"deleted":false}`, `DELETE projects/${ID}`, `DELETE projects/${ID}?forever`,
    `PUT pictures/${H}`, 'GET kept', 'PUT kept/settings.json', 'DELETE kept/settings.json', 'POST logout {}',
  ]);
});

it('hears of a new version once, also from a refusal', async () => {
  let names = 'aaaaaaaaaa';
  const { api: a } = api(() => json({ error: 'login' }, 401, { 'X-Editor': names }), 'acc', 'aaaaaaaaaa'), heard: string[] = [];
  a.onNewVersion((v) => heard.push(v));
  for (names of ['aaaaaaaaaa', 'bbbbbbbbbb', 'bbbbbbbbbb']) await trouble(a.me());
  expect(heard).toEqual(['bbbbbbbbbb']);
});

it('changes the name, logs out and deletes', async () => {
  const t = api(() => json({ name: 'Ash' }));
  expect(await t.api.changeName(' Ash ')).toBe('Ash');
  await t.api.logout();
  await t.api.logout(true);
  await t.api.deleteAccount('Ash');
  expect(t.calls.map(({ path, init }) => [init.method, path, init.body])).toEqual([
    ['PATCH', '/api/my/account', '{"name":" Ash "}'], ['POST', '/api/my/logout', '{}'], ['POST', '/api/my/logout', '{"everywhere":true}'], ['DELETE', '/api/my/account', '{"name":"Ash"}'],
  ]);
});
