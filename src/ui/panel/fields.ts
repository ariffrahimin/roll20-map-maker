import type { App } from '../../app';
import type { Command } from '../../model/history';
import { ROOF_LABELS, ROOF_MATERIALS } from '../../model/roofs';
import type { WallStyle, WallThickness } from '../../model/types';
import type { TurnWay } from '../../model/placement';
import { WALL_STYLE_LABELS, WALL_THICKNESS_LABELS, type WallLook } from '../../model/wallLook';
import type { ActionId } from '../../editor/keymap';
import { h } from '../dom';

/** What every section gets from the panel. */
export interface Panel {
  app: App;
  /** Does one step and draws the panel anew. */
  apply(c: Command): void;
  render(): void;
  /** A slider is held: a library change waits for its end before the panel is drawn anew. */
  slideStart(): void;
  slideEnd(): void;
  /** The keys these actions have now, leaving out those without one. */
  hints(...ids: ActionId[]): string[];
}

/** A range input. `onchange` runs on every move; `oncommit`, if given, runs once when the user lets go. */
export function slider(label: string, value: number, min: number, max: number, step: number, onchange: (v: number) => void, fmt = (v: number) => v.toFixed(2), oncommit?: (v: number) => void) {
  const out = h('output', {}, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value: String(value) });
  input.addEventListener('input', () => {
    out.textContent = fmt(Number(input.value));
    onchange(Number(input.value));
  });
  if (oncommit) input.addEventListener('change', () => oncommit(Number(input.value)));
  return h('label.field', {}, h('span', {}, label), input, out);
}

export function numberInput(label: string, value: number, min: number, max: number, step: number, onchange: (v: number) => void) {
  const input = h('input', { type: 'number', min, max, step, value: String(Math.round(value * 100) / 100) });
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (Number.isFinite(v)) onchange(Math.min(max, Math.max(min, v)));
  });
  return h('label.field', {}, h('span', {}, label), input);
}

/** A sentence for the end of a hint: which keys change the brush. Empty when none do. */
export const brushKeys = (p: Panel): string => {
  const by = p.hints('smaller', 'bigger');
  return by.length ? ` ${by.join(' and ')} ${by.length > 1 ? 'change' : 'changes'} the brush.` : '';
};

/** A row of buttons, one active; `key` becomes the data attribute (e.g. paintMode → data-paint-mode). */
export function segmented<T extends string>(p: Panel, key: string, options: [T, string][], current: T | undefined, pick: (v: T) => void): HTMLElement {
  return h('div.segmented', {}, ...options.map(([v, label]) => h('button', {
    type: 'button', className: current === v ? 'active' : '', dataset: { [key]: v },
    onclick: () => { pick(v); p.render(); },
  }, label)));
}

/** Style and thickness rows for walls: a tool's look for new walls, or the selected walls'. What `current` leaves out has no button lit. */
export function wallLookRows(p: Panel, current: Partial<WallLook>, pick: (patch: Partial<WallLook>) => void): HTMLElement[] {
  const styles = (['masonry', 'rough', 'wood', 'battlement', 'plain'] as WallStyle[]).map((v): [WallStyle, string] => [v, WALL_STYLE_LABELS[v]]);
  const sizes = (['thin', 'standard', 'thick'] as WallThickness[]).map((v): [WallThickness, string] => [v, WALL_THICKNESS_LABELS[v]]);
  const styleRow = segmented<WallStyle>(p, 'wallStyle', styles, current.style, (v) => pick({ style: v }));
  const sizeRow = segmented<WallThickness>(p, 'wallThickness', sizes, current.thickness, (v) => pick({ thickness: v }));
  styleRow.classList.add('cols-2');
  sizeRow.classList.add('cols-3');
  return [
    h('div.field.stacked', {}, h('span', {}, 'Style'), styleRow),
    h('div.field.stacked', {}, h('span', {}, 'Thickness'), sizeRow),
  ];
}

/** The ground textures by name, as choices. */
export const groundOptions = (app: App) => app.library.list('ground').slice().sort((a, b) => a.name.localeCompare(b.name)).map((m) => h('option', { value: m.id }, m.name));
export const roofOptions = () => [h('option', { value: '' }, 'None'), ...ROOF_MATERIALS.map((m) => h('option', { value: m }, ROOF_LABELS[m]))];

/** Turn left, Turn right and Mirror, which do what their keys do, or null when that is nothing: one light or road alone has nothing to turn about. */
export function turnRow(p: Panel): HTMLElement | null {
  const { app } = p;
  const ids = new Set(app.selected()), among = (list: { id: string }[]) => list.filter((x) => ids.has(x.id)).length, { doc } = app;
  if (!app.tools.select.setDown && !app.tools.select.placeAsset && !among(doc.objects) && !among(doc.walls) && among(doc.lights) + among(doc.paths ?? []) < 2) return null;
  const ways: [TurnWay, string, ActionId][] = [['left', 'Turn left', 'rotate-back'], ['right', 'Turn right', 'rotate'], ['mirror', 'Mirror', 'flip']];
  return h('div.turn-row', {}, ...ways.map(([way, label, key]) => h('button', {
    type: 'button', dataset: { turn: way }, title: app.keys.title(label, key), onclick: () => app.tools.select.turn(way),
  }, label)));
}
