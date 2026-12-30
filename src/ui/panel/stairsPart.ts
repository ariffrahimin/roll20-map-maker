import type { FloorWay } from '../../model/floors';
import { matching, waysOf } from '../../model/stairs';
import type { PlacedObject } from '../../model/types';
import { h } from '../dom';
import type { Panel } from './fields';

/** Where picked stairs lead, each way with its button; null for anything else. */
export function stairsPart(p: Panel, o: PlacedObject): HTMLElement | null {
  const { app } = p, one = o.asset === 'starter:trapdoor', ways = waysOf(o.asset);
  if (!ways.length) return null;
  const button = (action: string, way: FloorWay, label: string, onclick: () => void) => h('button', { type: 'button', dataset: { stairs: action, way }, onclick }, label);
  const line = (before: string, name: string, after: string, ...buttons: HTMLElement[]) => h('div.stairs-way', {}, h('p', {}, before, h('b', {}, name), after), ...buttons);
  return h('div.stairs-part', {}, ...ways.map((way) => {
    const there = app.stairs.floor(way);
    if (!there) return button('add', way, `Add a floor ${way}`, () => app.stairs.add(o.id, way));
    if (!there.doc) return line(one ? 'It leads to ' : 'They lead to ', there.name, ", which can't be opened.");
    if (matching(app.doc, o, there.doc, way)) return line(one ? 'It leads to ' : 'They lead to ', there.name, '.', button('go', way, 'Go there', () => app.stairs.go(o.id, way)));
    return line(one ? 'Nothing matches it on ' : 'Nothing matches them on ', there.name, ' yet.', button('put', way, one ? 'Put steps there' : 'Put stairs there', () => {
      app.stairs.put(o.id, way);
      p.render();
    }));
  }));
}
