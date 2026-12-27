import { updatePath } from '../../model/commands';
import { EDGES_RANGE, PATH_STYLES, PATH_STYLE_LABELS, styleOf, WIDTH_RANGE } from '../../model/pathStyles';
import type { MapPath, PathSettings, PathStyle } from '../../model/types';
import { h } from '../dom';
import { shownName } from '../libraryFilter';
import { deleteButton } from './pickedParts';
import { pickKeys, slider, squares, type Panel } from './fields';

/** Where path controls read from and write to: a selected path (with history) or the tool's settings for the next one. */
interface PathTarget {
  values: PathSettings;
  /** Records one change. */
  commit(patch: Partial<PathSettings>): void;
  /** Shows a slider value while it is being dragged. */
  preview(patch: Partial<PathSettings>): void;
  /** Undoes the preview, just before `commit`. */
  endPreview(): void;
}

/** A hand change makes the style whatever the four settings now match (usually Custom). */
const handChange = (values: PathSettings, patch: Partial<PathSettings>): Partial<PathSettings> =>
  ({ ...patch, style: styleOf({ ...values, ...patch }) });

function pathTarget(p: Panel, path: MapPath): PathTarget {
  const { app } = p;
  /** The path as it was when the preview began. */
  let original: MapPath | null = null;
  const swap = (to: MapPath) => {
    const i = app.doc.paths?.findIndex((p) => p.id === path.id) ?? -1;
    if (!app.doc.paths || i < 0) return;
    app.doc.paths[i] = to;
    app.refresh();
  };
  return {
    values: path,
    commit: (patch) => p.apply(updatePath(path.id, patch.style ? patch : handChange(path, patch))),
    // The renderer redraws a path whose object is new, so a preview swaps in a copy and never edits the path.
    preview: (patch) => {
      p.slideStart();
      original ??= app.doc.paths?.find((p) => p.id === path.id) ?? null;
      if (original) swap({ ...original, ...patch });
    },
    endPreview: () => {
      if (original) swap(original);
      original = null;
      p.slideEnd();
    },
  };
}

function newPathTarget(p: Panel): PathTarget {
  const { app } = p;
  const tool = app.tools.path;
  return {
    values: tool.settings,
    commit: (patch) => { tool.settings = { ...tool.settings, ...(patch.style ? patch : handChange(tool.settings, patch)) }; p.render(); },
    preview: (patch) => { p.slideStart(); tool.settings = { ...tool.settings, ...patch }; },
    endPreview: p.slideEnd,
  };
}

function pathControls(p: Panel, t: PathTarget): HTMLElement[] {
  const { app } = p;
  const v = t.values;
  const style = h('select', { dataset: { pathStyle: '' } },
    ...(Object.keys(PATH_STYLE_LABELS) as PathStyle[]).map((k) => h('option', { value: k }, PATH_STYLE_LABELS[k])));
  style.value = v.style;
  style.addEventListener('change', () => {
    const k = style.value as PathStyle;
    t.commit(k === 'custom' ? { style: k } : { ...PATH_STYLES[k] });
  });
  const grounds = app.library.list('ground').slice().sort((a, b) => a.name.localeCompare(b.name));
  const texture = h('select', { dataset: { pathTexture: '' } },
    ...(grounds.some((m) => m.id === v.texture) ? [] : [h('option', { value: v.texture }, 'Missing image')]),
    ...grounds.map((m) => h('option', { value: m.id }, shownName(m))));
  texture.value = v.texture;
  texture.addEventListener('change', () => { if (texture.value !== v.texture) t.commit({ texture: texture.value }); });
  const rangeSlider = (label: string, key: 'width' | 'edges', r: { min: number; max: number }, step: number, attr: string, fmt?: (x: number) => string) => {
    const start = v[key];
    const s = slider(label, start, r.min, r.max, step, (x) => t.preview({ [key]: x }), fmt, (x) => {
      t.endPreview();
      if (x !== start) t.commit({ [key]: x });
    });
    s.querySelector('input')!.setAttribute(attr, '');
    return s;
  };
  const bank = h('input', { type: 'checkbox', checked: v.bank, dataset: { pathBank: '' } });
  bank.addEventListener('change', () => t.commit({ bank: bank.checked }));
  return [
    h('label.field', {}, h('span', {}, 'Style'), style),
    h('label.field', {}, h('span', {}, 'Texture'), texture),
    rangeSlider('Width', 'width', WIDTH_RANGE, WIDTH_RANGE.step, 'data-path-width', squares),
    rangeSlider('Edges', 'edges', EDGES_RANGE, 0.05, 'data-path-edges'),
    h('label.field', {}, bank, h('span', {}, 'Bank'), h('span.hint', {}, 'darker edge')),
  ];
}

/** A picked road or river. */
export function pathSection(p: Panel, path: MapPath): HTMLElement {
  return h('section', {}, h('h2', {}, path.style === 'custom' ? 'Road or river' : PATH_STYLE_LABELS[path.style]), ...pathControls(p, pathTarget(p, path)),
    deleteButton(p, [path.id]),
    pickKeys(p, { turns: false, sized: false, many: false }));
}

/** The next road or river, with the Paths tool: hidden while any is selected. */
export function newPathSection(p: Panel): HTMLElement | null {
  const { app } = p;
  const pathIds = new Set((app.doc.paths ?? []).map((p) => p.id));
  if (app.selected().some((id) => pathIds.has(id))) return null;
  return h('section', {}, h('h2', {}, 'New road or river'), ...pathControls(p, newPathTarget(p)),
    h('p.hint', {}, 'Click to add points. Double-click or Enter to finish. Esc cancels.'));
}
