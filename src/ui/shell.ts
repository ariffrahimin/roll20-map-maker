import { saveSelection } from './saveRoom';
import { App } from '../app';
import type { Platform } from '../platform/types';
import { saveProjectArchive } from '../project/projectArchive';
import { loadProject, saveProject } from '../project/projectFile';
import { prepareExport, prepareSecrets, runExport } from '../export/exportFlow';
import { noteBox } from '../model/texts';
import { nameBox } from '../render/letters';
import { fieldKind } from '../editor/clipboardInput';
import { isReload } from '../editor/keymap';
import { openSettings, type Settings } from '../settings/settings';
import { openSettingsWindow } from './settingsWindow';
import { exportWithDialog, forgetExportChoice } from './exportDialog';
import { confirmDialog, messageDialog, busy } from './dialogs';
import { newId } from '../editor/tools/tool';
import { resizeMap, sameChange } from '../model/mapSize';
import { buildMyMaps } from './myMaps';
import { buildNoticeBar } from './noticeBar';
import { toLogin } from '../site';
import { h } from './dom';
import { buildLayersPanel } from './layersPanel';
import { buildFloorsList } from './floorsList';
import { buildLibraryPanel } from './libraryPanel';
import { buildMapSwitcher } from './mapSwitcher';
import type { Account } from '../account/start';
import { AccountHome } from '../account/home';
import { projectSource } from '../account/source';
import { AccountError } from '../account/api';
import { createLeave } from '../account/leave';
import { askToStay, saveWords, tellTrouble, watchHome } from './homeWindow';
import { buildPersonButton, type PersonActions } from './person';
import { openProfileWindow } from './profileWindow';
import { openPage } from './webPages';
import { createProjectActions, type ProjectActions } from './projectActions';
import { buildPropertiesPanel } from './propertiesPanel';
import { buildStartScreen } from './startScreen';
import { buildStatusBar } from './statusBar';
import { buildToolRail } from './toolRail';
import { buildTopBar } from './topBar';
import { THEMES, createThemeController, cssVariables, type ThemeMode } from './theme';
import { checkForUpdatesNow, makeUpdateRunner, showReloadNotice, showUpdateNotice, startUpdateCheck } from './updateNotice';
import type { AvailableUpdate } from '../platform/types';

