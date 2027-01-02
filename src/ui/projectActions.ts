import { unzipSync } from 'fflate';
import type { App, Building, StairsWays } from '../app';
import { createMap } from '../model/mapDoc';
import { isPackArt } from '../assets/artRules';
import type { MapDoc } from '../model/types';
import { floorsFromChoice, templateById } from '../templates/templates';
import { Autosaver } from '../project/autosave';
import { OPEN_FILTER, PROJECT_FILTER, archiveFromBattlemap, loadProjectArchive, saveProjectArchive, type LoadedArchive } from '../project/projectArchive';
import { ProjectFormatError, loadProject, saveProject } from '../project/projectFile';
import { AccountError, type AccountApi, type Me } from '../account/api';
import type { LeftCopy } from '../account/copies';
import type { AccountHome } from '../account/home';
import { bringPictures } from '../account/thin';
import { fullWords, tellTrouble } from './homeWindow';
import { rememberRecent } from '../project/recent';
import { ProjectSession, type ProjectSavePoint, type SessionMap } from '../project/session';
import { insertLevel, newFloorName, shortFloorName, type FloorWay } from '../model/floors';
import { floorAbove, floorBelow } from '../model/newFloor';
import { matching, putStairs } from '../model/stairs';
import { isRoomFile } from '../rooms/sentRoom';
import { newId } from '../editor/tools/tool';
import { actionGuard, askSave, askStillSaving, confirmDialog, dialogOpen, messageDialog, showNewMapDialog, showNewProjectDialog, showRenameDialog, type ActionGuard, type SaveAnswer } from './dialogs';

/** An autosave found at startup, as `Autosaver.restore` returns it. */
export type Restorable = { data: Uint8Array; path: string | null; legacy: boolean };

/** What a save writes, and the point it marks as saved. */
interface Taken { bytes: Uint8Array; at: ProjectSavePoint; revision: number }

/**
 * A save that is running. `begun`: writing has begun, after the file window if there is one. `done`: whether the file was
 * written. `told`: the GM read "Still saving…". `again`: the project as it was when Save was last pressed meanwhile.
 */
interface Saving { begun: Promise<void>; done: Promise<boolean>; told: boolean; again: Taken | null }

export interface ProjectActions {
  /** The open project, or null while the start screen shows. */
  readonly session: ProjectSession | null;
  readonly autosaver: Autosaver;
  /** Runs other user actions (export, import…) one at a time with these. */
  readonly guard: ActionGuard;
  newProject(): Promise<void>;
  /** Asks for a name and size, then adds the map at the end and opens it. */
  newMap(): Promise<void>;
  /** Picks a `.battlemap` and adds its map at the end, opened. On any error the project is unchanged. */
  importMap(): Promise<void>;
  /** Opens another map of the project. */
  switchMap(id: string): Promise<void>;
  /** Adds a floor directly above or below a map, the open one if none is given, and opens it. */
  addFloor(way: FloorWay, id?: string): Promise<void>;
  readonly stairs: StairsWays;
  /** The floors of the open map's building, and steps on them; null without a project. */
  readonly building: Building | null;
  /** Opens another floor of the open building at the place that is in view. */
  openFloor(id: string): Promise<void>;
  /** Goes up (1) or down (-1) to the next floor that can be read; does nothing past the last one. */
  stepFloor(delta: -1 | 1): void;
  renameMap(id: string): Promise<void>;
  duplicateMap(id: string): Promise<void>;
  /** Asks first. */
  deleteMap(id: string): Promise<void>;
  moveMap(id: string, delta: -1 | 1): Promise<void>;
  /** Writes one map as a `.battlemap` in the old single-map format. Not a save. */
  exportMap(id: string): Promise<void>;
  renameProject(): Promise<void>;
  /** A project of a finished map, named after it. Without an id the New map window asks which. */
  fromFinished(id?: string): Promise<void>;
  open(): Promise<void>;
  openRecent(path: string): Promise<void>;
  save(): Promise<void>;
  saveAs(): Promise<void>;
  closeProject(): Promise<void>;
  restore(r: Restorable): Promise<void>;
  discardRestore(): Promise<void>;
  /** Test hook: a blank, unchanged project "Untitled project" with one map, no dialogs. */
  startBlank(): void;
  /** Whether closing the project would lose work. What is half drawn or still being typed becomes part of it first, so it counts. */
  unsaved(): boolean;
  /** Whether a save is running, up to its last step. */
  saving(): boolean;
  /**
   * Waits for a running save, and asks when that takes long. 'over': none runs, or it is written. 'leave': the GM gives it
   * up. 'stay': the GM won't, it failed, or its file window was cancelled.
   */
  saveOver(): Promise<'over' | 'leave' | 'stay'>;
  /** Before the window closes: asks about unsaved work and saves it if wanted. True when the window may close. */
  readyToClose(): Promise<boolean>;
  /** Resolves once no action is running. */
  idle(): Promise<void>;
  /** Fires when the project is replaced or closed, and on every change to it. */
  onSessionChange(cb: () => void): () => void;
  /** With an account: opens one of its projects. `instead`: the open project's own newer one, in place of what is here. */
  openOnline(id: string, instead?: boolean): Promise<void>;
  /** With an account: goes on with work that a closed window left in this browser. */
  openCopy(copy: LeftCopy): Promise<void>;
  /** Writes the project with all its pictures as a file. Not a save. */
  downloadCopy(): Promise<void>;
}

