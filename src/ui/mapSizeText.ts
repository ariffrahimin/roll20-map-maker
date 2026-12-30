import { PPG_OPTIONS, checkDimensions } from '../export/sizing';
import type { Counted } from '../model/mapSize';

/** "a", "a and b", "a, b and c". */
const listed = (parts: (string | number)[], word: 'and' | 'or') =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${word} ${parts[parts.length - 1]}`;

/** What a size change does to each side, in words. Positive numbers are squares added, negative ones squares cut. */
export function sidesText(s: { left: number; top: number; right: number; bottom: number }): string {
  const sentence = (verb: string, sides: [number, string][]) => {
    const parts = sides.filter(([n]) => n > 0);
    if (!parts.length) return [];
    const [[n, where], ...rest] = parts;
    return [`${n} ${n === 1 ? 'square' : 'squares'} ${verb} ${where}${rest.map(([m, at]) => `, ${m} ${at}`).join('')}.`];
  };
  const said = [
    ...sentence('added', [[s.left, 'on the left'], [s.top, 'at the top'], [s.right, 'on the right'], [s.bottom, 'at the bottom']]),
    ...sentence('cut', [[-s.left, 'from the left'], [-s.top, 'from the top'], [-s.right, 'from the right'], [-s.bottom, 'from the bottom']]),
  ];
  return said.join(' ') || 'The size stays as it is.';
}

/** One and several of each thing counted, in the order they are named. */
const NAMES: [keyof Counted, string, string][] = [
  ['objects', 'object', 'objects'],
  ['lights', 'light', 'lights'],
  ['rooms', 'room', 'rooms'],
  ['walls', 'wall', 'walls'],
  ['paths', 'road or river', 'roads and rivers'],
  ['areas', 'Scatter area', 'Scatter areas'],
  ['names', 'name', 'names'],
  ['notes', 'note', 'notes'],
];

const counted = (c: Counted) => listed(NAMES.filter(([k]) => c[k]).map(([k, one, several]) => `${c[k]} ${c[k] === 1 ? one : several}`), 'and');

/** What a size change takes away and what it cuts through; '' when nothing is lost. */
export function lossText(l: { gone: Counted; cut: Counted }): string {
  const sentence = (verb: string, c: Counted) => (counted(c) ? [`${verb} ${counted(c)}.`] : []);
  return [...sentence('Cuts off', l.gone), ...sentence('Cuts through', l.cut)].join(' ');
}

/** The same for one floor of a building, by its name. */
export function floorLossText(floor: string, l: { gone: Counted; cut: Counted }): string {
  const said = [[l.gone, 'gone'], [l.cut, 'cut through']].flatMap(([c, how]) => (counted(c as Counted) ? [`${counted(c as Counted)} will be ${how}`] : []));
  return said.length ? `On ${floor}: ${said.join(', ')}.` : '';
}

/** Which export sizes don't suit a map this large; '' when all of them do. */
export function sizeNote(width: number, height: number): string {
  const issue = (ppg: number) => checkDimensions({ width: width * ppg, height: height * ppg })[0]?.kind;
  const fine = PPG_OPTIONS.filter((p) => !issue(p));
  const shrunk = PPG_OPTIONS.filter((p) => issue(p) === 'side-over-roll20-limit');
  const tooLarge = PPG_OPTIONS.filter((p) => issue(p) === 'side-over-canvas-limit');
  if (fine.length === PPG_OPTIONS.length) return '';
  const problem = tooLarge.length
    ? `At ${listed(tooLarge, 'or')} pixels per square this map is too large to export${shrunk.length ? `, and at ${listed(shrunk, 'or')} Roll20 would shrink it` : ''}.`
    : `Roll20 would shrink this map at ${listed(shrunk, 'or')} pixels per square.`;
  const advice = fine.length > 1 ? ' Smaller sizes are fine.' : fine.length ? ` ${fine[0]} is fine.` : '';
  return problem + advice;
}
