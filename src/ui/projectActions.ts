import { unzipSync } from 'fflate';
import type { App } from '../app';
import { createMap } from '../model/mapDoc';
import { Autosaver } from '../project/autosave';
import { OPEN_FILTER, PROJECT_FILTER, archiveFromBattlemap, loadProjectArchive, saveProjectArchive, type LoadedArchive } from '../project/projectArchive';
import { ProjectFormatError } from '../project/projectFile';
import { rememberRecent } from '../project/recent';
import { ProjectSession } from '../project/session';
import { actionGuard, confirmDialog, messageDialog, showNewMapDialog, showNewProjectDialog, type ActionGuard } from './dialogs';

/** An autosave found at startup, as `Autosaver.restore` returns it. */
export type Restorable = { data: Uint8Array; path: string | null; legacy: boolean };

export interface ProjectActions {
  /** The open project, or null while the start screen shows. */
  readonly session: ProjectSession | null;
  readonly autosaver: Autosaver;
  /** Runs other user actions (export, import…) one at a time with these. */
  readonly guard: ActionGuard;
  newProject(): Promise<void>;
  newMap(): Promise<void>;
  open(): Promise<void>;
  openRecent(path: string): Promise<void>;
  save(): Promise<void>;
  saveAs(): Promise<void>;
  closeProject(): Promise<void>;
  restore(r: Restorable): Promise<void>;
  discardRestore(): Promise<void>;
  /** Test hook: a blank, unchanged project "Untitled project" with one map, no dialogs. */
  startBlank(): void;
  /** Resolves once no action is running. */
  idle(): Promise<void>;
  /** Fires when the project is replaced or closed, and on every change to it. */
  onSessionChange(cb: () => void): () => void;
}

export const UNSAVED_MESSAGE = 'This project has changes that are not saved. Continue and lose them?';

/** Parses a `.mapproject`, or a `.battlemap` as a one-map project. Which it is comes from the content. */
function readArchive(data: Uint8Array): { loaded: LoadedArchive; project: boolean } {
  let names: string[];
  try {
    names = Object.keys(unzipSync(data, { filter: (f) => f.name === 'project.json' || f.name === 'map.json' }));
  } catch {
    names = [];
  }
  // Neither a project nor a map: say so plainly, without the .battlemap reader's detail.
  if (!names.length) throw new ProjectFormatError('This file is not a map project.');
  const project = names.includes('project.json');
  return { loaded: project ? loadProjectArchive(data) : archiveFromBattlemap(data), project };
}

/** The project name inside an autosave, for the start screen's restore offer. */
export function restorableName(r: Restorable): string {
  try {
    return readArchive(r.data).loaded.name;
  } catch {
    return 'Untitled project';
  }
}

const best = async (work: () => Promise<void>) => {
  try {
    await work();
  } catch {
    // Recent-list and autosave bookkeeping never fails a save or an open.
  }
};

function missingMessage(n: number, names: string[]): string {
  const one = n === 1;
  return `This project uses ${one ? 'an image' : `${n} images`} that ${one ? 'is' : 'are'} missing from the file or can't be read: ${names.join(', ')}. Objects using ${one ? 'it' : 'them'} show as magenta squares, scatter areas leave ${one ? 'it' : 'them'} out and paths draw grey; replace or delete ${one ? 'it' : 'them'}.`;
}