/** Builds the window layout around the canvas, the start screen over it, and wires file actions. */
export async function startShell(root: HTMLElement, platform: Platform, account: Account | null = null): Promise<App> {
  const settings = await openSettings(platform);
  const theme = createThemeController(settings, window.matchMedia('(prefers-color-scheme: dark)'), applyTheme);
  applyTextSize(settings.get().textSize);
  const stage = h('main.stage');
  root.append(stage);
  const app = await App.create(stage, platform, settings);
  app.theme = theme;
  const mapColours = () => {
    const t = THEMES[theme.mode()], number = (hex: string) => parseInt(hex.slice(1), 16);
    app.renderer.setThemeColors({ accent: number(t.accent), backdrop: number(t.backdrop), mark: number(t.mark), markEdge: number(t.markEdge) });
  };
  app.setGridVisible(settings.get().gridAtStart);
  mapColours();
  theme.onChange(mapColours);

  let start: ReturnType<typeof buildStartScreen> | null = null;
  const home = account && new AccountHome({
    source: (s) => projectSource(app, s),
    finish: (half) => { landTyping(); if (half) app.finishPending(); else app.writing.land(); },
    api: account.api, copies: account.copies, askToStay,
    clock: { now: () => Date.now(), after: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); } },
  });
  const actions = createProjectActions(app, { showStart: () => { app.endNotice(); start?.show(); }, hideStart: () => start?.hide(), landTyping }, account && { home: home!, api: account.api, me: account.me });
  const mine = account && personActions(app, home!, actions, account);
  start = mine ? buildMyMaps(app, actions, account, mine) : buildStartScreen(app, actions);
  let relaunches = 0;
  const runUpdate = makeUpdateRunner({ relaunch: () => { relaunches++; return platform.relaunch(); } }, actions);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    let installs = 0, downloads = 0, release = () => {};
    const offer = (o: { version: string; notes: string; fail?: string; hold?: boolean | 'install' }) => {
      const update: AvailableUpdate = {
        version: o.version,
        notes: o.notes,
        download: async (progress) => {
          downloads++;
          progress(0.5);
          if (o.hold === true) await new Promise<void>((r) => (release = r));
          if (o.fail) throw new Error(o.fail);
          progress(1);
        },
        install: async () => {
          installs++;
          if (o.hold === 'install') await new Promise<void>((r) => (release = r));
        },
      };
      showUpdateNotice(update, runUpdate);
    };
    Object.assign(window, {
      __letters: { nameBox, noteBox }, __export: { prepareExport, prepareSecrets, runExport }, __project: { saveProject, loadProject, saveProjectArchive }, __shell: { actions }, __theme: theme, __settings: settings,
      __updates: { offer, release: () => release(), downloads: () => downloads, installs: () => installs, relaunches: () => relaunches },
    });
  }

  app.usedArt = () => actions.session?.usedArt() ?? new Set();
  app.floors = () => actions.session?.floorDocs() ?? [];
  actions.onSessionChange(() => {
    app.building = actions.building;
    app.followFloors();
    app.checkOffer();
  });
  const exportMap = actions.guard('Export failed', async () => {
    if (!actions.session) return;
    app.finishPending();
    await exportWithDialog(app, actions.session.building().filter((m) => !m.openable).map((m) => m.name));
  });
  const saveToLibrary = actions.guard('Could not save the room', () => saveSelection(app), 'The room was not saved. Your map is as it was.');
  app.saveToLibrary = () => void saveToLibrary();
  app.addFloor = (way) => void actions.addFloor(way);
  app.stairs = actions.stairs;
  app.changeOtherFloors = (c) => {
    const { session } = actions;
    if (!session) return;
    const others = session.building().flatMap((m) => { const doc = m.id === session.activeId || !m.openable ? null : session.mapDoc(m.id); return doc ? [{ id: m.id, doc }] : []; });
    // All are worked out before any is changed.
    const steps = others.map(({ id, doc }) => ({ id, step: resizeMap(doc, sameChange(app.doc, c, doc), newId) }));
    for (const { id, step } of steps) if (step) session.applyTo(id, step);
  };
  const toolbarActions = {
    newProject: () => void actions.newProject(),
    projects: () => void actions.closeProject(),
    open: () => void actions.open(),
    save: () => void actions.save(),
    saveAs: () => void actions.saveAs(),
    exportMap: () => void exportMap(),
    checkUpdates: () => void checkForUpdatesNow(platform, runUpdate),
    settings: () => openSettingsWindow(app),
    shortcuts: () => openSettingsWindow(app, 'shortcuts'),
  };
  app.actions = {
    new: () => void actions.newMap(),
    'new-project': () => void actions.newProject(),
    open: toolbarActions.open,
    save: toolbarActions.save,
    'save-as': toolbarActions.saveAs,
    export: toolbarActions.exportMap,
    settings: toolbarActions.settings,
    shortcuts: toolbarActions.shortcuts,
    'floor-up': () => actions.stepFloor(1),
    'floor-down': () => actions.stepFloor(-1),
  };

  root.prepend(buildTopBar(app, { ...toolbarActions, dirty: () => !!actions.session && (actions.session.dirty || app.writing.unsaved),
    ...(home && { online: { status: () => ({ text: saveWords(home), wrong: home.state.is !== 'saved' && home.state.is !== 'saving' }) } }),
    onSessionChange: (cb) => { home?.onState(cb); return actions.onSessionChange(cb); } }, buildMapSwitcher(app, actions)));
  root.insertBefore(buildToolRail(app, mine ? buildPersonButton(account.person, { ...mine, myMaps: toolbarActions.projects }) : undefined), stage);
  root.insertBefore(buildLibraryPanel(app), stage);
  // Renaming the open map from the Maps list is not an undo step, so the properties panel hears of it here. It also says which floors stairs lead to.
  let shownFor = '';
  root.append(buildPropertiesPanel(app, (redraw) => actions.onSessionChange(() => {
    const now = JSON.stringify([app.doc.name, actions.session?.building()]);
    if (now === shownFor) return;
    shownFor = now;
    redraw();
  }), buildLayersPanel(app)));
  stage.append(buildFloorsList(app, actions), buildNoticeBar(app));
  root.append(buildStatusBar(app));
  root.append(start.el);
  start.show();

  const syncTitle = () => {
    const s = actions.session;
    document.title = s ? `Cartogrim — ${s.name} — ${app.doc.name}${!home && (s.dirty || app.writing.unsaved) ? ' •' : ''}` : 'Cartogrim';
  };
  actions.onSessionChange(syncTitle);
  syncTitle();
  app.on('history', () => actions.session?.enforceUndoBudget());
  // On the desktop a reload would close the open project without asking.
  if (platform.remembersPaths) window.addEventListener('keydown', (e) => { if (isReload(e, platform.isMac)) e.preventDefault(); }, true);
  keepPage();
  if (home) {
    platform.guardClose(() => home.atRisk(), async () => true);
    watchAccount(app, home, actions, account!);
  } else {
    platform.guardClose(() => actions.unsaved() || actions.saving(), () => actions.readyToClose());
    actions.autosaver.setInterval(settings.get().recoveryMinutes * 60_000);
    actions.autosaver.start();
  }
  settings.onChange((s, changed) => {
    if (changed.has('recoveryMinutes')) actions.autosaver.setInterval(s.recoveryMinutes * 60_000);
    if (changed.has('textSize')) applyTextSize(s.textSize);
    if (changed.has('exportKind') || changed.has('exportPpg') || changed.has('exportFormat')) forgetExportChoice();
  });
  void reloadArtFolders(app);
  void app.saved.load();
  void loadPacks(app);
  if (!home) void startUpdateCheck(platform, runUpdate, settings.get().checkUpdates);
  return app;
}