/** What the actions need of the account when the projects live there. */
export interface ActionsHome {
  home: AccountHome;
  api: Pick<AccountApi, 'open' | 'picture' | 'me'>;
  me: Me;
}

/** With an account: how the open project ends and where the next one lives, when that isn't a new place. */
interface Into { leave?: () => Promise<boolean>; adopt?: (s: ProjectSession) => void }

/** How long, in ms, closing the window waits without a word for a save or another action to end. */
const CLOSE_WAIT = 2000;
/** Settles as `p` does, or with undefined when that takes longer than closing may wait. */
const soon = <T>(p: Promise<T>): Promise<T | undefined> => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), CLOSE_WAIT))]);

/** A single map file, as Import map… reads and Export as .battlemap… writes it. */
export const MAP_FILTER = { name: 'Map', extensions: ['battlemap'] };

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

const SAVED_ROOM = 'This is a saved room. Add it in the Library, under Saved.';

/** The project name inside an autosave, for the start screen's restore offer. */
export function restorableName(r: Restorable): string {
  try {
    return readArchive(r.data).loaded.name;
  } catch {
    return 'Untitled project';
  }
}

const best = async (work: () => Promise<unknown>) => {
  try {
    await work();
  } catch {
    // Recent-list and autosave bookkeeping never fails a save or an open.
  }
};

function missingMessage(n: number, names: string[], what: 'project' | 'map' = 'project'): string {
  const one = n === 1;
  return `This ${what} uses ${one ? 'an image' : `${n} images`} that ${one ? 'is' : 'are'} missing from the file or can't be read: ${names.join(', ')}. Objects using ${one ? 'it' : 'them'} show as magenta squares, scatter areas leave ${one ? 'it' : 'them'} out and paths draw grey; replace or delete ${one ? 'it' : 'them'}.`;
}

