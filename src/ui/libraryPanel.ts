import type { App } from '../app';
import type { AssetCategory } from '../assets/types';

import { folderText } from './artFolderText';
import { setGroundSlot } from '../model/commands';
import { GROUND_SLOTS, type AssetId, type PaintLayer } from '../model/types';
import { actionGuard, confirmDialog, messageDialog, showImportFolderDialog } from './dialogs';
import { h } from './dom';
import { openPacksWindow } from './packsWindow';
import { icon } from './icons';
import { bindLibraryDrag } from './libraryDrag';
import { chooseSlotFor, filterAssets, groupLabel, hintFor, pictureName, shownName, sizeText } from './libraryFilter';
import { showMenu } from './menu';
import { thumbnailUrl } from './thumbnails';
import { baseLayer } from '../model/layers';
import { GAP, paintSlots } from '../model/floorSlot';
import { buildSavedTab } from './savedTab';

/** The tabs with pictures: roof images are never listed. */
type ArtTab = Exclude<AssetCategory, 'roof'>;
type Tab = ArtTab | 'saved';
const TABS: { id: Tab; name: string; search: string }[] = [
  { id: 'object', name: 'Objects', search: 'Search objects' }, { id: 'ground', name: 'Textures', search: 'Search textures' }, { id: 'saved', name: 'Saved', search: 'Search saved rooms' },
];

/** The paint layer textures go onto now: the selected one, else the one used last, else the base. */
function paintTarget(app: App): PaintLayer {
  const l = app.layerTarget('paint');
  return l?.kind === 'paint' ? l : baseLayer(app.doc);
}

/** The target layer's slots, with a gap for the one that is open; a layer not painted yet has all of them free. */
function targetSlots(app: App): (AssetId | null)[] {
  const { ground } = paintTarget(app);
  return ground ? paintSlots(app.doc, ground) : new Array(GROUND_SLOTS).fill(null);
}

function slotInUse(app: App, slot: number): boolean {
  const g = paintTarget(app).ground;
  if (!g) return false;
  const w = g.weights[slot >> 2];
  const c = slot & 3;
  for (let i = c; i < w.length; i += 4) if (w[i] > 0) return true;
  return false;
}

/**
 * Left panel: the art library. Objects arm placement; Textures go onto the map's ground (the
 * "On this map" row) and arm the Paint tool; Saved holds whole rooms. Search and source chips filter the tiles.
 */
