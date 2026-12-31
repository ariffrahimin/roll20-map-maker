import type { App } from '../../app';
import type { Command } from '../../model/history';
import { ROOF_LABELS, ROOF_MATERIALS } from '../../model/roofs';
import { namesOf, notesOf } from '../../model/texts';
import type { WallStyle, WallThickness } from '../../model/types';
import type { TurnWay } from '../../model/placement';
import { WALL_STYLE_LABELS, WALL_THICKNESS_LABELS, type WallLook } from '../../model/wallLook';
import type { ActionId } from '../../editor/keymap';
import { h } from '../dom';
import { shownName } from '../libraryFilter';

/** What every section gets from the panel. */
export interface Panel {
  app: App;
  /** Does one step and draws the panel anew. */
  apply(c: Command): void;
  render(): void;
  /** The panel is being drawn anew: a field that goes is not one the GM leaves. */
  readonly drawing: boolean;
  /** A slider is held: a library change waits for its end before the panel is drawn anew. */
  slideStart(): void;
  slideEnd(): void;
  /** The keys these actions have now, leaving out those without one. */
  hints(...ids: ActionId[]): string[];
  /** What is searched for in Scatter's list. Another tool or pick clears it. */
  search: { text: string };
}

/** The value they all have, or 'mixed'. Numbers are the same within a millionth. */
export function shared<T, V>(items: readonly T[], of: (item: T) => V): V | 'mixed' {
  const [first, ...others] = items.map(of);
  const same = (v: V) => (typeof v === 'number' && typeof first === 'number' ? Math.abs(v - first) <= 1e-6 : v === first);
  return others.every(same) ? first : 'mixed';
}

export const percent = (v: number): string => `${Math.round(v * 100)}%`;
export const squares = (n: number): string => (n === 1 ? '1 square' : `${n} squares`);

/** A range input. `onchange` runs on every move; `oncommit`, if given, runs once when the user lets go. With `mixed`, its number says so until it is moved. */
export function slider(label: string, value: number, min: number, max: number, step: number, onchange: (v: number) => void, fmt = percent, oncommit?: (v: number) => void, mixed = false) {
  const out = h('output', {}, mixed ? 'Mixed' : fmt(value));
  const input = h('input', { type: 'range', min, max, step, value: String(value) });
  input.addEventListener('input', () => {
    out.textContent = fmt(Number(input.value));
    onchange(Number(input.value));
  });
  if (oncommit) input.addEventListener('change', () => oncommit(Number(input.value)));
  return h('label.field', {}, h('span', {}, label), input, out);
}

/** A box for a number; `key` becomes its data attribute. Left empty or without a number in it, it shows again what it had. */
export function numberInput(key: string, label: string, value: number | 'mixed', min: number, max: number, step: number, onchange: (v: number) => void) {
  const shown = value === 'mixed' ? '' : String(Math.round(value * 100) / 100);
  const input = h('input', { type: 'number', min, max, step, value: shown, placeholder: value === 'mixed' ? 'Mixed' : '', dataset: { [key]: '' } });
  input.addEventListener('change', () => {
    const v = input.value.trim() === '' ? NaN : Number(input.value);
    // For things that differ, 0 where 0 can't be is no number to give them all.
    if (Number.isFinite(v) && !(value === 'mixed' && v === 0 && min > 0)) onchange(Math.min(max, Math.max(min, v)));
    else input.value = shown;
  });
  return h('label.field', {}, h('span', {}, label), input);
}

/** A list showing what things have now, also when that is none of `options`, and "Mixed" when they differ. */
export function choice(key: string, now: string, options: HTMLOptionElement[], pick: (v: string) => void): HTMLSelectElement {
  const known = options.some((o) => o.value === now);
  const select = h('select', { dataset: { [key]: '' } }, known ? null : h('option', { value: now, disabled: true }, now === 'mixed' ? 'Mixed' : now ? 'Missing image' : 'Not showing'), ...options);
  select.value = now;
  select.addEventListener('change', () => pick(select.value));
  return select;
}

