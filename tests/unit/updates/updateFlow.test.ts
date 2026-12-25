import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { APP_VERSION, checkNow, createUpdater, type UpdateChoice, type UpdateDeps } from '../../../src/updates/updateFlow';
import { makeUpdateRunner, startUpdateCheck } from '../../../src/ui/updateNotice';
import type { AvailableUpdate } from '../../../src/platform/types';

/** An update whose download or first install fails with the given word; `during` runs in the middle of the download, `installing` in the middle of the install. */
function fakeUpdate(o: { download?: string; install?: string; during?: () => void; installing?: () => void } = {}, calls: string[] = []) {
  const failOnce = (k: 'download' | 'install') => {
    const why = o[k];
    delete o[k];
    if (why) throw new Error(why);
  };
  const u: AvailableUpdate = {
    version: '9.9.9',
    notes: '',
    download: vi.fn(async (progress: (f: number | null) => void) => {
      calls.push('download');
      progress(0.5);
      await Promise.resolve();
      const { during } = o;
      delete o.during;
      during?.();
      failOnce('download');
    }),
    install: vi.fn(async () => {
      calls.push('install');
      o.installing?.();
      failOnce('install');
    }),
  };
  return u;
}

/** A project that counts its changes, and the GM's answers in turn. */
function deps(o: { edits?: number; answers?: UpdateChoice[]; saves?: boolean; saveOver?: boolean } = {}, calls: string[] = []) {
  let revision = o.edits ?? 0, saved = 0;
  const answers = [...(o.answers ?? [])];
  const d: UpdateDeps = {
    unsaved: () => (revision > saved ? revision : null),
    save: vi.fn(async () => {
      calls.push('save');
      if (o.saves === false) return false;
      saved = revision;
      return true;
    }),
    saveOver: vi.fn(async () => o.saveOver ?? true),
    askUnsaved: vi.fn(async () => {
      calls.push('ask');
      return answers.shift() ?? 'cancel';
    }),
    progress: vi.fn(),
    installing: vi.fn(),
    relaunch: vi.fn(async () => void calls.push('relaunch')),
  };
  return { d, edit: () => void revision++ };
}

