import { App } from '../app';
import type { Platform } from '../platform/types';
import { saveProjectArchive } from '../project/projectArchive';
import { saveProject } from '../project/projectFile';
import { prepareExport, runExport } from '../export/exportFlow';
import { buildAssetPanel } from './assetPanel';
import { exportWithDialog } from './exportDialog';
import { confirmDialog, messageDialog } from './dialogs';
import { h } from './dom';
import { UNSAVED_MESSAGE, createProjectActions } from './projectActions';
import { buildPropertiesPanel } from './propertiesPanel';
import { buildStartScreen } from './startScreen';
import { buildToolbar } from './toolbar';

/** Builds the window layout around the canvas, the start screen over it, and wires file actions. */
export async function startShell(root: HTMLElement, platform: Platform): Promise<App> {
  const stage = h('main.stage');
  root.append(stage);
  const app = await App.create(stage, platform);

  let start: ReturnType<typeof buildStartScreen> | null = null;
  const actions = createProjectActions(app, { showStart: () => start?.show(), hideStart: () => start?.hide() });
  start = buildStartScreen(app, actions);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    Object.assign(window, { __export: { prepareExport, runExport }, __project: { saveProject, saveProjectArchive }, __shell: { actions } });
  }

  const exportMap = actions.guard('Export failed', async () => {
    if (!actions.session) return;
    app.commitPending();
    await exportWithDialog(app);
  });
  const toolbarActions = {
    projects: () => void actions.closeProject(),
    open: () => void actions.open(),
    save: () => void actions.save(),
    saveAs: () => void actions.saveAs(),
    newMap: () => void actions.newMap(),
    exportMap: () => void exportMap(),
  };
  app.actions = {
    new: toolbarActions.newMap,
    'new-project': () => void actions.newProject(),
    open: toolbarActions.open,
    save: toolbarActions.save,
    'save-as': toolbarActions.saveAs,
    export: toolbarActions.exportMap,
  };

  root.prepend(buildToolbar(app, toolbarActions));
  root.insertBefore(buildAssetPanel(app), stage);
  root.append(buildPropertiesPanel(app));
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
