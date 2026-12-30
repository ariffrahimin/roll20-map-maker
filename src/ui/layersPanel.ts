import type { App } from '../app';
import { isOpeningId } from '../model/openings';
import { newId } from '../editor/tools/tool';
import type { Command } from '../model/history';
import { addLayer, deleteLayer, moveLayer, moveToLayer, renameLayer, setLayerGm } from '../model/layerCommands';
import { canAddPaintLayer, cleanLayerName, isBase, isFixedKind, layerById, layerContents, layerIndex, layerListing, layerOfItem, layerSummary, newLayerName } from '../model/layers';
import { pathName } from '../model/pathStyles';
import { PRESET_LABELS } from '../model/scatterPresets';
import { rowSummary, textRow, type TextKind, type TextRow } from '../model/texts';
import type { Layer } from '../model/types';
import { confirmDialog } from './dialogs';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { pictureName } from './libraryFilter';
import { closeMenu, menuOpenFrom, showMenu, type MenuItem } from './menu';
import { switchLayer } from './switchLayer';
import { thumbnailUrl } from './thumbnails';

export const MAX_PAINT_MESSAGE = 'A map can have at most 8 paint layers.';
/** Rows an open object layer lists before "Show N more". */
const FIRST_ITEMS = 5;
const KIND_ICON: Record<Layer['kind'], IconName> = { paint: 'paint', objects: 'objects', walls: 'walls', lights: 'lights', roofs: 'roofs' };

/** Where the line or frame of a drop goes on the row under the pointer. */
const MARK = { above: 'drop-above', below: 'drop-below', on: 'drop-on' } as const;

/** What is being dragged in the list: a layer row, or things from an object layer's contents. */
type Drag = { kind: 'layer'; id: string } | { kind: 'items'; ids: string[] };

/** Why a layer can't be moved or deleted. */
const STAYS = 'The base layer stays at the bottom', EVERY_MAP = 'Every map has this layer';