/** A tick box right before its words; `key` becomes its data attribute. */
export function tickBox(key: string, label: string, on: boolean, change: (on: boolean) => void): HTMLElement {
  const box = h('input', { type: 'checkbox', checked: on, dataset: { [key]: '' } });
  box.addEventListener('change', () => change(box.checked));
  return h('label.field.check', {}, box, h('span', {}, label));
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

/** A choice of two in a window, side by side; `data` marks its row. */
export function two<T extends string>(data: Record<string, string>, label: string, options: readonly [T, string][], initial: T, onChange?: () => void): { row: HTMLElement; value: () => T } {
  let now = initial;
  const mark = () => buttons.forEach((b, i) => {
    b.classList.toggle('active', options[i][0] === now);
    b.setAttribute('aria-pressed', String(options[i][0] === now));
  });
  const buttons = options.map(([value, text]) => h('button', { type: 'button', dataset: { value }, onclick: () => { now = value; mark(); onChange?.(); } }, text));
  mark();
  return { row: h('div.field', { dataset: data }, h('span', {}, label), h('div.segmented', { role: 'group', ariaLabel: label }, ...buttons)), value: () => now };
}

/** "Which floors": all of a house's, or only the one that is open. */
export const whichFloors = (count: number, all: boolean, onChange?: () => void) =>
  two({ floors: '' }, 'Which floors', [['all', `All ${count} floors`], ['one', 'Only this one']], all ? 'all' : 'one', onChange);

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
export const groundOptions = (app: App) => app.library.list('ground').slice().sort((a, b) => a.name.localeCompare(b.name)).map((m) => h('option', { value: m.id }, shownName(m)));
export const roofOptions = () => [h('option', { value: '' }, 'None'), ...ROOF_MATERIALS.map((m) => h('option', { value: m }, ROOF_LABELS[m]))];

/** Turn left, Turn right and Mirror, which do what their keys do, or null when that is nothing: one light or road alone has nothing to turn about. */
export function turnRow(p: Panel, turn = (way: TurnWay): void => void p.app.tools.select.turn(way)): HTMLElement | null {
  const { app } = p, { setDown, placeAsset } = app.tools.select;
  const ids = new Set(app.selected()), among = (list: { id: string }[]) => list.filter((x) => ids.has(x.id)).length, { doc } = app;
  const loose = among(doc.lights) + among(doc.paths ?? []) + among(namesOf(doc)) + among(notesOf(doc));
  const block = !!setDown || !!placeAsset || among(doc.objects) + among(doc.walls) + among(doc.scatter ?? []) > 0 || loose > 1;
  // One name alone turns too; letters have no mirror.
  if (!block && !among(namesOf(doc))) return null;
  const ways: [TurnWay, string, ActionId][] = [['left', 'Turn left', 'rotate-back'], ['right', 'Turn right', 'rotate'], ...(block ? [['mirror', 'Mirror', 'flip'] as [TurnWay, string, ActionId]] : [])];
  return h('div.turn-row', {}, ...ways.map(([way, label, key]) => h('button', {
    type: 'button', dataset: { turn: way }, title: app.keys.title(label, key), onclick: () => turn(way),
  }, label)));
}

/** The last line for what is picked: the keys that work on it. */
export function pickKeys(p: Panel, { turns, sized, many, mirrors = turns }: { turns: boolean; sized: boolean; many: boolean; mirrors?: boolean }): HTMLElement | null {
  const it = many ? 'them' : 'it', its = many ? 'their size' : 'its size';
  const parts: ([string, string, string, ...ActionId[]] | false)[] = [
    turns && [`turns ${it}`, `turn ${it}`, ' and ', 'rotate', 'rotate-back'], sized && [`changes ${its}`, `change ${its}`, ' and ', 'smaller', 'bigger'],
    mirrors && [`mirrors ${it}`, '', '', 'flip'], [`removes ${it}`, '', '', 'delete'],
  ];
  const said = parts.flatMap((part) => {
    if (!part) return [];
    const [one, two, between, ...ids] = part, by = p.hints(...ids);
    return by.length ? [`${by.join(between)} ${by.length > 1 ? two : one}`] : [];
  });
  return said.length ? h('p.hint', { dataset: { pickKeys: '' } }, `${said.join(', ')}.`) : null;
}
