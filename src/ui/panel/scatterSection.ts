import { updateArea } from '../../model/commands';
import { SCATTER_BRUSH, breakApart, propsApart, type ScatterSettings } from '../../editor/tools/scatterTool';
import { DENSITY_RANGE, PRESETS, PRESET_LABELS, SIZE_RANGE } from '../../model/scatterPresets';
import type { ScatterArea, ScatterPick, ScatterPreset } from '../../model/types';
import { h } from '../dom';
import { matches, shownName } from '../libraryFilter';
import { thumbnailUrl } from '../thumbnails';
import { deleteButton } from './pickedParts';
import { brushKeys, pickKeys, slider, squares, turnRow, type Panel } from './fields';

/** Where scatter controls read from and write to: a selected area (with history) or the tool's settings for the next one. */
interface ScatterTarget {
  values: ScatterSettings;
  /** Records one change. */
  commit(patch: Partial<ScatterSettings>): void;
  /** Shows a slider value while it is being dragged. */
  preview(patch: Partial<ScatterSettings>): void;
  /** Undoes the preview, just before `commit`. */
  endPreview(): void;
}

function areaTarget(p: Panel, area: ScatterArea): ScatterTarget {
  const { app } = p;
  /** The area as it was when the preview began (the panel may have been drawn before a later change). */
  let original: ScatterArea | null = null;
  return {
    values: area,
    commit: (patch) => p.apply(updateArea(area.id, patch)),
    // The renderer re-places an area whose object is new, so a preview swaps in a copy and never edits the area.
    preview: (patch) => {
      p.slideStart();
      original ??= app.doc.scatter?.find((a) => a.id === area.id) ?? null;
      if (original) swapArea(p, area.id, { ...original, ...patch });
    },
    endPreview: () => {
      if (original) swapArea(p, area.id, original);
      original = null;
      p.slideEnd();
    },
  };
}

function swapArea(p: Panel, id: string, to: ScatterArea): void {
  const { app } = p;
  const areas = app.doc.scatter;
  const i = areas?.findIndex((a) => a.id === id) ?? -1;
  if (!areas || i < 0) return;
  areas[i] = to;
  app.refresh();
}

function newAreaTarget(p: Panel): ScatterTarget {
  const { app } = p;
  const tool = app.tools.scatter;
  return {
    values: tool.settings,
    commit: (patch) => { tool.settings = { ...tool.settings, ...patch }; p.render(); },
    preview: (patch) => { p.slideStart(); tool.settings = { ...tool.settings, ...patch }; },
    endPreview: p.slideEnd,
  };
}

