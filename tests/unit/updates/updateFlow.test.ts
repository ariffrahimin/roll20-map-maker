import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { APP_VERSION, checkNow, createUpdater, type UpdateChoice, type UpdateDeps } from '../../../src/updates/updateFlow';
import { startUpdateCheck } from '../../../src/ui/updateNotice';
import type { AvailableUpdate } from '../../../src/platform/types';

function fakeUpdate(fail?: string) {
  const calls: string[] = [];
  let failNext = fail;
  const u: AvailableUpdate = {
    version: '9.9.9',
    notes: '',
    install: vi.fn(async (progress: (f: number | null) => void) => {
      calls.push('install');
      progress(0.5);
      await Promise.resolve();
      if (failNext) {
        const msg = failNext;
        failNext = undefined;
        throw new Error(msg);
      }
    }),
  };
  return { u, calls };
}

function deps(opts: { dirty?: boolean; choice?: UpdateChoice; saves?: boolean } = {}, calls: string[] = []) {
  const d: UpdateDeps = {
    isDirty: () => opts.dirty ?? false,
    save: vi.fn(async () => {
      calls.push('save');
      return opts.saves ?? true;
    }),
    askUnsaved: vi.fn(async () => opts.choice ?? 'cancel'),
    progress: vi.fn(),
    relaunch: vi.fn(async () => void calls.push('relaunch')),
  };
  return d;
}

describe('createUpdater', () => {
  it('clean project: installs, then relaunches', async () => {
    const { u, calls } = fakeUpdate();
    const d = deps({}, calls);
    expect(await createUpdater(d).run(u)).toBe('restarting');
    expect(d.askUnsaved).not.toHaveBeenCalled();
    expect(calls).toEqual(['install', 'relaunch']);
  });

  it('unsaved, Save and update: saves first', async () => {
    const { u, calls } = fakeUpdate();
    const d = deps({ dirty: true, choice: 'save' }, calls);
    expect(await createUpdater(d).run(u)).toBe('restarting');
    expect(calls).toEqual(['save', 'install', 'relaunch']);
  });

  it('unsaved, Save cancelled: no update', async () => {
    const { u, calls } = fakeUpdate();
    const d = deps({ dirty: true, choice: 'save', saves: false }, calls);
    expect(await createUpdater(d).run(u)).toBe('cancelled');
    expect(u.install).not.toHaveBeenCalled();
  });

  it('unsaved, Update without saving', async () => {
    const { u, calls } = fakeUpdate();
    const d = deps({ dirty: true, choice: 'discard' }, calls);
    expect(await createUpdater(d).run(u)).toBe('restarting');
    expect(d.save).not.toHaveBeenCalled();
    expect(u.install).toHaveBeenCalledTimes(1);
  });

  it('unsaved, Cancel', async () => {
    const { u } = fakeUpdate();
    const d = deps({ dirty: true, choice: 'cancel' });
    expect(await createUpdater(d).run(u)).toBe('cancelled');
    expect(u.install).not.toHaveBeenCalled();
  });

  it('install fails: reports and does not relaunch; a later run installs again', async () => {
    const { u } = fakeUpdate('net');
    const d = deps();
    const up = createUpdater(d);
    expect(await up.run(u)).toEqual({ failed: 'net' });
    expect(d.relaunch).not.toHaveBeenCalled();
    expect(await up.run(u)).toBe('restarting');
    expect(u.install).toHaveBeenCalledTimes(2);
  });

  it('two quick runs download once', async () => {
    const { u } = fakeUpdate();
    const up = createUpdater(deps());
    const [a, b] = await Promise.all([up.run(u), up.run(u)]);
    expect(u.install).toHaveBeenCalledTimes(1);
    expect(a).toBe('restarting');
    expect(b).toBe(a);
  });

  it('progress is passed through', async () => {
    const { u } = fakeUpdate();
    const d = deps();
    await createUpdater(d).run(u);
    expect(d.progress).toHaveBeenCalledWith(0.5);
  });
});

describe('checkNow', () => {
  it('says latest, update or failed', async () => {
    const { u } = fakeUpdate();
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