/** What the person's menu does, in the editor and on My maps. */
function personActions(app: App, home: AccountHome, actions: ProjectActions, { api, platform, windows, person }: Account): PersonActions {
  const sure = () => confirmDialog('Log out', 'Some of your work is only on this computer. Logging out deletes it here.', 'Log out');
  const leave = createLeave({ api, platform, windows, home, account: person.me.id, sure, toLogin });
  windows.addEventListener('message', (e) => { if (e.data?.deleted === person.me.id) void leave.gone(); });
  const logOut = (everywhere = false) => actions.guard('Could not log out', async () => {
    try {
      await busy('Logging out…', () => leave.logOut(everywhere));
    } catch (e) {
      if (!(e instanceof AccountError)) throw e;
      await tellTrouble('Could not log out', e, person.me);
    }
  })();
  return {
    profile: () => openProfileWindow(person, { logOut, deleteAccount: (name) => busy('Deleting your account…', () => leave.deleteAccount(name)) }),
    settings: () => openSettingsWindow(app),
    page: (name) => void openPage(app.platform, name),
    logOut: () => void logOut(),
  };
}

/** Tells the open project's place when to look, and the GM what is wrong. */
function watchAccount(app: App, home: AccountHome, actions: ProjectActions, { api, person, platform, windows }: Account): void {
  const changed = () => home.changed();
  actions.onSessionChange(changed);
  app.on('history', changed);
  watchHome(app, home, actions, person);
  home.onState(() => {
    if (home.state.is === 'login') person.ended(true);
    else if (home.state.is === 'saved' && person.loggedOut) void person.refresh();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) home.saveAlong(true); });
  window.addEventListener('pagehide', () => void home.saveNow(true));
  const again = () => { home.saveAlong(); void platform.sendWaiting(); };
  window.addEventListener('online', again);
  windows.addEventListener('message', (e) => {
    if (e.data === 'login') again();
    if (e.data === 'login' || e.data === 'person') void person.refresh();
    // Nothing of this person is to stay on the screen, but for work that only this window has.
    if (e.data === 'logout') void home.saveNow().then((saved) => { if (saved) toLogin(); });
  });
  api.onNewVersion(() => showReloadNotice(async () => {
    if ((await home.save()) || !home.atRisk()) location.reload();
  }));
}

/** Hands over what is still being typed in a text box, as leaving the box would: closing the window, or a file or an update that is ready at last, doesn't leave it. */
function landTyping(): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || fieldKind(el) !== 'text') return;
  el.blur();
  if (el.isConnected) el.focus({ preventScroll: true });
}

/** Keeps the web view from doing what a browser would: offering Refresh on a right click, and opening a file dropped on it in place of the app. */
function keepPage(): void {
  window.addEventListener('contextmenu', (e) => { if (fieldKind(e.target) !== 'text') e.preventDefault(); });
  window.addEventListener('dragover', (e) => {
    // A layer takes what may land on it, and a text box takes text.
    if (e.defaultPrevented || dropsText(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  });
  window.addEventListener('drop', (e) => { if (!dropsText(e)) e.preventDefault(); });
}

const dropsText = (e: DragEvent): boolean => fieldKind(e.target) === 'text' && !e.dataTransfer?.types.includes('Files');

/** Brings back the art folders added in earlier sessions; says which ones couldn't be read. */
async function reloadArtFolders(app: App): Promise<void> {
  const { failed } = await app.library.reloadRemembered();
  if (failed.length) {
    await messageDialog('Some art folders could not be loaded', `These art folders could not be read: ${failed.join(', ')}. They may have been moved or renamed. Add them again with "Add art folder…".`);
  }
  app.refresh();
}

/** Brings the kept art packs in; says which ones can't be used. */
async function loadPacks(app: App): Promise<void> {
  await app.packs.load();
  const named = (state: string) => app.packs.rows().filter((r) => r.state === state).map((r) => r.name);
  const lines: string[] = [], damaged = named('damaged'), held = named('held');
  if (damaged.length) lines.push(`${inWords(damaged)} can't be read. Open Art packs… and download ${damaged.length > 1 ? 'them' : 'it'} again.`);
  if (held.length) lines.push(`Another program is using the ${held.length > 1 ? 'files' : 'file'} of ${inWords(held)}. Close Cartogrim and start it again.`);
  if (lines.length) await messageDialog('Some art packs could not be loaded', [...lines, 'Your projects keep the pictures they use.'].join(' '));
}

const inWords = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Makes the words and buttons around the map bigger or smaller; styles.css multiplies every text size by this. */
function applyTextSize(size: Settings['textSize']): void {
  document.documentElement.style.setProperty('--text-scale', size === 'large' ? '1.15' : '1');
}

/** Puts one look's colours and type onto the page. */
function applyTheme(mode: ThemeMode): void {
  const html = document.documentElement;
  html.dataset.theme = mode;
  for (const [k, v] of Object.entries(cssVariables(THEMES[mode]))) html.style.setProperty(k, v);
}
