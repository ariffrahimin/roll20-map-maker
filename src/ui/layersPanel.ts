import type { App } from '../app';
import { newId } from '../editor/tools/tool';
import type { Command } from '../model/history';
import { addLayer, deleteLayer, moveLayer, moveToLayer, renameLayer, setLayerHidden, setLayerLocked } from '../model/layerCommands';
import { canAddPaintLayer, cleanLayerName, isBase, isFixedKind, layerById, layerContents, layerIndex, layerOfItem, layerSummary, newLayerName } from '../model/layers';
import { PATH_STYLE_LABELS } from '../model/pathStyles';
import { PRESET_LABELS } from '../model/scatterPresets';
import type { Layer } from '../model/types';
import { confirmDialog } from './dialogs';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { closeMenu, menuOpenFrom, showMenu, type MenuItem } from './menu';
import { thumbnailUrl } from './thumbnails';

export const MAX_PAINT_MESSAGE = 'A map can have at most 8 paint layers.';
/** Rows an open object layer lists before "Show N more". */
const FIRST_ITEMS = 5;
const KIND_ICON: Record<Layer['kind'], IconName> = { paint: 'paint', objects: 'objects', walls: 'walls', lights: 'lights', roofs: 'roofs' };

/** What is being dragged in the list: a layer row, or things from an object layer's contents. */
type Drag = { kind: 'layer'; id: string } | { kind: 'items'; ids: string[] };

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
      { id: 'move-layer-up', label: 'Move up', disabled: base || i >= doc.layers.length - 1, action: () => apply(moveLayer(layer.id, i + 1)) },
      { id: 'move-layer-down', label: 'Move down', disabled: base || i <= 1, action: () => apply(moveLayer(layer.id, i - 1)) },
      { id: 'delete-layer', label: 'Delete', separatorBefore: true, disabled: base || isFixedKind(layer.kind), action: () => void remove(layer) },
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

  function toggle(action: 'toggle-hidden' | 'toggle-locked', layer: Layer): HTMLButtonElement {
    const hide = action === 'toggle-hidden';
    const on = !!(hide ? layer.hidden : layer.locked);
    const label = hide ? (on ? 'Show layer' : 'Hide layer') : (on ? 'Unlock layer' : 'Lock layer');
    const b = h('button.icon-button.layer-toggle', {
      type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(on), dataset: { action },
      disabled: hide && isBase(app.doc, layer),
      onclick: (e: Event) => {
        e.stopPropagation();
        apply(hide ? setLayerHidden(layer.id, !on) : setLayerLocked(layer.id, !on));
        if (hide && layer.kind === 'paint') app.markGroundDirty();
      },
    }, icon(hide ? (on ? 'eye-off' : 'eye') : (on ? 'lock' : 'unlock'), 16));
    if (on) b.classList.add('on');
    return b;
  }

  function contents(layer: Layer): HTMLElement {
    const c = layerContents(app.doc, layer.id);
    const selected = new Set(app.selected());
    const rows: [string, HTMLElement][] = [
      ...c.objects.map((o): [string, HTMLElement] => {
        const meta = app.library.get(o.asset);
        return [o.id, h('span.item-label', {}, meta ? h('img', { src: thumbnailUrl(app.library, o.asset), alt: '' }) : h('span.item-missing'), meta ? meta.name : 'Missing image')];
      }),
      ...c.areas.map((a): [string, HTMLElement] => [a.id, h('span.item-label', {}, icon('scatter', 14), `Scatter: ${PRESET_LABELS[a.preset]}`)]),
      ...c.paths.map((p): [string, HTMLElement] => [p.id, h('span.item-label', {}, icon('paths', 14), `Path: ${PATH_STYLE_LABELS[p.style]}`)]),
    ];
    const shown = showAll.has(layer.id) ? rows : rows.slice(0, FIRST_ITEMS);
    const ul = h('ul.layer-contents', {}, ...shown.map(([id, label]) => {
      const li = h('li.layer-item', {
        dataset: { item: id }, draggable: true, title: label.textContent ?? '',
        onclick: (e: Event) => {
          e.stopPropagation();
          app.setTool('select');
          app.select([id]);
        },
        ondragstart: (e: DragEvent) => {
          e.stopPropagation();
          drag = { kind: 'items', ids: [id] };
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
        if (accepts(layer)) {
          e.preventDefault();
          li.classList.add('drop-target');
        }
      },
      ondragleave: () => li.classList.remove('drop-target'),
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        li.classList.remove('drop-target');
        drop(layer);
      },
    },
    h('div.layer-line', {}, expand, badge(layer),
      h('div.layer-text', {}, nameField(layer), h('span.layer-summary', {}, layerSummary(doc, layer))),
      toggle('toggle-hidden', layer), toggle('toggle-locked', layer), more),
    isOpen ? contents(layer) : null);
    if (selected) li.classList.add('selected');
    if (layer.hidden) li.classList.add('hidden-layer');
    return li;
  }

  /** Whether what is being dragged may land on this row. */
  function accepts(target: Layer): boolean {
    if (!drag) return false;
    if (drag.kind === 'layer') return drag.id !== target.id;
    return target.kind === 'objects';
  }

  function drop(target: Layer): void {
    const d = drag;
    drag = null;
    if (!d || !layerById(app.doc, target.id)) return;
    if (d.kind === 'layer') {
      if (d.id !== target.id && layerById(app.doc, d.id)) apply(moveLayer(d.id, layerIndex(app.doc, target.id)));
      return;
    }
    if (target.kind !== 'objects') return;
    const ids = d.ids.filter((id) => layerOfItem(app.doc, id)?.id !== target.id);
    if (ids.length) apply(moveToLayer(ids, target.id));
  }

  function render(force = false): void {
    if (renaming && !force) return;
    if (renaming && !layerById(app.doc, renaming)) renaming = null;
    list.replaceChildren(...[...app.doc.layers].reverse().map(row));
  }

  /** Selecting something on the map opens its layer, far enough to show it. */
  function revealSelection(): void {
    for (const id of app.selected()) {
      const layer = layerOfItem(app.doc, id);
      if (layer?.kind !== 'objects') continue;
      open.add(layer.id);
      const c = layerContents(app.doc, layer.id);
      const at = [...c.objects, ...c.areas, ...c.paths].findIndex((x) => x.id === id);
      if (at >= FIRST_ITEMS) showAll.add(layer.id);
    }
  }

  app.on('layer', () => {
    render();
    // A newly selected layer may sit outside the panel's scrolled view.
    list.querySelector('li.layer-row.selected')?.scrollIntoView?.({ block: 'nearest' });
  });
  app.on('history', () => render());
  app.on('doc', () => {
    open.clear();
    showAll.clear();
    renaming = null;
    render();
  });
  app.on('selection', () => {
    revealSelection();
    render();
  });
  app.library.onChange(() => render());
  render();
  return el;
}