function scatterControls(p: Panel, t: ScatterTarget): HTMLElement[] {
  const { app } = p;
  const v = t.values;
  const preset = h('select', { dataset: { scatterPreset: '' } },
    ...(Object.keys(PRESET_LABELS) as ScatterPreset[]).map((k) => h('option', { value: k }, PRESET_LABELS[k])));
  preset.value = v.preset;
  preset.addEventListener('change', () => {
    const k = preset.value as ScatterPreset;
    t.commit(k === 'custom' ? { preset: k } : { preset: k, picks: PRESETS[k].map((p) => ({ ...p })) });
  });
  const edit = (picks: ScatterPick[]) => t.commit({ preset: 'custom', picks });
  const all = app.library.list('object'), chosen = v.picks.flatMap(({ asset }) => all.find((m) => m.id === asset) ?? []);
  const rest = all.filter((m) => !chosen.includes(m)).sort((a, b) => shownName(a).localeCompare(shownName(b)));
  // The chosen ones come first, and show whatever is searched for.
  const rows = [...chosen, ...rest].map((m) => {
    const pick = v.picks.find((p) => p.asset === m.id);
    const box = h('input', { type: 'checkbox', checked: !!pick, dataset: { scatterPick: m.id } });
    box.addEventListener('change', () => edit(box.checked
      ? [...v.picks.map((p) => ({ ...p })), { asset: m.id, more: false }]
      : v.picks.filter((p) => p.asset !== m.id).map((p) => ({ ...p }))));
    const more = h('button', {
      type: 'button', className: pick?.more ? 'active' : '', disabled: !pick, title: 'More: about three times as common',
      dataset: { scatterMore: m.id },
      onclick: () => edit(v.picks.map((p) => (p.asset === m.id ? { ...p, more: !p.more } : { ...p }))),
    }, 'more');
    const row = h('label.scatter-pick-row', { title: shownName(m) }, box,
      h('img', { src: thumbnailUrl(app.library, m.id), alt: '', draggable: false }), h('span.pick-name', {}, shownName(m)), more);
    // A click on a row leaves the cursor in the search box.
    row.addEventListener('mousedown', (e) => { if (document.activeElement === search) e.preventDefault(); });
    return { m, row, chosen: !!pick };
  });
  const search = h('input', { type: 'search', value: p.search.text, placeholder: 'Search objects', 'aria-label': 'Search objects', dataset: { scatterSearch: '' } });
  const filter = () => { for (const r of rows) r.row.hidden = !r.chosen && !matches(r.m, p.search.text); };
  const find = (text: string) => { p.search.text = text; filter(); list.scrollTop = 0; };
  search.addEventListener('input', () => find(search.value));
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !search.value) return;
    e.preventDefault();
    e.stopPropagation();
    find(search.value = '');
  });
  const list = h('div.scatter-picks', {}, ...rows.map((r) => r.row));
  filter();
  const sizeSlider = (label: string, key: 'sizeMin' | 'sizeMax', attr: string) => {
    const start = v[key];
    const fit = (x: number) => (key === 'sizeMin' ? Math.min(x, v.sizeMax) : Math.max(x, v.sizeMin));
    const s = slider(label, start, SIZE_RANGE[0], SIZE_RANGE[1], 0.05, (x) => t.preview({ [key]: fit(x) }), (x) => `${Math.round(x * 100)}%`, (x) => {
      t.endPreview();
      if (fit(x) !== start) t.commit({ [key]: fit(x) });
    });
    const input = s.querySelector('input')!;
    input.setAttribute(attr, '');
    // The thumb and the label always show the value the area gets, even when nothing is recorded.
    const sync = () => {
      input.value = String(fit(Number(input.value)));
      s.querySelector('output')!.textContent = `${Math.round(Number(input.value) * 100)}%`;
    };
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    return s;
  };
  const density = slider('Density', v.density, DENSITY_RANGE[0], DENSITY_RANGE[1], 0.05, (x) => t.preview({ density: x }), undefined, (x) => {
    t.endPreview();
    if (x !== v.density) t.commit({ density: x });
  });
  density.querySelector('input')!.setAttribute('data-scatter-density', '');
  const brush = app.tools.scatter;
  const brushSlider = slider('Brush size', brush.brush, SCATTER_BRUSH.min, SCATTER_BRUSH.max, SCATTER_BRUSH.step, (x) => { p.slideStart(); brush.brush = x; }, squares, p.slideEnd);
  brushSlider.querySelector('input')!.setAttribute('data-scatter-brush', '');
  const controls: (HTMLElement | null)[] = [
    h('label.field', {}, h('span', {}, 'Preset'), preset),
    app.activeTool.id === 'scatter' ? brushSlider : null,
    density,
    sizeSlider('Smallest', 'sizeMin', 'data-scatter-size-min'),
    sizeSlider('Largest', 'sizeMax', 'data-scatter-size-max'),
    h('div.field.stacked', {}, h('span', {}, 'Objects'), search, list),
  ];
  return controls.filter((x): x is HTMLElement => !!x);
}

/** A picked scatter area. */
export function scatterSection(p: Panel, area: ScatterArea): HTMLElement {
  const { app } = p;
  return h('section', {}, h('h2', {}, 'Scatter area'), ...scatterControls(p, areaTarget(p, area)),
    turnRow(p),
    h('div.row', {},
      h('button', { type: 'button', dataset: { scatterReshuffle: '' }, onclick: () => p.apply(updateArea(area.id, { seed: crypto.getRandomValues(new Uint32Array(1))[0] })) }, 'Reshuffle'),
      h('button', { type: 'button', dataset: { scatterBreak: '' }, onclick: () => { const now = app.doc.scatter?.find((a) => a.id === area.id) ?? area; p.apply(breakApart(app.doc, now, propsApart(app.doc, now, app.library))); app.select([]); } }, 'Break apart'),
      deleteButton(p, [area.id])),
    pickKeys(p, { turns: true, sized: false, many: false }));
}

/** The next scatter area, with the Scatter tool: shown with no area selected (an object, wall or light may be). */
export function newScatterSection(p: Panel): HTMLElement | null {
  const { app } = p;
  const areaIds = new Set((app.doc.scatter ?? []).map((a) => a.id));
  if (app.selected().some((id) => areaIds.has(id))) return null;
  return h('section', {}, h('h2', {}, 'New scatter area'), ...scatterControls(p, newAreaTarget(p)),
    h('p.hint', {}, 'Drag to paint an area. Click an area to select it. Alt-drag cuts. Esc deselects.' + brushKeys(p)));
}