export function buildLibraryPanel(app: App): HTMLElement {
  let tab: Tab = 'object';
  let query = '';
  let group: string | null = null;
  /** The on-map slot whose texture the next library click replaces, after "Swap texture…". */
  let swapSlot: number | null = null;

  const tabButtons = TABS.map(({ id, name }) => h('button.tab', { type: 'button', dataset: { tabButton: id }, onclick: () => showTab(id) }, name));
  const showTab = (c: Tab) => {
    if (tab === c) return;
    tab = c;
    group = null;
    swapSlot = null;
    render();
    lists[c].scrollTop = 0;
  };
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the library', dataset: { librarySearch: '' },
    oninput: () => { query = search.value; refilter(); } });
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Sources' });
  const onMapLabel = h('div.section-label', {}, 'On this map');
  const slotsRow = h('div.slots');
  const swapHint = h('div.swap-hint');
  const saved = buildSavedTab(app);
  const lists: Record<Tab, HTMLElement> = { ground: h('div.asset-list', { dataset: { tab: 'ground' } }), object: h('div.asset-list', { dataset: { tab: 'object' } }), saved: saved.el };
  /** Above the results: where things that aren't pictures are made, and what to do when nothing was found. */
  const answer = h('div.library-answer', { 'aria-live': 'polite' });
  const footer = h('p.library-footer', { dataset: { layerStatus: '' } });

  const chooseSlot = (slot: number) => {
    app.tools.brush.slot = slot;
    if (app.activeTool.id === 'brush') app.settingsChanged(); // the Paint panel names the texture
    else app.setTool('brush');
    render();
  };

  /** Puts `id` in `slot` of the paint target, asking first when that slot is painted on the map. */
  const replaceSlot = async (slot: number, id: AssetId) => {
    const layer = paintTarget(app);
    const cur = targetSlots(app)[slot];
    if (cur && cur !== id && slotInUse(app, slot)) {
      const was = pictureName(app.library, cur, 'This texture');
      const ok = await confirmDialog('Replace texture?', `${was} is painted on the map. Everywhere it is painted will change to the new texture.`, 'Replace');
      if (!ok) return;
    }
    // The layer may have gone while the question was open.
    if (!app.doc.layers.includes(layer)) return;
    if (cur !== id) app.history.apply(setGroundSlot(slot, id, layer.id));
    app.refresh();
    app.markGroundDirty(undefined, layer.id);
    chooseSlot(slot);
  };

  const pickTexture = (id: AssetId, from: HTMLElement) => {
    // Selects the paint layer used last; a hidden or locked one shows its notice instead.
    if (!app.useLayer('paint')) {
      swapSlot = null;
      return void render();
    }
    if (swapSlot !== null) {
      const slot = swapSlot;
      swapSlot = null;
      return void replaceSlot(slot, id);
    }
    const choice = chooseSlotFor(targetSlots(app), id);
    if (!('full' in choice)) return void replaceSlot(choice.slot, id);
    const r = from.getBoundingClientRect();
    showMenu({ x: r.left, y: r.bottom + 2 }, targetSlots(app).flatMap((cur, i) => (cur === GAP ? [] : [{
      id: `replace-slot-${i}`, label: `Replace ${pictureName(app.library, cur, `texture ${i + 1}`)}`, action: () => void replaceSlot(i, id),
    }])));
  };

  const pickObject = (id: AssetId) => {
    // Clicking the armed thumbnail again stops placing.
    if (app.activeTool.id === 'select' && app.tools.select.placeAsset === id) return void app.tools.select.stopPlacing();
    app.setTool('select');
    app.tools.select.startPlacing(id);
  };

  const slotMenu = (i: number, at: { x: number; y: number }) => showMenu(at, [{ label: 'Swap texture…', action: () => { swapSlot = i; render(); } }]);

  function renderSlots(): void {
    slotsRow.replaceChildren(...targetSlots(app).flatMap((id, i) => {
      if (!id || id === GAP) return [];
      const name = pictureName(app.library, id, 'Missing texture');
      const more = h('button.slot-more', { type: 'button', dataset: { slotMenu: String(i) }, title: 'More', 'aria-label': `More for ${name}`, 'aria-haspopup': 'menu',
        onclick: () => { const r = more.getBoundingClientRect(); slotMenu(i, { x: r.left, y: r.bottom + 2 }); } }, icon('more', 14));
      const b = h('button.slot', { type: 'button', dataset: { slot: String(i) }, title: i === 0 && paintTarget(app) === baseLayer(app.doc) ? `${name} (base)` : name, 'aria-pressed': String(app.tools.brush.slot === i),
        onclick: () => chooseSlot(i), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); slotMenu(i, { x: e.clientX, y: e.clientY }); } },
      h('img', { src: thumbnailUrl(app.library, id), alt: '' }));
      b.classList.toggle('active', app.tools.brush.slot === i && app.activeTool.id === 'brush');
      b.classList.toggle('swapping', swapSlot === i);
      return [h('div.slot-wrap', {}, b, more)];
    }));
  }

  function renderChips(): void {
    if (tab === 'saved') {
      group = null;
      chips.hidden = true;
      return;
    }
    const groups = app.library.groups(tab);
    if (group !== null && !groups.includes(group)) group = null;
    const chip = (label: string, value: string | null, key: string) => {
      const b = h('button.chip', { type: 'button', dataset: { groupChip: key }, 'aria-pressed': String(group === value), onclick: () => { group = value; renderChips(); refilter(); } }, label);
      b.classList.toggle('active', group === value);
      return b;
    };
    chips.hidden = groups.length < 2;
    chips.replaceChildren(chip('All', null, ''), ...groups.map((g) => chip(groupLabel(g), g, groupLabel(g))));
  }

  /** After another search or group: the results from the top. */
  function refilter(): void {
    renderTiles();
    lists[tab].scrollTop = 0;
  }

  function renderAnswer(found: number): void {
    const count = (t: Tab) => (t === 'saved' ? saved.count(query) : filterAssets(app.library.list(t), query, null).length);
    const line = (text: string, ...buttons: HTMLElement[]) => h('p', {}, h('span', {}, text), ...buttons);
    const button = (label: string, key: string, onclick: () => void, value = '') => h('button', { type: 'button', dataset: { [key]: value }, onclick }, label);
    const hint = hintFor(query), lines: HTMLElement[] = [];
    const go = hint?.go, tool = go && button(hint.button!, 'openTool', () => {
      if (go.tool === 'wall') app.tools.wall.kind = go.kind;
      else if (go.tool === 'room') app.tools.room.shape = go.shape;
      app.pickTool(go.tool);
      // What is picked says which it is: only with nothing picked does the choice stand.
      if (go.tool === 'text') {
        app.select([]);
        app.tools.text.kind = go.kind;
      }
      app.settingsChanged(); // the panel, when the tool was on already
    });
    const floors = hint?.floors ? [button('Floor above', 'addFloor', () => app.addFloor('above'), 'above'), button('Floor below', 'addFloor', () => app.addFloor('below'), 'below')] : [];
    if (hint) lines.push(line(hint.text, ...(tool ? [tool] : []), ...floors));
    // Without a search, a tab for the GM's own rooms may be empty.
    if (!found && query.trim()) {
      const none = line(group === null ? 'No matches' : `No matches in ${groupLabel(group)}`);
      none.classList.add('no-matches');
      if (group !== null && count(tab)) none.append(button('Search everything', 'searchEverything', () => { group = null; renderChips(); refilter(); }));
      for (const { id, name } of TABS) {
        const elsewhere = id === tab ? 0 : count(id);
        if (elsewhere) none.append(button(`${elsewhere} in ${name}`, 'searchOtherTab', () => showTab(id), id));
      }
      lines.push(none);
    }
    answer.replaceChildren(...lines);
    answer.hidden = !lines.length;
  }

  function renderTiles(): void {
    if (tab === 'saved') return renderAnswer(saved.render(query));
    const el = lists[tab];
    const items = filterAssets(app.library.list(tab), query, group);
    el.replaceChildren(h('div.tiles', {}, ...items.map((m) => {
      const active = tab === 'object'
        ? app.activeTool.id === 'select' && app.tools.select.placeAsset === m.id
        : app.activeTool.id === 'brush' && targetSlots(app)[app.tools.brush.slot] === m.id;
      const b = h('button.asset-tile', { type: 'button', title: tab === 'object' ? `${shownName(m)}, ${sizeText(m)} squares` : shownName(m), dataset: { asset: m.id } },
        h('img', { src: thumbnailUrl(app.library, m.id), alt: '', draggable: false, loading: 'lazy', decoding: 'async' }), h('span', {}, shownName(m)), tab === 'object' && h('span.asset-size', {}, sizeText(m)));
      b.classList.toggle('active', active);
      b.addEventListener('click', () => (tab === 'ground' ? pickTexture(m.id, b) : pickObject(m.id)));
      return b;
    })));
    renderAnswer(items.length);
  }

  function render(): void {
    tabButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.tabButton === tab);
      b.setAttribute('aria-selected', String(b.dataset.tabButton === tab));
    });
    if (swapSlot !== null && targetSlots(app)[swapSlot] === GAP) swapSlot = null;
    search.placeholder = TABS.find((t) => t.id === tab)!.search;
    const textures = tab === 'ground';
    for (const { id } of TABS) lists[id].hidden = id !== tab;
    addFolder.hidden = tab === 'saved';
    saved.add.hidden = tab !== 'saved';
    onMapLabel.hidden = slotsRow.hidden = !textures;
    swapHint.hidden = swapSlot === null;
    if (swapSlot !== null) {
      const name = pictureName(app.library, targetSlots(app)[swapSlot], 'this texture');
      swapHint.replaceChildren(h('span', {}, `Choose a texture to put in place of ${name}.`),
        h('button', { type: 'button', dataset: { action: 'cancel-swap' }, onclick: () => { swapSlot = null; render(); } }, 'Cancel'));
    }
    renderChips();
    if (textures) renderSlots();
    renderTiles();
    renderFooter();
  }

  /** Where the next texture or object goes. */
  function renderFooter(): void {
    if (tab === 'ground') footer.textContent = `Painting on ${paintTarget(app).name}`;
    else if (tab === 'saved') footer.textContent = 'Click a room, then click the map';
    else {
      const l = app.layerTarget('objects');
      footer.textContent = l ? `Placing on ${l.name}${l.kind === 'objects' && l.gm ? ', hidden from players' : ''}` : 'Placing on a new Objects layer';
    }
    footer.title = footer.textContent;
  }

  const addFolder = h('button.add-folder', { type: 'button', onclick: actionGuard()('Could not add the art folder', async () => {
    const folder = await app.platform.pickFolder();
    if (!folder) return;
    const opts = await showImportFolderDialog(folder.label, (await app.library.rememberedFolders()).find((r) => r.folder.id === folder.id));
    if (!opts) return;
    const res = await app.library.importFolder(folder, opts.category, opts.pxPerSquare);
    tab = opts.category;
    group = null;
    render();
    await messageDialog((res.resized || res.moved) && !res.added ? 'Art folder changed' : 'Art folder added', folderText(res, opts));
  }) }, 'Add art folder…');

  app.on('doc', render);
  app.on('tool', render);
  // Paint is about textures, Select about objects and rooms; what was searched for among the others goes.
  app.on('pick-tool', () => {
    const { id } = app.activeTool, to = id === 'brush' ? 'ground' : id === 'select' && tab !== 'saved' ? 'object' : tab;
    if (to !== tab) query = search.value = '';
    showTab(to);
  });
  // Paint has no texture: the objects, and what was searched for among them, give way to the textures. So does a search that hides them all.
  app.on('need-texture', () => {
    if (tab === 'ground' && lists.ground.querySelector('.asset-tile')) return;
    tab = 'ground';
    group = null;
    query = search.value = '';
    render();
  });
  app.on('show-saved', () => {
    query = search.value = '';
    if (tab === 'saved') refilter();
    else showTab('saved');
  });
  app.saved.onChange(renderTiles);
  // Undo can swap a texture back, and layer changes move the target: the on-map row and footer follow.
  const follow = () => {
    if (tab === 'ground') {
      renderSlots();
      renderTiles();
    }
    renderFooter();
  };
  app.on('history', follow);
  app.on('layer', follow);
  app.library.onChange(render);
  const { select } = app.tools;
  bindLibraryDrag(app, lists.object, {
    tile: '.asset-tile',
    id: (t) => t.dataset.asset!,
    picture: (id) => thumbnailUrl(app.library, id),
    start: (id) => { app.setTool('select'); select.startPlacing(id); },
    drop: (id, at) => app.dropAsset(id, at),
    stop: () => select.stopPlacing(),
    held: (id) => select.placeAsset === id,
  });
  render();
  return h('aside.panel.library', {},
    h('div.library-head', {},
      h('h2', {}, 'Library'),
      h('div.tabs', { role: 'tablist' }, ...tabButtons),
      h('label.search', {}, icon('search', 16), search),
      chips,
      answer,
    ),
    onMapLabel,
    slotsRow,
    swapHint,
    lists.ground,
    lists.object,
    lists.saved,
    h('div.library-foot', {}, h('div.foot-buttons', {}, addFolder, saved.add, h('button', { type: 'button', dataset: { action: 'art-packs' }, onclick: () => openPacksWindow(app) }, 'Art packs…')), footer),
  );
}
