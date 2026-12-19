import { App } from '../app';
import type { Platform } from '../platform/types';
import { saveProjectArchive } from '../project/projectArchive';
import { loadProject, saveProject } from '../project/projectFile';
import { prepareExport, runExport } from '../export/exportFlow';
import { exportWithDialog } from './exportDialog';
import { confirmDialog, messageDialog } from './dialogs';
import { h } from './dom';
import { buildLayersPanel } from './layersPanel';
import { buildLibraryPanel } from './libraryPanel';
import { buildMapSwitcher } from './mapSwitcher';
import { UNSAVED_MESSAGE, createProjectActions } from './projectActions';
import { buildPropertiesPanel } from './propertiesPanel';
import { buildStartScreen } from './startScreen';
import { buildStatusBar } from './statusBar';
import { buildToolRail } from './toolRail';
import { buildTopBar } from './topBar';
import { THEMES, createThemeController, cssVariables, type ThemeMode } from './theme';

/** Builds the window layout around the canvas, the start screen over it, and wires file actions. */
export async function startShell(root: HTMLElement, platform: Platform): Promise<App> {
  const theme = await createThemeController(platform, window.matchMedia('(prefers-color-scheme: dark)'), applyTheme);
  const stage = h('main.stage');
  root.append(stage);
  const app = await App.create(stage, platform);
  app.theme = theme;
  const mapColours = () => {
    const t = THEMES[theme.mode()];
    app.renderer.setThemeColors({ accent: parseInt(t.accent.slice(1), 16), backdrop: parseInt(t.backdrop.slice(1), 16) });
  };
  mapColours();
  theme.onChange(mapColours);

  let start: ReturnType<typeof buildStartScreen> | null = null;
  const actions = createProjectActions(app, { showStart: () => start?.show(), hideStart: () => start?.hide() });
  start = buildStartScreen(app, actions);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    Object.assign(window, { __export: { prepareExport, runExport }, __project: { saveProject, loadProject, saveProjectArchive }, __shell: { actions }, __theme: theme });
  }

  const exportMap = actions.guard('Export failed', async () => {
    if (!actions.session) return;
    app.commitPending();
    await exportWithDialog(app);
  });
  const toolbarActions = {
    newProject: () => void actions.newProject(),
    projects: () => void actions.closeProject(),
    open: () => void actions.open(),
    save: () => void actions.save(),
    saveAs: () => void actions.saveAs(),
    exportMap: () => void exportMap(),
  };
  app.actions = {
    new: () => void actions.newMap(),
    'new-project': () => void actions.newProject(),
    open: toolbarActions.open,
    save: toolbarActions.save,
    'save-as': toolbarActions.saveAs,
    export: toolbarActions.exportMap,
  };

  root.prepend(buildTopBar(app, { ...toolbarActions, dirty: () => actions.session?.dirty ?? false, onSessionChange: (cb) => actions.onSessionChange(cb) }, buildMapSwitcher(actions, platform.isMac)));
  root.insertBefore(buildToolRail(app), stage);
  root.insertBefore(buildLibraryPanel(app), stage);
  // Renaming the open map from the Maps list is not an undo step, so the properties panel hears of it here.
  let openMapName = '';
  root.append(buildPropertiesPanel(app, (redraw) => actions.onSessionChange(() => {
    if (app.doc.name === openMapName) return;
    openMapName = app.doc.name;
    redraw();
  }), buildLayersPanel(app)));
  root.append(buildStatusBar(app));
  root.append(start.el);
  start.show();

  const syncTitle = () => {
    const s = actions.session;
    document.title = s ? `Map Maker — ${s.name} — ${app.doc.name}${s.dirty ? ' •' : ''}` : 'Map Maker';
  };
  actions.onSessionChange(syncTitle);
  syncTitle();
  app.on('history', () => actions.session?.enforceUndoBudget());
  platform.guardClose(() => actions.session?.dirty ?? false, () => confirmDialog('Unsaved changes', UNSAVED_MESSAGE, 'Close without saving'));
  actions.autosaver.start();
  void reloadArtFolders(app);
  return app;
}

/** Brings back the art folders added in earlier sessions; says which ones couldn't be read. */
async function reloadArtFolders(app: App): Promise<void> {
  const { failed } = await app.library.reloadRemembered();
  if (failed.length) {
    await messageDialog('Some art folders could not be loaded', `These art folders could not be read: ${failed.join(', ')}. They may have been moved or renamed. Add them again with "Add art folder…".`);
  }
  app.refresh();
}

/** Puts one look's colours and type onto the page. */
function applyTheme(mode: ThemeMode): void {
  const html = document.documentElement;
  html.dataset.theme = mode;
  for (const [k, v] of Object.entries(cssVariables(THEMES[mode]))) html.style.setProperty(k, v);
}
