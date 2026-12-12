import { App } from '../app';
import { createMap } from '../model/mapDoc';
import type { Platform } from '../platform/types';
import { Autosaver } from '../project/autosave';
import { ProjectFormatError, loadProject, saveProject } from '../project/projectFile';
import { prepareExport, runExport } from '../export/exportFlow';
import { buildAssetPanel } from './assetPanel';
import { exportWithDialog } from './exportDialog';
import { confirmDialog, messageDialog, showNewMapDialog } from './dialogs';
import { h } from './dom';
import { buildPropertiesPanel } from './propertiesPanel';
import { buildToolbar } from './toolbar';

const PROJECT_FILTER = { name: 'Map project', extensions: ['battlemap'] };

/** Builds the window layout around the canvas and wires file actions. */
export async function startShell(root: HTMLElement, platform: Platform): Promise<App> {
  const stage = h('main.stage');
  root.append(stage);
  const app = await App.create(stage, platform);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') Object.assign(window, { __export: { prepareExport, runExport } });

  const snapshot = () => saveProject(app.doc, app.library.userAssets());
  const autosaver = new Autosaver(platform, snapshot, () => app.history.dirty);

  const discardOk = async () => !app.history.dirty || confirmDialog('Unsaved changes', 'This map has changes that are not saved. Continue and lose them?', 'Continue');

  const loadBytes = async (data: Uint8Array, label: string) => {
    let loaded;
    try {
      loaded = loadProject(data);
    } catch (e) {
      await messageDialog('Could not open map', e instanceof ProjectFormatError ? e.message : `${label} could not be read.`);
      return false;
    }
    for (const [id, a] of loaded.userAssets) app.library.addEmbedded(id, a.meta, a.bytes);
    app.setDoc(loaded.doc);
    if (loaded.missing.length) {
      await messageDialog('Some images are missing', `${loaded.missing.length} image(s) used by this map were not in the file. They show as magenta squares; replace or delete them.`);
    }
    return true;
  };

  const actions = {
    async newMap() {
      if (!(await discardOk())) return;
      const r = await showNewMapDialog();
      if (!r) return;
      app.setDoc(createMap(r));
      await autosaver.clear();
    },
    async open() {
      if (!(await discardOk())) return;
      const f = await platform.openFile(PROJECT_FILTER);
      if (f && (await loadBytes(f.data, f.name))) await autosaver.clear();
    },
    async save() {
      app.activeTool.commitPending();
      const where = await platform.saveFile(`${app.doc.name}.battlemap`, snapshot(), PROJECT_FILTER);
      if (!where) return;
      app.history.markSaved();
      await autosaver.clear();
    },
    exportMap() {
      app.activeTool.commitPending();
      void exportWithDialog(app);
    },
  };
  app.actions = { new: actions.newMap, open: actions.open, save: actions.save, export: actions.exportMap };

  root.prepend(buildToolbar(app, actions));
  root.insertBefore(buildAssetPanel(app), stage);
  root.append(buildPropertiesPanel(app));

  const syncTitle = () => (document.title = `Map Maker — ${app.doc.name}${app.history.dirty ? ' •' : ''}`);
  app.on('history', syncTitle);
  app.on('doc', syncTitle);
  syncTitle();
  window.addEventListener('beforeunload', (e) => {
    if (app.history.dirty) e.preventDefault();
  });

  const restored = await Autosaver.restore(platform);
  if (restored && (await confirmDialog('Restore unsaved map?', 'The app closed with unsaved changes last time. Restore that map?', 'Restore'))) {
    await loadBytes(restored, 'The autosave');
    app.history.apply({ label: 'Restored', do: () => {}, undo: () => {} });
  } else if (restored) await autosaver.clear();
  autosaver.start();
  return app;
}
