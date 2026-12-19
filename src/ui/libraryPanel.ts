import type { App } from '../app';
import type { AssetCategory } from '../assets/types';
import { setGroundSlot } from '../model/commands';
import type { AssetId } from '../model/types';
import { actionGuard, confirmDialog, messageDialog, showImportFolderDialog } from './dialogs';
import { h } from './dom';
import { icon } from './icons';
import { chooseSlotFor, filterAssets } from './libraryFilter';
import { showMenu } from './menu';
import { thumbnailUrl } from './thumbnails';
import { baseGround } from '../model/layers';

function slotInUse(app: App, slot: number): boolean {
  const w = baseGround(app.doc).weights[slot >> 2];
  const c = slot & 3;
  for (let i = c; i < w.length; i += 4) if (w[i] > 0) return true;
  return false;
}

const groupLabel = (g: string) => g || 'Imported';

/**
 * Left panel: the art library. Objects arm placement; Textures go onto the map's ground (the
 * "On this map" row) and arm the Paint tool. Search and source chips filter the tiles.
 */
export function buildLibraryPanel(app: App): HTMLElement {
  let tab: AssetCategory = 'object';
  let query = '';
  let group: string | null = null;
  /** The on-map slot whose texture the next library click replaces, after "Swap texture…". */
  let swapSlot: number | null = null;

  const tabButtons = (['object', 'ground'] as AssetCategory[]).map((c) => h('button.tab', {
    type: 'button', dataset: { tabButton: c }, onclick: () => {
      if (tab === c) return;
      tab = c;
      group = null;
      swapSlot = null;
      render();
    },
  }, c === 'object' ? 'Objects' : 'Textures'));
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the library', dataset: { librarySearch: '' },
    oninput: () => { query = search.value; renderTiles(); } });
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Sources' });
  const onMapLabel = h('div.section-label', {}, 'On this map');
  const slotsRow = h('div.slots');
  const swapHint = h('div.swap-hint');
  const lists: Record<AssetCategory, HTMLElement> = { ground: h('div.asset-list', { dataset: { tab: 'ground' } }), object: h('div.asset-list', { dataset: { tab: 'object' } }) };
  const noMatches = h('p.no-matches', {}, 'No matches');

  const chooseSlot = (slot: number) => {
    app.tools.brush.slot = slot;
    app.setTool('brush');
    render();
  };

  /** Puts `id` in `slot`, asking first when that slot is painted on the map. */
  const replaceSlot = async (slot: number, id: AssetId) => {
    const cur = baseGround(app.doc).slots[slot];
    if (cur && cur !== id && slotInUse(app, slot)) {
      const was = app.library.get(cur)?.name ?? 'This texture';
      const ok = await confirmDialog('Replace texture?', `${was} is painted on the map. Everywhere it is painted will change to the new texture.`, 'Replace');
      if (!ok) return;
    }
    if (cur !== id) app.history.apply(setGroundSlot(slot, id));
    app.refresh();
    chooseSlot(slot);
  };

  const pickTexture = (id: AssetId, from: HTMLElement) => {
    if (swapSlot !== null) {
      const slot = swapSlot;
      swapSlot = null;
      return void replaceSlot(slot, id);
    }
    const choice = chooseSlotFor(baseGround(app.doc).slots, id);
    if (!('full' in choice)) return void replaceSlot(choice.slot, id);
    const r = from.getBoundingClientRect();
    showMenu({ x: r.left, y: r.bottom + 2 }, baseGround(app.doc).slots.map((cur, i) => ({
      id: `replace-slot-${i}`, label: `Replace ${app.library.get(cur!)?.name ?? `texture ${i + 1}`}`, action: () => void replaceSlot(i, id),
    })));
  };

  const pickObject = (id: AssetId) => {
    // Clicking the armed thumbnail again stops placing.
    if (app.activeTool.id === 'select' && app.tools.select.placeAsset === id) return void app.tools.select.stopPlacing();
    app.setTool('select');
    app.tools.select.placeAsset = id;
    render();
  };

  const slotMenu = (i: number, at: { x: number; y: number }) => showMenu(at, [{ label: 'Swap texture…', action: () => { swapSlot = i; render(); } }]);

  function renderSlots(): void {
    slotsRow.replaceChildren(...baseGround(app.doc).slots.flatMap((id, i) => {
      if (!id) return [];
      const name = app.library.get(id)?.name ?? 'Missing texture';
      const more = h('button.slot-more', { type: 'button', dataset: { slotMenu: String(i) }, title: 'More', 'aria-label': `More for ${name}`, 'aria-haspopup': 'menu',
        onclick: () => { const r = more.getBoundingClientRect(); slotMenu(i, { x: r.left, y: r.bottom + 2 }); } }, icon('more', 14));
      const b = h('button.slot', { type: 'button', dataset: { slot: String(i) }, title: i === 0 ? `${name} (base)` : name, 'aria-pressed': String(app.tools.brush.slot === i),
        onclick: () => chooseSlot(i), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); slotMenu(i, { x: e.clientX, y: e.clientY }); } },
      h('img', { src: thumbnailUrl(app.library, id), alt: '' }));
      b.classList.toggle('active', app.tools.brush.slot === i && app.activeTool.id === 'brush');
      b.classList.toggle('swapping', swapSlot === i);
      return [h('div.slot-wrap', {}, b, more)];
    }));
  }

  function renderChips(): void {
    const groups = app.library.groups(tab);
    if (group !== null && !groups.includes(group)) group = null;
    const chip = (label: string, value: string | null, key: string) => {
      const b = h('button.chip', { type: 'button', dataset: { groupChip: key }, 'aria-pressed': String(group === value), onclick: () => { group = value; renderChips(); renderTiles(); } }, label);
      b.classList.toggle('active', group === value);
      return b;
    };
    chips.replaceChildren(chip('All', null, ''), ...groups.map((g) => chip(groupLabel(g), g, groupLabel(g))));
  }

  function renderTiles(): void {
    const el = lists[tab];
    const items = filterAssets(app.library.list(tab), query, group);
    el.replaceChildren(h('div.tiles', {}, ...items.map((m) => {
      const active = tab === 'object'
        ? app.activeTool.id === 'select' && app.tools.select.placeAsset === m.id
        : app.activeTool.id === 'brush' && baseGround(app.doc).slots[app.tools.brush.slot] === m.id;
      const b = h('button.asset-tile', { type: 'button', title: m.name, dataset: { asset: m.id } },
        h('img', { src: thumbnailUrl(app.library, m.id), alt: '', draggable: false }), h('span', {}, m.name));
      b.classList.toggle('active', active);
      b.addEventListener('click', () => (tab === 'ground' ? pickTexture(m.id, b) : pickObject(m.id)));
      return b;
    })));
    noMatches.hidden = items.length > 0;
  }

  function render(): void {
    tabButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.tabButton === tab);
      b.setAttribute('aria-selected', String(b.dataset.tabButton === tab));
    });
    search.placeholder = tab === 'object' ? 'Search objects' : 'Search textures';
    const textures = tab === 'ground';
    lists.ground.hidden = !textures;
    lists.object.hidden = textures;
    onMapLabel.hidden = slotsRow.hidden = !textures;
    swapHint.hidden = swapSlot === null;
    if (swapSlot !== null) {
      const name = app.library.get(baseGround(app.doc).slots[swapSlot]!)?.name ?? 'this texture';
      swapHint.replaceChildren(h('span', {}, `Choose a texture to put in place of ${name}.`),
        h('button', { type: 'button', dataset: { action: 'cancel-swap' }, onclick: () => { swapSlot = null; render(); } }, 'Cancel'));
    }
    renderChips();
    if (textures) renderSlots();
    renderTiles();
  }

  const addFolder = actionGuard()('Could not add the art folder', async () => {
    const folder = await app.platform.pickFolder();
    if (!folder) return;
    const opts = await showImportFolderDialog(folder.label);
    if (!opts) return;
    const res = await app.library.importFolder(folder, opts.category, opts.pxPerSquare);
    tab = opts.category;
    group = null;
    render();
    await messageDialog('Art folder added', `Added ${res.added} image${res.added === 1 ? '' : 's'}${res.skipped ? `, skipped ${res.skipped} file${res.skipped === 1 ? '' : 's'} that could not be used (not an image, unreadable, or larger than 8192 px)` : ''}.`);
  });

  app.on('doc', render);
  app.on('tool', render);
  // Undo can swap a texture back; only the on-map row needs redrawing for that.
  app.on('history', () => { if (tab === 'ground') renderSlots(); });
  app.library.onChange(render);
  render();
  return h('aside.panel.library', {},
    h('div.library-head', {},
      h('h2', {}, 'Library'),
      h('div.tabs', { role: 'tablist' }, ...tabButtons),
      h('label.search', {}, icon('search', 16), search),
      chips,
    ),
    onMapLabel,
    slotsRow,
    swapHint,
    lists.ground,
    lists.object,
    noMatches,
    h('button.add-folder', { type: 'button', onclick: addFolder }, 'Add art folder…'),
  );
}