/** New, open, save and close for projects. Every action runs through one `actionGuard`. */
export function createProjectActions(app: App, ui: {
  showStart(): void;
  hideStart(): void;
  /** Takes what is still being typed in a field, as leaving the field would. */
  landTyping(): void;
}, online: ActionsHome | null = null): ProjectActions {
  const platform = app.platform;
  let session: ProjectSession | null = null;
  let unhook: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((cb) => cb());

  const setSession = (s: ProjectSession | null) => {
    unhook?.();
    unhook = s ? s.onChange(emit) : null;
    session = s;
    app.clearCopy();
    emit();
  };

  const snapshot = (s: ProjectSession) => saveProjectArchive(s.toArchive(), s.images(app.library.userAssets()), s.keepAssets);
  const autosaver = new Autosaver(platform, () => snapshot(session!), () => !!session && (session.dirty || app.writing.unsaved), () => session?.path ?? null, () => (session?.revision ?? 0) + app.writing.count);
  const unsaved = () => {
    // A slip in either must not keep the question away, or the window could never be closed.
    for (const finish of [() => ui.landTyping(), () => app.finishPending()]) {
      try {
        if (session) finish();
      } catch (e) {
        console.error(e);
      }
    }
    return session?.dirty ?? false;
  };
  /** The question about unsaved changes while it is open: closing the window then shares it, and both get the answer. */
  let question: Promise<SaveAnswer> | null = null;
  const ask = (busy = false) => (question ??= askSave(session!.name, busy).finally(() => (question = null)));
  /** Saves, also beside an action that is running. False when nothing was written: cancelled, or failed and said so. */
  const saveNow = async () => {
    let written = false;
    await guard.now('Could not save the project', async () => { written = await write(false); });
    return written;
  };
  /**
   * For one action: a question to put before the open project goes, and again right before it is replaced when something
   * slow lies between. It asks only about work the GM hasn't given up yet.
   */
  const leaving = () => {
    let givenUp: number | null = null;
    // With an account nothing is lost by leaving, and that comes right before the other project: see `replace`.
    if (online) return async () => true;
    return async () => {
      while (unsaved() && session!.revision !== givenUp) {
        const at = session!.revision, answer = await ask();
        if (answer === 'cancel' || (answer === 'save' && !(await saveNow()))) return false;
        if (answer === 'discard') givenUp = at;
      }
      return true;
    };
  };
  /** On the start screen, asks before New project or opening a project throws away the autosave it offers to restore. */
  const restoreOk = async () => {
    if (session || online) return true;
    const r = await Autosaver.restore(platform).catch(() => null);
    return !r || confirmDialog('Unsaved changes', `Discard the unsaved changes in “${restorableName(r)}” from last time?`, 'Discard');
  };
  /** Whether the account has room for one more project; says so when it hasn't. Unknown counts as yes: the work is kept here then. */
  const mayAdd = async () => {
    const me = await online?.api.me().catch(() => null);
    if (!me || me.used.projects < me.limits.projects) return true;
    await messageDialog('Your account is full', fullWords(me));
    return false;
  };
  const remember = (s: ProjectSession) => best(() => (s.path ? rememberRecent(platform, { path: s.path, name: s.name, maps: s.maps.length, editedAt: new Date().toISOString() }) : Promise.resolve()));

  /** Puts another project in place of the open one. Null when the GM stays with the open one after all. */
  const replace = async (make: () => ProjectSession, { leave = () => online!.home.leave(), adopt = (made) => online!.home.adopt(made) }: Into = {}): Promise<ProjectSession | null> => {
    if (online && !(await leave())) return null;
    let s: ProjectSession;
    try {
      s = make();
    } catch (e) {
      online?.home.stay();
      throw e;
    }
    setSession(s);
    if (online) adopt(s);
    return s;
  };

  /** Opens a file's bytes as the project, if `mayGo` says yes once they are read. On any error tells why and leaves the open project as it was. */
  const openBytes = async (data: Uint8Array, label: string, path: string | null, mayGo: () => Promise<boolean>): Promise<ProjectSession | null> => {
    let loaded: LoadedArchive, project: boolean;
    if (isRoomFile(label, data)) {
      await messageDialog('Could not open project', SAVED_ROOM);
      return null;
    }
    try {
      ({ loaded, project } = readArchive(data));
    } catch (e) {
      await messageDialog('Could not open project', e instanceof ProjectFormatError ? e.message : `${label} could not be read.`);
      return null;
    }
    // A map brought in from a .battlemap is a project that isn't on disk yet, and neither is a file in the account.
    return openLoaded(loaded, label, project ? path : null, mayGo, { unsaved: !project || !!online });
  };
  const openLoaded = async (loaded: LoadedArchive, label: string, path: string | null, mayGo: () => Promise<boolean>, { unsaved = false, ...into }: Into & { unsaved?: boolean } = {}): Promise<ProjectSession | null> => {
    let s: ProjectSession | null;
    const missing: string[] = [];
    try {
      // An installed pack may have what the file lacks.
      if (loaded.missing.some(isPackArt)) await app.packs.ready;
      missing.push(...loaded.missing.filter((id) => !app.library.get(id)));
      for (const [id, a] of loaded.userAssets) if (!(await app.library.addEmbeddedIfReadable(id, a.meta, a.bytes, a.more))) missing.push(id);
      if (!(await mayGo())) return null;
      s = await replace(() => {
        const made = ProjectSession.fromArchive(app, loaded, path);
        if (unsaved) made.markUnsaved();
        return made;
      }, into);
      if (!s) return null;
    } catch (e) {
      await messageDialog('Could not open project', e instanceof ProjectFormatError ? e.message : `${label} could not be read.`);
      return null;
    }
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

  /**
   * What a save writes, taken when Save is pressed: what is half done is finished then, and only then. A drag or a brush
   * stroke changes the map before it is done, so a file taken at any other moment could hold half of one.
   */
  const take = (s: ProjectSession): Taken => {
    app.finishPending();
    // Edits made while the file is written are not in it, so only this point is marked saved.
    return { bytes: snapshot(s), at: s.savePoint(), revision: s.revision };
  };
  let saving: Saving | null = null;
  /**
   * Saves the project. False when the file window was cancelled; throws when it fails. Save pressed meanwhile saves what
   * changed up to that press once more, as part of the same save, so whoever waits for this one waits for that too. That
   * second save starts by itself, so it leaves alone what the GM is doing by then.
   */
  const write = async (askWhere: boolean): Promise<boolean> => {
    let begin!: () => void, end!: (written: boolean) => void, written = false;
    const mine: Saving = saving = { begun: new Promise<void>((r) => (begin = r)), done: new Promise<boolean>((r) => (end = r)), told: false, again: null };
    const s = session;
    try {
      if (!s) return false;
      let taken = take(s);
      written = await writeFile(s, taken, askWhere, begin);
      while (written && mine.again && mine.again.revision !== taken.revision && session === s && s.dirty) {
        taken = mine.again;
        mine.again = null;
        written = false;
        written = await writeFile(s, taken, false, begin);
      }
      return written;
    } finally {
      saving = null;
      if (mine.told && written && session === s && !s?.dirty) app.notify('Saved');
      end(written);
    }
  };
  const writeFile = async (s: ProjectSession, { bytes, at }: Taken, askWhere: boolean, begin: () => void): Promise<boolean> => {
    let where: string | null;
    if (!askWhere && s.path && platform.remembersPaths) {
      begin();
      await platform.writeFile(s.path, bytes);
      where = s.path;
    } else {
      where = await platform.saveFile(`${s.name}.mapproject`, bytes, PROJECT_FILTER, begin);
    }
    if (!where) return false;
    s.markSaved(platform.remembersPaths ? where : null, at);
    await remember(s);
    // Work that isn't in the file stays in the recovery copy, made anew: one older than the file must not be offered.
    await best(() => (session?.dirty || app.writing.unsaved ? autosaver.tick() : autosaver.clear()));
    return true;
  };

  const saveOver = async (): Promise<'over' | 'leave' | 'stay'> => {
    if (!saving) return 'over';
    const { begun, done } = saving;
    // Its file window, in front of the app, is the question for now.
    await Promise.race([begun, done]);
    let written = await soon(done);
    if (written === undefined) {
      if ((await askStillSaving(session!.name, done)) === 'close') return 'leave';
      // Stay open; or the save has ended, and the question went away.
      written = await Promise.race([done, Promise.resolve(false)]);
    }
    return written ? 'over' : 'stay';
  };

  /**
   * Another action may be running when the window is asked to close, and may never end: a save to a drive that is gone, or
   * a window waiting for an answer. So this waits for it only a moment, and then asks beside it.
   */
  const readyToClose = async (): Promise<boolean> => {
    let waited = false;
    // A save counts also when nothing is unsaved: a copy under another name, or its last steps.
    while (unsaved() || saving) {
      if (saving) {
        const how = await saveOver();
        if (how !== 'over') return how === 'leave';
        continue;
      }
      const unseen = guard.busy() && !question && !dialogOpen();
      if (unseen && !waited) {
        waited = true;
        await soon(guard.idle());
        continue;
      }
      const shared = question !== null, about = session;
      let answer: SaveAnswer = 'cancel';
      if (shared) answer = await question!;
      else await guard.now('Could not save the project', async () => { answer = await ask(unseen); });
      if (answer !== 'save') return answer === 'discard';
      // The save goes on by itself and is waited for above. Whoever asked a shared question also saves.
      if (!shared && session === about) void saveNow();
    }
    return true;
  };

  const guard = actionGuard(messageDialog, () => {
    if (!saving) return;
    saving.told = true;
    app.notify('Still saving…');
  });
  /** A Save or Save as. Refused because of something else that runs, such as an export, it says that nothing was saved. */
  const saver = (askWhere: boolean) => {
    const run = guard('Could not save the project', async () => void (await write(askWhere)));
    return () => {
      if (session && !saving && guard.busy() && !dialogOpen()) app.notify('Not saved: Cartogrim is still busy. Try again in a moment.');
      return run();
    };
  };
  const save = saver(false), saveAs = saver(true);
  /** Asks for the new map, or the floors of a building: blank, a template or a pack's map; null when it was cancelled. */
  const askNewMap = async () => {
    await app.packs.ready;
    const packMaps = app.packs.maps(), choice = await showNewMapDialog(packMaps);
    return choice && { name: choice.name, ...floorsFromChoice(choice, packMaps) };
  };
  /** Puts a new project, as `ask` gives it, in place of the open one. */
  const startProject = async (ask: () => Promise<{ name: string; docs: MapDoc[]; ground: number } | null>) => {
    if (!(await leaving()()) || !(await restoreOk()) || !(await mayAdd())) return;
    const made = await ask();
    if (!made || !(await replace(() => ProjectSession.blank(app, made.name, made.docs, made.ground)))) return;
    ui.hideStart();
    await best(() => autosaver.clear());
  };
  /** Runs `fn` on the open project, one action at a time; does nothing on the start screen. */
  const withSession = (title: string, fn: (s: ProjectSession) => Promise<void> | void) => guard(title, async () => {
    if (session) await fn(session);
  });
  const downloadCopy = withSession('Could not write the file', async (s) => {
    app.finishPending();
    await platform.saveFile(`${s.name}.mapproject`, snapshot(s), PROJECT_FILTER);
  });
  const withAccount = (fn: (o: ActionsHome) => Promise<void>) => guard('Could not open the project', async () => {
    if (!online) return;
    try {
      await fn(online);
    } catch (e) {
      if (!(e instanceof AccountError)) throw e;
      await tellTrouble('Could not open the project', e, online.me);
    }
  });
  /** Brings the pictures that the project names; gives back which of them the account has. */
  const withPictures = async (loaded: LoadedArchive, { api }: ActionsHome): Promise<Set<string>> => {
    const has = new Set<string>(), wrong = await bringPictures(loaded, {
      packs: app.packs, library: app.library, say: (words) => app.notify(words),
      picture: async (hash) => {
        const bytes = await api.picture(hash);
        has.add(hash);
        return bytes;
      },
    });
    // One that is gone is told with the others that are missing. But without a connection they would all be.
    if (wrong && !(wrong instanceof AccountError && wrong.kind === 'not-found')) throw wrong;
    return has;
  };
  const openOnline = (id: string, instead: boolean) => withAccount(async (o) => {
    const { file, revision, name } = await o.api.open(id), loaded = loadProjectArchive(file);
    // It may have been renamed in the list.
    loaded.name = name || loaded.name;
    const has = await withPictures(loaded, o);
    await openLoaded(loaded, loaded.name, null, async () => true, {
      adopt: (s) => o.home.adopt(s, { id, revision, online: has }), ...(instead && { leave: async () => { await o.home.giveUp(); return true; } }),
    });
  })();
  const openCopy = (copy: LeftCopy) => withAccount(async (o) => {
    const loaded = loadProjectArchive(copy.file);
    await withPictures(loaded, o);
    await openLoaded(loaded, copy.name, null, async () => true, { unsaved: true, adopt: (s) => void o.home.goOn(s, copy) });
  })();
  function addFloorTo(s: ProjectSession, way: FloorWay, beside: string): void {
    // What is half drawn goes up with the house.
    app.finishPending();
    const building = s.building(beside), here = building.find((m) => m.id === beside)?.floor?.level ?? 0, { level } = insertLevel(here, way);
    // The house is that of the floor right beneath the new one, as far as that can be read; else of the one it is added to.
    const under = (building.length ? building : s.maps.filter((m) => m.id === beside)).find((m) => m.openable && (m.floor?.level ?? 0) < level)?.id ?? beside;
    const ground = building.find((m) => m.floor?.level === 0) ?? s.maps.find((m) => m.id === beside)!;
    const doc = level > 0 ? floorAbove(s.mapDoc(under)!, under === s.activeId ? app.selected() : [], newId) : floorBelow(s.mapDoc(beside)!);
    doc.name = newFloorName(ground.name, level, s.maps.map((m) => m.name));
    s.addFloor(beside, way, doc);
  }
  /** The floor right above or below the open one. */
  function nextFloor(way: FloorWay): SessionMap | null {
    const floors = session?.building() ?? [], at = floors.findIndex((m) => m.id === session!.activeId);
    return (at < 0 ? null : floors[at + (way === 'above' ? -1 : 1)]) ?? null;
  }
  const floorName = (m: SessionMap) => shortFloorName(m.name, m.floor!.level, session!.building(m.id).map((x) => x.name));

  const building: Building = {
    get openId() {
      return session!.activeId;
    },
    get revision() {
      return session!.revision;
    },
    floors: () => session!.building().map((m) => ({ id: m.id, level: m.floor!.level, name: floorName(m), doc: m.openable ? session!.mapDoc(m.id) : null })),
    apply(steps, added = []) {
      const s = session!, floors = s.building(), levels = floors.length ? floors.map((m) => m.floor!.level) : [0], taken = s.maps.map((m) => m.name);
      const { name } = floors.find((m) => m.floor!.level === 0) ?? s.maps.find((m) => m.id === s.activeId)!;
      let top = Math.max(...levels), bottom = Math.min(...levels);
      for (const { doc, way } of added) {
        doc.name = newFloorName(name, way === 'above' ? ++top : --bottom, taken);
        taken.push(doc.name);
      }
      s.applyShared(steps, added);
      return s.building().filter((m) => added.some(({ doc }) => doc === s.mapDoc(m.id))).map(floorName);
    },
    step(way) {
      const done = session!.step(way), other = done && 'first' in done && session!.maps.find((m) => m.id === done.first.id);
      return other && other.floor ? { first: { id: other.id, name: floorName(other) } } : done;
    },
    has: (id) => !!session?.maps.some((m) => m.id === id && m.openable),
    goTo: (id) => void actions.openFloor(id),
  };

  const actions: ProjectActions = {
    get session() {
      return session;
    },
    get building() {
      return session && building;
    },
    autosaver,
    guard,
    newProject: guard('Could not start a new project', () => startProject(async () => {
      const name = await showNewProjectDialog(), made = name === null ? null : await askNewMap();
      return made && { ...made, name: name! };
    })),
    fromFinished: (id) => guard('Could not start a new project', () => startProject(async () => {
      const t = id === undefined ? undefined : templateById(id);
      return t ? { name: t.name, ...floorsFromChoice({ name: t.name, width: t.width, height: t.height, template: t.id }) } : askNewMap();
    }))(),
    newMap: withSession('Could not add a map', async (s) => {
      const made = await askNewMap();
      if (!made) return;
      if (made.docs.length > 1) s.addBuilding(made.docs, made.ground);
      else s.addMap(made.docs[0]);
    }),
    importMap: withSession('Could not import the map', async (s) => {
      const f = await platform.openFile(MAP_FILTER);
      if (!f) return;
      if (isRoomFile(f.name, f.data)) return messageDialog('Could not import map', SAVED_ROOM);
      let loaded;
      try {
        loaded = loadProject(f.data);
      } catch (e) {
        await messageDialog('Could not import map', e instanceof ProjectFormatError ? e.message : `${f.name} could not be read.`);
        return;
      }
      if (loaded.missing.some(isPackArt)) await app.packs.ready;
      const missing = loaded.missing.filter((id) => !app.library.get(id));
      for (const [id, a] of loaded.userAssets) if (!(await app.library.addEmbeddedIfReadable(id, a.meta, a.bytes, a.more))) missing.push(id);
      s.addMap(loaded.doc);
      const names = loaded.names;
      if (missing.length) await messageDialog('Some images are missing', missingMessage(missing.length, missing.map((id) => names.get(id) ?? 'an unnamed image'), 'map'));
    }),
    switchMap: (id: string) => withSession('Could not open the map', (s) => s.switchTo(id))(),
    addFloor: (way: FloorWay, id?: string) => withSession('Could not add a floor', (s) => addFloorTo(s, way, id ?? s.activeId))(),
    stairs: {
      floor(way: FloorWay) {
        const next = nextFloor(way);
        return next && { name: floorName(next), doc: next.openable ? session!.mapDoc(next.id) : null };
      },
      go: (id: string, way: FloorWay) => void withSession('Could not open the floor', (s) => {
        const o = app.doc.objects.find((x) => x.id === id), next = nextFloor(way), there = next?.openable ? s.mapDoc(next.id) : null, to = o && there && matching(app.doc, o, there, way);
        if (!to) return;
        s.switchTo(next!.id, 'same place');
        app.select([to.id]);
      })(),
      put(id: string, way: FloorWay) {
        const o = app.doc.objects.find((x) => x.id === id), next = nextFloor(way), there = next?.openable ? session!.mapDoc(next.id) : null;
        if (!o || !there) return;
        const c = putStairs(app.doc, o, there, way, newId, floorName(next!));
        if ('notice' in c) return app.notify(c.notice);
        session!.applyTo(next!.id, c);
        // What lies around the open floor, and the guide, may show them.
        app.followFloors(true);
      },
      add: (id: string, way: FloorWay) => void withSession('Could not add a floor', (s) => {
        const from = app.doc;
        addFloorTo(s, way, s.activeId);
        const o = from.objects.find((x) => x.id === id), c = o && putStairs(from, o, app.doc, way, newId);
        if (!c || 'notice' in c) return;
        app.history.apply(c);
        app.refresh();
        app.select([matching(from, o, app.doc, way)!.id]);
      })(),
    },
    openFloor: (id: string) => withSession('Could not open the floor', (s) => s.switchTo(id, 'same place'))(),
    stepFloor(delta: -1 | 1) {
      const floors = session?.building() ?? [], at = floors.findIndex((m) => m.id === session!.activeId);
      const to = (delta > 0 ? floors.slice(0, Math.max(at, 0)).reverse() : floors.slice(at + 1)).find((m) => m.openable);
      if (to) void actions.openFloor(to.id);
    },
    renameMap: (id: string) => withSession('Could not rename the map', async (s) => {
      const m = s.maps.find((x) => x.id === id);
      if (!m) return;
      const name = await showRenameDialog('Rename map', 'Name', m.name);
      if (name !== null && name !== m.name) s.renameMap(id, name);
    })(),
    duplicateMap: (id: string) => withSession('Could not duplicate the map', (s) => void s.duplicateMap(id))(),
    deleteMap: (id: string) => withSession('Could not delete the map', async (s) => {
      const m = s.maps.find((x) => x.id === id);
      if (m && (await confirmDialog('Delete map', `Delete map “${m.name}”? This can't be undone.`, 'Delete'))) s.deleteMap(id);
    })(),
    moveMap: (id: string, delta: -1 | 1) => withSession('Could not move the map', (s) => s.moveMap(id, delta))(),
    exportMap: (id: string) => withSession('Could not export the map', async (s) => {
      if (id === s.activeId) app.finishPending();
      const doc = s.toArchive().maps.find((m) => m.id === id)?.doc;
      if (!doc) return;
      await platform.saveFile(`${doc.name}.battlemap`, saveProject(doc, app.library.userAssets()), MAP_FILTER);
    })(),
    renameProject: withSession('Could not rename the project', async (s) => {
      const name = await showRenameDialog('Rename project', 'Project name', s.name);
      if (name !== null && name !== s.name) s.renameProject(name);
    }),
    open: guard('Could not open the project', async () => {
      const mayGo = leaving();
      if (!(await mayGo()) || !(await restoreOk()) || !(await mayAdd())) return;
      const f = await platform.openFile(OPEN_FILTER);
      if (f) await opened(await openBytes(f.data, f.name, f.path, mayGo));
    }),
    openRecent: (path: string) => guard('Could not open the project', async () => {
      const mayGo = leaving();
      if (!(await mayGo()) || !(await restoreOk())) return;
      // A file that is gone shows as "(not found)" on the start screen.
      if (!(await platform.fileExists(path))) return;
      const f = await platform.openPath(path);
      await opened(await openBytes(f.data, f.name, f.path, mayGo));
    })(),
    save: () => {
      if (online) return session ? online.home.save().then(() => {}) : Promise.resolve();
      // Refused while another save runs, which says so; that save then writes what is taken here.
      const running = saving, s = session, done = save();
      return running && s ? guard.now('Could not save the project', async () => void (running.again = take(s))) : done;
    },
    saveAs: () => (online ? downloadCopy() : saveAs()),
    downloadCopy: () => downloadCopy(),
    openOnline: (id: string, instead = false) => openOnline(id, instead),
    openCopy: (copy: LeftCopy) => openCopy(copy),
    closeProject: guard('Could not close the project', async () => {
      if (!(await leaving()())) return;
      // No session first, so no autosave tick writes again; then clear, so the start screen
      // never offers to restore the changes just thrown away.
      if (online && !(await online.home.leave())) return;
      setSession(null);
      online?.home.adopt(null);
      await best(() => autosaver.clear());
      ui.showStart();
    }),
    restore: (r: Restorable) => guard('Could not restore the project', async () => {
      const s = await openBytes(r.data, 'The autosave', r.path, leaving());
      s?.markUnsaved();
    })(),
    discardRestore: guard('Could not discard the autosave', () => autosaver.clear()),
    startBlank() {
      const s = ProjectSession.blank(app, 'Untitled project', createMap({}));
      s.markSaved(null);
      setSession(s);
      online?.home.adopt(s);
      ui.hideStart();
    },
    unsaved,
    saving: () => saving !== null,
    saveOver,
    readyToClose,
    idle: () => guard.idle(),
    onSessionChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return actions;
}
