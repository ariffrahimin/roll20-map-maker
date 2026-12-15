import { App } from '../app';
import { createMap } from '../model/mapDoc';
import type { Platform } from '../platform/types';
import { Autosaver } from '../project/autosave';
import { ProjectFormatError, loadProject, saveProject } from '../project/projectFile';
import { prepareExport, runExport } from '../export/exportFlow';
import { buildAssetPanel } from './assetPanel';
import { exportWithDialog } from './exportDialog';
import { actionGuard, confirmDialog, messageDialog, showNewMapDialog } from './dialogs';
import { h } from './dom';
import { buildPropertiesPanel } from './propertiesPanel';
import { buildToolbar } from './toolbar';

const PROJECT_FILTER = { name: 'Map project', extensions: ['battlemap'] };

/** Builds the window layout around the canvas and wires file actions. */
export async function startShell(root: HTMLElement, platform: Platform): Promise<App> {
  const stage = h('main.stage');
  root.append(stage);
  const app = await App.create(stage, platform);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') Object.assign(window, { __export: { prepareExport, runExport }, __project: { saveProject } });

  const snapshot = () => saveProject(app.doc, app.library.userAssets());
  const autosaver = new Autosaver(platform, snapshot, () => app.history.dirty, () => null);

  const discardOk = async () => !app.history.dirty || confirmDialog('Unsaved changes', 'This map has changes that are not saved. Continue and lose them?', 'Continue');

  const loadBytes = async (data: Uint8Array, label: string) => {
    let loaded;
    try {
      loaded = loadProject(data);
    } catch (e) {
      await messageDialog('Could not open map', e instanceof ProjectFormatError ? e.message : `${label} could not be read.`);
      return false;
    }
    const missing = [...loaded.missing];
    for (const [id, a] of loaded.userAssets) if (!(await app.library.addEmbeddedIfReadable(id, a.meta, a.bytes))) missing.push(id);
    app.setDoc(loaded.doc);
    if (missing.length) {
      const names = missing.map((id) => loaded.names.get(id) ?? 'an unnamed image');
      await messageDialog('Some images are missing', `This map uses ${missing.length === 1 ? 'an image' : `${missing.length} images`} that ${missing.length === 1 ? 'is' : 'are'} missing from the file or can't be read: ${names.join(', ')}. Objects using ${missing.length === 1 ? 'it' : 'them'} show as magenta squares, scatter areas leave ${missing.length === 1 ? 'it' : 'them'} out and paths draw grey; replace or delete ${missing.length === 1 ? 'it' : 'them'}.`);
    }
    return true;
  };

  const guard = actionGuard();
  const actions = {
    newMap: guard('Could not start a new map', async () => {
      if (!(await discardOk())) return;
      const r = await showNewMapDialog();
      if (!r) return;
      app.setDoc(createMap(r));
      await autosaver.clear();
    }),
    open: guard('Could not open the map', async () => {
      if (!(await discardOk())) return;
      const f = await platform.openFile(PROJECT_FILTER);
      if (f && (await loadBytes(f.data, f.name))) await autosaver.clear();
    }),
    save: guard('Could not save the map', async () => {
      app.activeTool.commitPending();
      const where = await platform.saveFile(`${app.doc.name}.battlemap`, snapshot(), PROJECT_FILTER);
      if (!where) return;
      app.history.markSaved();
      await autosaver.clear();
    }),
    exportMap: guard('Export failed', async () => {
      app.activeTool.commitPending();
      await exportWithDialog(app);
    }),
  };
  app.actions = { new: actions.newMap, open: actions.open, save: actions.save, export: actions.exportMap };

  root.prepend(buildToolbar(app, actions));
  root.insertBefore(buildAssetPanel(app), stage);
  root.append(buildPropertiesPanel(app));

  const syncTitle = () => (document.title = `Map Maker — ${app.doc.name}${app.history.dirty ? ' •' : ''}`);
  app.on('history', syncTitle);
  app.on('doc', syncTitle);
  syncTitle();
  platform.guardClose(() => app.history.dirty, () => confirmDialog('Unsaved changes', 'This map has changes that are not saved. Close without saving?', 'Close without saving'));

  const restored = await Autosaver.restore(platform);
  if (restored && (await confirmDialog('Restore unsaved map?', 'The app closed with unsaved changes last time. Restore that map?', 'Restore'))) {
    await loadBytes(restored.data, 'The autosave');
    app.history.markUnsaved();
  } else if (restored) await autosaver.clear();
  autosaver.start();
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
