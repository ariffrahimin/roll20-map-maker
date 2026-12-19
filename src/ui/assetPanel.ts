import type { App } from '../app';
import type { AssetCategory } from '../assets/types';
import { setGroundSlot } from '../model/commands';
import { GROUND_SLOTS, type AssetId } from '../model/types';
import { actionGuard, confirmDialog, messageDialog, showImportFolderDialog } from './dialogs';
import { h } from './dom';
import { thumbnailUrl } from './thumbnails';

function slotInUse(app: App, slot: number): boolean {
  const w = app.doc.ground.weights[slot >> 2];
  const c = slot & 3;
  for (let i = c; i < w.length; i += 4) if (w[i] > 0) return true;
  return false;
}

/** Left panel: ground slots + texture library, and the object library. */
export function buildAssetPanel(app: App): HTMLElement {
  let tab: AssetCategory = 'ground';
  const slotsRow = h('div.slots');
  const slotsLabel = h('div.slots-label', {}, 'Ground slots: pick one, then a texture');
  const lists: Record<AssetCategory, HTMLElement> = { ground: h('div.asset-list', { dataset: { tab: 'ground' } }), object: h('div.asset-list', { dataset: { tab: 'object' } }) };
  const tabButtons = (['ground', 'object'] as AssetCategory[]).map((c) => h('button.tab', {
    type: 'button', dataset: { tabButton: c }, onclick: () => { tab = c; render(); },
  }, c === 'ground' ? 'Ground' : 'Objects'));

  const assignGround = async (id: AssetId) => {
    const slot = app.tools.brush.slot;
    const cur = app.doc.ground.slots[slot];
    if (cur && cur !== id && slotInUse(app, slot)) {
      const ok = await confirmDialog('Replace texture?', `Slot ${slot + 1} is already painted on the map. Everywhere it is painted will change to the new texture.`, 'Replace');
      if (!ok) return;
    }
    if (cur !== id) app.history.apply(setGroundSlot(slot, id));
    app.refresh();
    app.setTool('brush');
    render();
  };

  const tile = (id: AssetId, name: string, onclick: () => void, active: boolean) =>
    h('button.asset-tile', { type: 'button', title: name, dataset: { asset: id }, onclick, className: `asset-tile${active ? ' active' : ''}` },
      h('img', { src: thumbnailUrl(app.library, id), alt: '', draggable: false }), h('span', {}, name));

  function renderSlots(): void {
    slotsRow.replaceChildren(...Array.from({ length: GROUND_SLOTS }, (_, i) => {
      const id = app.doc.ground.slots[i];
      const meta = id ? app.library.get(id) : undefined;
      return h('button.slot', {
        type: 'button', dataset: { slot: String(i) },
        className: `slot${app.tools.brush.slot === i ? ' active' : ''}`,
        title: `${i === 0 ? 'Base' : `Slot ${i + 1}`}: ${meta?.name ?? 'empty'}`,
        onclick: () => { app.tools.brush.slot = i; if (id) app.setTool('brush'); render(); },
      }, id ? h('img', { src: thumbnailUrl(app.library, id), alt: '' }) : h('span', {}, '+'));
    }));
  }

  function renderList(c: AssetCategory): void {
    const el = lists[c];
    el.replaceChildren();
    for (const group of app.library.groups(c)) {
      el.append(h('h3', {}, group || 'Imported'));
      const grid = h('div.tiles');
      for (const m of app.library.list(c).filter((x) => x.group === group)) {
        const active = c === 'object' ? app.activeTool.id === 'select' && app.tools.select.placeAsset === m.id : app.doc.ground.slots[app.tools.brush.slot] === m.id;
        grid.append(tile(m.id, m.name, () => {
          if (c === 'ground') return void assignGround(m.id);
          // Clicking the armed thumbnail again stops placing.
          if (app.activeTool.id === 'select' && app.tools.select.placeAsset === m.id) return void app.tools.select.stopPlacing();
          app.setTool('select');
          app.tools.select.placeAsset = m.id;
          render();
        }, active));
      }
      el.append(grid);
    }
  }

  function render(): void {
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tabButton === tab));
    lists.ground.hidden = tab !== 'ground';
    lists.object.hidden = tab !== 'object';
    slotsRow.hidden = tab !== 'ground';
    slotsLabel.hidden = tab !== 'ground';
    renderSlots();
    renderList(tab);
  }

  const addFolder = actionGuard()('Could not add the art folder', async () => {
    const folder = await app.platform.pickFolder();
    if (!folder) return;
    const opts = await showImportFolderDialog(folder.label);
    if (!opts) return;
    const res = await app.library.importFolder(folder, opts.category, opts.pxPerSquare);
    tab = opts.category;
    render();
    await messageDialog('Art folder added', `Added ${res.added} image${res.added === 1 ? '' : 's'}${res.skipped ? `, skipped ${res.skipped} file${res.skipped === 1 ? '' : 's'} that could not be used (not an image, unreadable, or larger than 8192 px)` : ''}.`);
  });

  app.on('doc', render);
  app.library.onChange(render);
  app.on('tool', render);
  render();
  return h('aside.panel.assets', {},
    h('div.tabs', {}, ...tabButtons),
    slotsLabel,
    slotsRow,
    lists.ground,
    lists.object,
    h('button.add-folder', { type: 'button', onclick: addFolder }, 'Add art folder…'),
  );
}