/** The Layers panel: one row per layer, top of the list = top of the map. */
export function buildLayersPanel(app: App): HTMLElement {
  const list = h('ol.layer-list', { 'aria-label': 'Layers' });
  const add = h('button.icon-button', { type: 'button', title: 'Add layer', 'aria-label': 'Add layer', dataset: { action: 'add-layer' } }, icon('plus', 18));
  const el = h('section.layers-panel', {}, h('div.layers-head', {}, h('h2', {}, 'Layers'), add), list);

  /** Object layers whose contents are listed, and those listing every item. */
  const open = new Set<string>();
  const showAll = new Set<string>();
  /** The layer whose name is being edited; the list waits to redraw until it is done. */
  let renaming: string | null = null;
  let drag: Drag | null = null;
  /** A row of the list is being picked by a click in it, so the list is where the GM wants it. */
  let clicked = false;

  const apply = (c: Command) => {
    app.history.apply(c);
    app.refresh();
  };

  add.addEventListener('click', () => {
    if (menuOpenFrom(add)) return closeMenu();
    const r = add.getBoundingClientRect();
    const paintOk = canAddPaintLayer(app.doc);
    showMenu({ x: r.left, y: r.bottom + 4 }, [
      { id: 'add-paint-layer', label: 'Paint layer', disabled: !paintOk, title: paintOk ? undefined : MAX_PAINT_MESSAGE, action: () => addNew('paint') },
      { id: 'add-object-layer', label: 'Object layer', action: () => addNew('objects') },
    ], add);
  });

  /** A new layer directly above the selected one, selected. */
  function addNew(kind: 'paint' | 'objects'): void {
    if (kind === 'paint' && !canAddPaintLayer(app.doc)) return app.notify(MAX_PAINT_MESSAGE);
    const id = newId();
    apply(addLayer({ id, kind, name: newLayerName(app.doc, kind) }, Math.max(1, layerIndex(app.doc, app.layerId) + 1)));
    app.selectLayer(id);
  }

  async function remove(layer: Layer): Promise<void> {
    const n = thingsOn(layer);
    if (n > 0 && !(await confirmDialog(`Delete ${layer.name}?`, layer.kind === 'paint'
      ? 'This deletes the layer and its painting. You can undo this.'
      : `This deletes the layer and the ${n} ${n === 1 ? 'thing' : 'things'} on it. You can undo this.`, 'Delete layer'))) return;
    if (!layerById(app.doc, layer.id)) return;
    apply(deleteLayer(layer.id));
    app.markGroundDirty();
  }

  /** How many things a delete would take with it (for a paint layer: its textures). */
  function thingsOn(layer: Layer): number {
    if (layer.kind === 'paint') return layer.ground?.slots.filter((s) => s !== null).length ?? 0;
    const c = layerContents(app.doc, layer.id);
    return c.objects.length + c.areas.length + c.paths.length;
  }

  function menuFor(layer: Layer, anchor: HTMLElement): void {
    if (menuOpenFrom(anchor)) return closeMenu();
    const doc = app.doc, i = layerIndex(doc, layer.id), base = isBase(doc, layer);
    const items: MenuItem[] = [
      { id: 'rename-layer', label: 'Rename', action: () => startRename(layer.id) },
      { id: 'move-layer-up', label: 'Move up', disabled: base || i >= doc.layers.length - 1, title: base ? STAYS : i >= doc.layers.length - 1 ? 'It is on top already' : undefined, action: () => apply(moveLayer(layer.id, i + 1)) },
      { id: 'move-layer-down', label: 'Move down', disabled: base || i <= 1, title: base ? STAYS : i <= 1 ? "It can't go below the base layer" : undefined, action: () => apply(moveLayer(layer.id, i - 1)) },
      ...(layer.kind === 'objects' ? [{
        id: 'layer-gm', label: 'Only for the GM', separatorBefore: true, checked: !!layer.gm, title: 'What is on it stays out of what players get',
        action: () => apply(setLayerGm(layer.id, !layer.gm)),
      }] : []),
      { id: 'delete-layer', label: 'Delete', separatorBefore: true, disabled: base || isFixedKind(layer.kind), title: base || isFixedKind(layer.kind) ? EVERY_MAP : undefined, action: () => void remove(layer) },
    ];
    const r = anchor.getBoundingClientRect();
    showMenu({ x: r.left, y: r.bottom + 4 }, items, anchor);
  }

  function startRename(id: string): void {
    renaming = id;
    render(true);
  }

  function nameField(layer: Layer): HTMLElement {
    if (renaming !== layer.id) {
      return h('span.layer-name', { title: layer.name, ondblclick: (e: Event) => { e.stopPropagation(); startRename(layer.id); } }, layer.name);
    }
    const input = h('input.layer-name-input', { type: 'text', value: layer.name, 'aria-label': 'Layer name', maxLength: 200 });
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      renaming = null;
      const name = commit ? cleanLayerName(input.value) : null;
      if (name && name !== layer.name && layerById(app.doc, layer.id)) apply(renameLayer(layer.id, name));
      render();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
    queueMicrotask(() => { input.focus(); input.select(); });
    return input;
  }

  function badge(layer: Layer): HTMLElement {
    if (layer.kind === 'paint') {
      const first = layer.ground?.slots.find((s) => s !== null);
      return h('span.layer-badge.swatch', { 'aria-hidden': 'true' }, first ? h('img', { src: thumbnailUrl(app.library, first), alt: '' }) : null);
    }
    return h('span.layer-badge', { 'aria-hidden': 'true' }, icon(KIND_ICON[layer.kind], 16));
  }

  function toggle(action: 'toggle-hidden' | 'toggle-locked', layer: Layer | TextRow, what = 'layer'): HTMLButtonElement {
    const hide = action === 'toggle-hidden';
    const on = !!(hide ? layer.hidden : layer.locked);
    const label = `${hide ? (on ? 'Show' : 'Hide') : (on ? 'Unlock' : 'Lock')} ${what}`;
    const b = h('button.icon-button.layer-toggle', {
      type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(on), dataset: { action },
      disabled: hide && 'kind' in layer && isBase(app.doc, layer),
      onclick: (e: Event) => {
        e.stopPropagation();
        switchLayer(app, layer, hide ? 'hidden' : 'locked', !on);
      },
    }, icon(hide ? (on ? 'eye-off' : 'eye') : (on ? 'lock' : 'unlock'), 16));
    if (on) b.classList.add('on');
    return b;
  }

  function contents(layer: Layer): HTMLElement {
    const c = layerListing(app.doc, layer.id);
    const selected = new Set(app.selected());
    const rows: [string, HTMLElement][] = [
      ...c.objects.map((o): [string, HTMLElement] => {
        const meta = app.library.get(o.asset);
        return [o.id, h('span.item-label', {}, meta ? h('img', { src: thumbnailUrl(app.library, o.asset), alt: '' }) : h('span.item-missing'), pictureName(app.library, o.asset))];
      }),
      ...c.areas.map((a): [string, HTMLElement] => [a.id, h('span.item-label', {}, icon('scatter', 14), `Scatter: ${PRESET_LABELS[a.preset]}`)]),
      ...c.paths.map((p): [string, HTMLElement] => [p.id, h('span.item-label', {}, icon('paths', 14), pathName(p))]),
    ];
    const shown = showAll.has(layer.id) ? rows : rows.slice(0, FIRST_ITEMS);
    const ul = h('ul.layer-contents', {}, ...shown.map(([id, label]) => {
      const li = h('li.layer-item', {
        dataset: { item: id }, draggable: true, title: label.textContent ?? '',
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          clicked = true;
          app.setTool('select');
          // As on the map: a door or window that is picked makes way.
          const now = app.selected().filter((x) => !isOpeningId(x));
          app.select(!e.shiftKey ? [id] : now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
          clicked = false;
        },
        ondragstart: (e: DragEvent) => {
          e.stopPropagation();
          drag = { kind: 'items', ids: app.selected().includes(id) ? [...app.selected()] : [id] };
          e.dataTransfer?.setData('text/plain', id);
        },
        ondragend: () => void (drag = null),
      }, label);
      if (selected.has(id)) li.classList.add('selected');
      return li;
    }));
    if (shown.length < rows.length) {
      ul.append(h('li', {}, h('button.show-more', { type: 'button', onclick: (e: Event) => { e.stopPropagation(); showAll.add(layer.id); render(); } }, `Show ${rows.length - shown.length} more`)));
    }
    return ul;
  }

  function row(layer: Layer): HTMLLIElement {
    const doc = app.doc, base = isBase(doc, layer), selected = app.layerId === layer.id;
    const isOpen = layer.kind === 'objects' && open.has(layer.id);
    const expand = layer.kind === 'objects'
      ? h('button.icon-button.layer-expand', {
        type: 'button', title: isOpen ? 'Hide contents' : 'Show contents', 'aria-label': isOpen ? 'Hide contents' : 'Show contents', 'aria-expanded': String(isOpen), dataset: { action: 'expand' },
        onclick: (e: Event) => { e.stopPropagation(); if (isOpen) open.delete(layer.id); else open.add(layer.id); render(); },
      }, icon(isOpen ? 'chevron-down' : 'chevron-right', 14))
      : h('span.layer-expand-space', { 'aria-hidden': 'true' });
    const more = h('button.icon-button', { type: 'button', title: 'Layer options', 'aria-label': 'Layer options', dataset: { action: 'layer-menu' } }, icon('more', 16));
    more.addEventListener('click', (e) => { e.stopPropagation(); menuFor(layer, more); });
    const li = h('li.layer-row', {
      dataset: { layer: layer.id }, 'aria-selected': String(selected), draggable: !base,
      onclick: () => app.selectLayer(layer.id),
      ondragstart: (e: DragEvent) => {
        if (base) return e.preventDefault();
        drag = { kind: 'layer', id: layer.id };
        e.dataTransfer?.setData('text/plain', layer.id);
      },
      ondragend: () => void (drag = null),
      ondragover: (e: DragEvent) => {
        const c = landing(layer);
        if (!c) return;
        e.preventDefault();
        li.classList.add(MARK[c.at]);
      },
      ondragleave: () => li.classList.remove(...Object.values(MARK)),
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        li.classList.remove(...Object.values(MARK));
        const c = landing(layer);
        drag = null;
        if (c) apply(c.command);
      },
    },
    h('div.layer-line', {}, expand, badge(layer),
      h('div.layer-text', {}, nameField(layer), h('span.layer-summary', {}, layerSummary(doc, layer))),
      toggle('toggle-hidden', layer), toggle('toggle-locked', layer), more),
    isOpen ? contents(layer) : null);
    if (selected) li.classList.add('selected');
    if (layer.hidden) li.classList.add('hidden-layer');
    if (layer.kind === 'objects' && layer.gm) li.classList.add('gm-layer');
    return li;
  }

  /** All names or all notes: always on top, so nothing can be dropped there. Without any there is no row, unless it would be missed: nothing could be written. */
  function textsRow(kind: TextKind): HTMLLIElement | null {
    const row = textRow(app.doc, kind);
    if (!app.doc[kind]?.items.length && !row.hidden && !row.locked) return null;
    const li = h('li.layer-row', {
      dataset: { layer: row.id }, title: `Write ${kind}`,
      onclick: () => {
        app.tools.text.kind = kind === 'names' ? 'name' : 'note';
        app.select([]);
        app.setTool('text');
      },
    }, h('div.layer-line', {}, h('span.layer-expand-space', { 'aria-hidden': 'true' }),
      h('span.layer-badge', { 'aria-hidden': 'true' }, icon(kind === 'names' ? 'text' : 'note', 16)),
      h('div.layer-text', {}, h('span.layer-name', {}, row.name), h('span.layer-summary', {}, rowSummary(app.doc, kind))),
      toggle('toggle-hidden', row, kind), toggle('toggle-locked', row, kind), h('span.layer-menu-space', { 'aria-hidden': 'true' })));
    if (row.hidden) li.classList.add('hidden-layer');
    if (kind === 'notes') li.classList.add('gm-layer');
    return li;
  }

  /** What letting go of the drag on this row does, and where the row shows it; null when it would change nothing. */
  function landing(target: Layer): { at: keyof typeof MARK; command: Command } | null {
    const doc = app.doc, d = drag;
    if (!d || !layerById(doc, target.id)) return null;
    if (d.kind === 'items') {
      const ids = target.kind === 'objects' ? d.ids.filter((id) => { const on = layerOfItem(doc, id); return on?.kind === 'objects' && on.id !== target.id; }) : [];
      return ids.length ? { at: 'on', command: moveToLayer(ids, target.id) } : null;
    }
    // Nothing goes below the base layer: on its row, a layer lands just above it.
    const from = layerIndex(doc, d.id), to = Math.max(1, layerIndex(doc, target.id));
    if (from < 1 || from === to) return null;
    return { at: to > from || isBase(doc, target) ? 'above' : 'below', command: moveLayer(d.id, to) };
  }

  function render(force = false): void {
    if (renaming && !force) return;
    if (renaming && !layerById(app.doc, renaming)) renaming = null;
    list.replaceChildren(...[textsRow('notes'), textsRow('names')].filter((x) => x !== null), ...[...app.doc.layers].reverse().map(row));
  }

  /** A layer whose contents are open lists far enough to show what is picked. */
  function listPicked(): void {
    for (const id of app.selected()) {
      const layer = layerOfItem(app.doc, id);
      if (!layer || !open.has(layer.id) || showAll.has(layer.id)) continue;
      const c = layerListing(app.doc, layer.id);
      if ([...c.objects, ...c.areas, ...c.paths].findIndex((x) => x.id === id) >= FIRST_ITEMS) showAll.add(layer.id);
    }
  }

  /** Scrolls the list, and nothing round it, just far enough to show a row. */
  function show(el: Element | null | undefined): void {
    if (!el || clicked) return;
    const r = el.getBoundingClientRect(), l = list.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop += r.top - l.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }
  const layerLine = () => list.querySelector('li.layer-row.selected > .layer-line');

  app.on('layer', () => {
    render();
    // A newly selected layer may sit outside the part of the list that shows.
    show(layerLine());
  });
  app.on('history', () => render());
  app.on('doc', () => {
    open.clear();
    showAll.clear();
    renaming = null;
    render();
  });
  app.on('selection', () => {
    listPicked();
    render();
    const ids = app.selected();
    // What was picked last, when it is in the list.
    if (ids.length) show(list.querySelector(`li.layer-item[data-item="${CSS.escape(ids[ids.length - 1])}"]`) ?? list.querySelector('li.layer-item.selected') ?? layerLine());
  });
  app.library.onChange(() => render());
  render();
  return el;
}
