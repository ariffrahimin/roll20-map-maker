import { batch, updateLight } from '../../model/commands';
import { LIGHT_KINDS, lightKindOf, lookOfKind, type LightKind, type LightLook } from '../../model/lights';
import type { Light } from '../../model/types';
import { h } from '../dom';
import { numberInput, pickKeys, shared, slider, turnRow, type Panel } from './fields';
import { deleteButton } from './pickedParts';

/** Kind, radius, colour and strength of these lights. `show` follows the strength while it is dragged: null when the drag is back where it began. */
function lightControls(p: Panel, looks: readonly LightLook[], change: (patch: Partial<LightLook>) => void, show: (strength: number | null) => void): HTMLElement[] {
  const [first] = looks, kind = shared(looks, lightKindOf);
  const color = h('input', { type: 'color', value: first.color, dataset: { lightColor: '' } });
  color.addEventListener('change', () => change({ color: color.value }));
  const start = first.intensity, mixed = shared(looks, (l) => l.intensity) === 'mixed';
  const strength = slider('Strength', start, 0.05, 1, 0.05, (v) => { p.slideStart(); show(v === start ? null : v); }, undefined, (v) => {
    p.slideEnd();
    show(null);
    if (v !== start || mixed) change({ intensity: v });
  }, mixed);
  strength.querySelector('input')!.dataset.lightStrength = '';
  return [
    h('div.segmented.cols-2', { role: 'group', 'aria-label': 'Kind of light' }, ...(Object.keys(LIGHT_KINDS) as LightKind[]).map((k) => h('button', {
      type: 'button', className: kind === k ? 'active' : '', 'aria-pressed': String(kind === k), dataset: { lightKind: k }, onclick: () => change(lookOfKind(k)),
    }, LIGHT_KINDS[k].label))),
    numberInput('lightRadius', 'Radius (squares)', shared(looks, (l) => l.radius), 0.5, 100, 0.5, (v) => change({ radius: v })),
    h('label.field', {}, h('span', {}, 'Colour'), h('div.color', {},
      shared(looks, (l) => l.color.toLowerCase()) === 'mixed' ? h('span', { dataset: { lightColorMixed: '' } }, 'Mixed') : null, color)),
    strength,
  ];
}

/** Picked lights. In the Lights tool, what is changed on them the next light gets too. */
export function lightSection(p: Panel, lights: Light[]): HTMLElement {
  const { app } = p, starts = lights.map((l) => l.intensity), many = lights.length > 1;
  const change = (patch: Partial<LightLook>) => {
    // A value typed in a box is recorded when the box goes, and by then a light may be gone.
    const on = lights.filter((l) => app.doc.lights.some((x) => x.id === l.id)), tool = app.tools.light;
    if (app.activeTool === tool) tool.settings = { ...tool.settings, ...patch };
    // What they all have already is no step.
    if (on.some((l) => (Object.keys(patch) as (keyof LightLook)[]).some((k) => l[k] !== patch[k]))) p.apply(batch('Change light', on.map((l) => updateLight(l.id, patch))));
  };
  // Shown on the map while dragging, then recorded as one step.
  const show = (v: number | null) => {
    lights.forEach((l, i) => { l.intensity = v ?? starts[i]; });
    app.refresh();
  };
  return h('section', {}, h('h2', {}, many ? `${lights.length} lights` : 'Light'),
    ...lightControls(p, lights, change, show),
    turnRow(p),
    deleteButton(p, lights.map((l) => l.id)),
    pickKeys(p, { turns: many, sized: false, many }));
}

/** What the next light will be, with the Lights tool. */
export function nextLightSection(p: Panel): HTMLElement {
  const tool = p.app.tools.light;
  const change = (patch: Partial<LightLook>) => {
    tool.settings = { ...tool.settings, ...patch };
    p.render();
  };
  return h('section', {}, h('h2', {}, 'Next light'), ...lightControls(p, [tool.settings], change, () => {}),
    h('p.hint', {}, 'Click the map to add a light. Click a light to select it; drag to move.' + p.hints('delete').map((k) => ` ${k} removes it.`).join('')));
}