/** New, open, save and close for projects. Every action runs through one `actionGuard`. */
export function createProjectActions(app: App, ui: { showStart(): void; hideStart(): void }): ProjectActions {
  const platform = app.platform;
  let session: ProjectSession | null = null;
  let unhook: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((cb) => cb());

  const setSession = (s: ProjectSession | null) => {
    unhook?.();
    unhook = s ? s.onChange(emit) : null;
    session = s;
    emit();
  };

  const snapshot = (s: ProjectSession) => saveProjectArchive(s.toArchive(), app.library.userAssets(), s.keepAssets);
  const autosaver = new Autosaver(platform, () => snapshot(session!), () => session?.dirty ?? false, () => session?.path ?? null);
  const discardOk = async () => !session?.dirty || confirmDialog('Unsaved changes', UNSAVED_MESSAGE, 'Continue');
  const remember = (s: ProjectSession) => best(() => (s.path ? rememberRecent(platform, { path: s.path, name: s.name, maps: s.maps.length, editedAt: new Date().toISOString() }) : Promise.resolve()));

  /** Opens a file's bytes as the project. On any error tells why and leaves the open project as it was. */
  const openBytes = async (data: Uint8Array, label: string, path: string | null): Promise<ProjectSession | null> => {
    let loaded: LoadedArchive, project: boolean, s: ProjectSession;
    const missing: string[] = [];
    try {
      ({ loaded, project } = readArchive(data));
      missing.push(...loaded.missing);
      for (const [id, a] of loaded.userAssets) if (!(await app.library.addEmbeddedIfReadable(id, a.meta, a.bytes))) missing.push(id);
      s = ProjectSession.fromArchive(app, loaded, project ? path : null);
    } catch (e) {
      await messageDialog('Could not open project', e instanceof ProjectFormatError ? e.message : `${label} could not be read.`);
      return null;
    }
    // A map brought in from a .battlemap is a project that isn't on disk yet.
    if (!project) s.markUnsaved();
    setSession(s);
    ui.hideStart();
    const unreadable = loaded.maps.filter((m) => !m.doc).map((m) => m.name);
    if (unreadable.length) await messageDialog('Some maps could not be read', `These maps could not be read and are kept unchanged: ${unreadable.join(', ')}.`);
    if (missing.length) await messageDialog('Some images are missing', missingMessage(missing.length, missing.map((id) => loaded.names.get(id) ?? 'an unnamed image')));
    return s;
  };

  const opened = async (s: ProjectSession | null) => {
    if (!s) return;
    await remember(s);
    await best(() => autosaver.clear());
  };

  const write = async (ask: boolean) => {
    const s = session;
    if (!s) return;
    app.commitPending();
    const bytes = snapshot(s);
    let where: string | null;
    if (!ask && s.path && platform.remembersPaths) {
      await platform.writeFile(s.path, bytes);
      where = s.path;
    } else {
      where = await platform.saveFile(`${s.name}.mapproject`, bytes, PROJECT_FILTER);
    }
    if (!where) return;
    s.markSaved(platform.remembersPaths ? where : null);
    await remember(s);
    await best(() => autosaver.clear());
  };

  const guard = actionGuard();
  const actions: ProjectActions = {
    get session() {
      return session;
    },
    autosaver,
    guard,
    newProject: guard('Could not start a new project', async () => {
      if (!(await discardOk())) return;
      const name = await showNewProjectDialog();
      if (name === null) return;
      const r = await showNewMapDialog();
      if (!r) return;
      setSession(ProjectSession.blank(app, name, createMap(r)));
      ui.hideStart();
      await best(() => autosaver.clear());
    }),
    newMap: guard('Could not add a map', async () => {
      if (!session) return;
      const r = await showNewMapDialog();
      if (r) session.addMap(createMap(r));
    }),
    open: guard('Could not open the project', async () => {
      if (!(await discardOk())) return;
      const f = await platform.openFile(OPEN_FILTER);
      if (f) await opened(await openBytes(f.data, f.name, f.path));
    }),
    openRecent: (path: string) => guard('Could not open the project', async () => {
      if (!(await discardOk())) return;
      // A file that is gone shows as "(not found)" on the start screen.
      if (!(await platform.fileExists(path))) return;
      const f = await platform.openPath(path);
      await opened(await openBytes(f.data, f.name, f.path));
    })(),
    save: guard('Could not save the project', () => write(false)),
    saveAs: guard('Could not save the project', () => write(true)),
    closeProject: guard('Could not close the project', async () => {
      if (!(await discardOk())) return;
      // No session first, so no autosave tick writes again; then clear, so the start screen
      // never offers to restore the changes just thrown away.
      setSession(null);
      await best(() => autosaver.clear());
      ui.showStart();
    }),
    restore: (r: Restorable) => guard('Could not restore the project', async () => {
      const s = await openBytes(r.data, 'The autosave', r.path);
      s?.markUnsaved();
    })(),
    discardRestore: guard('Could not discard the autosave', () => autosaver.clear()),
    startBlank() {
      const s = ProjectSession.blank(app, 'Untitled project', createMap({}));
      s.markSaved(null);
      setSession(s);
      ui.hideStart();
    },
    idle: () => guard.idle(),
    onSessionChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return actions;
}