describe('createUpdater', () => {
  /** Runs the update once and tells what came of it and what was done, in order. */
  const run = async (o: Parameters<typeof deps>[0], update: Parameters<typeof fakeUpdate>[0] & { edit?: boolean; editLate?: boolean } = {}) => {
    const calls: string[] = [], { d, edit } = deps(o, calls), up = createUpdater(d);
    const u = fakeUpdate({ ...update, ...(update.edit && { during: edit }), ...(update.editLate && { installing: edit }) }, calls);
    return { result: await up.run(u), calls, d, up, u };
  };

  it('clean project: downloads, installs, relaunches, and asks nothing', async () => {
    expect(await run({})).toMatchObject({ result: 'restarting', calls: ['download', 'install', 'relaunch'] });
  });

  it('unsaved, Save and update: saves first', async () => {
    expect(await run({ edits: 1, answers: ['save'] })).toMatchObject({ result: 'restarting', calls: ['ask', 'save', 'download', 'install', 'relaunch'] });
  });

  it('unsaved, Save cancelled or Cancel: no download', async () => {
    expect(await run({ edits: 1, answers: ['save'], saves: false })).toMatchObject({ result: 'cancelled', calls: ['ask', 'save'] });
    expect(await run({ edits: 1, answers: ['cancel'] })).toMatchObject({ result: 'cancelled', calls: ['ask'] });
  });

  it('Update without saving is asked once when nothing changes during the download', async () => {
    expect(await run({ edits: 1, answers: ['discard'] })).toMatchObject({ result: 'restarting', calls: ['ask', 'download', 'install', 'relaunch'] });
  });

  it('a change during the download is asked about before the install; Save writes it', async () => {
    expect(await run({ answers: ['save'] }, { edit: true })).toMatchObject({ result: 'restarting', calls: ['download', 'ask', 'save', 'install', 'relaunch'] });
    // Also after Update without saving: this work is new.
    expect(await run({ edits: 1, answers: ['discard', 'discard'] }, { edit: true })).toMatchObject({ result: 'restarting', calls: ['ask', 'download', 'ask', 'install', 'relaunch'] });
  });

  it('Cancel after the download installs nothing; the next try does not download again', async () => {
    const r = await run({ answers: ['cancel', 'save'] }, { edit: true });
    expect(r).toMatchObject({ result: 'cancelled', calls: ['download', 'ask'] });
    expect(await r.up.run(r.u)).toBe('restarting');
    expect(r.calls).toEqual(['download', 'ask', 'ask', 'save', 'install', 'relaunch']);
  });

  it('a save that is still running and is not over stops it before the install', async () => {
    expect(await run({ saveOver: false })).toMatchObject({ result: 'cancelled' });
    expect((await run({ saveOver: false })).calls).not.toContain('install');
  });

  it('a change during the install is asked about before the restart, as one of an installed update', async () => {
    const saved = await run({ answers: ['save'] }, { editLate: true });
    expect(saved).toMatchObject({ result: 'restarting', calls: ['download', 'install', 'ask', 'save', 'relaunch'] });
    expect(vi.mocked(saved.d.askUnsaved).mock.calls).toEqual([[true]]);
    expect(await run({ edits: 1, answers: ['discard', 'discard'] }, { editLate: true })).toMatchObject({ result: 'restarting', calls: ['ask', 'download', 'install', 'ask', 'relaunch'] });
    // Given up once is enough.
    expect(await run({ edits: 1, answers: ['discard'] })).toMatchObject({ result: 'restarting', calls: ['ask', 'download', 'install', 'relaunch'] });
  });

  it('Cancel, or a failed save, after the install: installed, but no restart', async () => {
    expect(await run({ answers: ['cancel'] }, { editLate: true })).toMatchObject({ result: 'installed', calls: ['download', 'install', 'ask'] });
    expect(await run({ answers: ['save'], saves: false }, { editLate: true })).toMatchObject({ result: 'installed', calls: ['download', 'install', 'ask', 'save'] });
  });

  it('a restart that fails leaves it installed', async () => {
    const { d } = deps();
    vi.mocked(d.relaunch).mockRejectedValueOnce(new Error('no'));
    expect(await createUpdater(d).run(fakeUpdate())).toBe('installed');
  });

  it('says when it installs', async () => {
    const { d } = deps(), u = fakeUpdate({ installing: () => expect(d.installing).toHaveBeenCalledTimes(1) });
    expect(await createUpdater(d).run(u)).toBe('restarting');
    expect(u.install).toHaveBeenCalledTimes(1);
  });

  it('a failed download says why and asks nothing more, whatever changed; a later run downloads again', async () => {
    const r = await run({ answers: ['save'] }, { edit: true, download: 'net' });
    expect(r).toMatchObject({ result: { failed: 'net' }, calls: ['download'] });
    expect(await r.up.run(r.u)).toBe('restarting');
    expect(r.calls).toEqual(['download', 'ask', 'save', 'download', 'install', 'relaunch']);
  });

  it('a failed install reports and does not relaunch; a later run starts afresh', async () => {
    const r = await run({}, { install: 'locked' });
    expect(r).toMatchObject({ result: { failed: 'locked' }, calls: ['download', 'install'] });
    expect(await r.up.run(r.u)).toBe('restarting');
    expect(r.calls).toEqual(['download', 'install', 'download', 'install', 'relaunch']);
  });

  it('two quick runs download once', async () => {
    const u = fakeUpdate(), up = createUpdater(deps().d);
    const [a, b] = await Promise.all([up.run(u), up.run(u)]);
    expect(u.download).toHaveBeenCalledTimes(1);
    expect(u.install).toHaveBeenCalledTimes(1);
    expect(a).toBe('restarting');
    expect(b).toBe(a);
  });

  it('progress is passed through', async () => {
    expect((await run({})).d.progress).toHaveBeenCalledWith(0.5);
  });
});

describe('checkNow', () => {
  it('says latest, update or failed', async () => {
    const u = fakeUpdate();
    expect(await checkNow(async () => null)).toEqual({ kind: 'latest' });
    expect(await checkNow(async () => u)).toEqual({ kind: 'update', update: u });
    expect(await checkNow(async () => { throw new Error('offline'); })).toEqual({ kind: 'failed' });
  });
});

it('APP_VERSION matches package.json', () => {
  expect(APP_VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
});

describe('the check at start', () => {
  it('asks once when it is on, and never when it is off', async () => {
    const checkForUpdate = vi.fn(async () => null);
    const run = vi.fn();
    await startUpdateCheck({ checkForUpdate }, run, false);
    expect(checkForUpdate).not.toHaveBeenCalled();
    await startUpdateCheck({ checkForUpdate }, run, true);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });
});

it('a Save that is refused because one runs is waited for, second save and all', async () => {
  // The project as projectActions shows it: Save is refused, and `saveOver` ends after the save that follows the running one.
  const session = { dirty: true, revision: 1 };
  const actions = {
    session, unsaved: () => session.dirty, save: vi.fn(async () => {}),
    saveOver: vi.fn(async () => {
      if (actions.save.mock.calls.length) session.dirty = false;
      return 'over' as const;
    }),
  };
  const relaunch = vi.fn(async () => {}), ask = vi.fn(async () => 'save' as const);
  const run = makeUpdateRunner({ relaunch }, actions as unknown as Parameters<typeof makeUpdateRunner>[1], ask);
  expect(await run(fakeUpdate())).toBe('restarting');
  expect(ask).toHaveBeenCalledTimes(1);
  expect(relaunch).toHaveBeenCalledTimes(1);
});
