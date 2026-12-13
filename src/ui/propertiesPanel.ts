import type { App } from '../app';
import type { PaintMode, SquareShape } from '../editor/tools/brushTool';
import { batch, deleteArea, deleteLight, deleteObjects, deleteWall, reorderObject, setBorders, updateArea, updateLight, updateObject } from '../model/commands';
import { bordersOn } from '../model/mapDoc';
import { floorSlotFor } from '../editor/tools/roomTool';
import { breakApart, type ScatterSettings } from '../editor/tools/scatterTool';
import { DENSITY_RANGE, PRESETS, PRESET_LABELS, SIZE_RANGE } from '../model/scatterPresets';
import type { Light, ScatterArea, ScatterPick, ScatterPreset, WallKind } from '../model/types';
import { h } from './dom';

/** A range input. `onchange` runs on every move; `oncommit`, if given, runs once when the user lets go. */
function slider(label: string, value: number, min: number, max: number, step: number, onchange: (v: number) => void, fmt = (v: number) => v.toFixed(2), oncommit?: (v: number) => void) {
  const out = h('output', {}, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value: String(value) });
  input.addEventListener('input', () => {
    out.textContent = fmt(Number(input.value));
    onchange(Number(input.value));
  });
  if (oncommit) input.addEventListener('change', () => oncommit(Number(input.value)));
  return h('label.field', {}, h('span', {}, label), input, out);
}

function numberInput(label: string, value: number, min: number, max: number, step: number, onchange: (v: number) => void) {
  const input = h('input', { type: 'number', min, max, step, value: String(Math.round(value * 100) / 100) });
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (Number.isFinite(v)) onchange(Math.min(max, Math.max(min, v)));
  });
  return h('label.field', {}, h('span', {}, label), input);
}

/** Right panel: settings for the active tool, the selection, and the map. */
export function buildPropertiesPanel(app: App): HTMLElement {
  const body = h('div.props');

  const apply = (c: Parameters<App['history']['apply']>[0]) => {
    app.history.apply(c);
    app.refresh();
    render();
  };

  /** Previews intensity live while dragging, then records one undoable step on release. */
  function intensitySlider(light: Light): HTMLElement {
    const start = light.intensity;
    return slider('Intensity', start, 0.05, 1, 0.05, (v) => { light.intensity = v; app.refresh(); }, undefined, (v) => {
      light.intensity = start;
      if (v !== start) apply(updateLight(light.id, { intensity: v }));
    });
  }

  /** A slider is mid-drag; a library change then waits for the release before redrawing the panel. */
  let sliding = false;
  let staleAfterSlide = false;
  const endSlide = () => {
    sliding = false;
    if (staleAfterSlide) {
      staleAfterSlide = false;
      render();
    }
  };

  /** A row of buttons, one active; `key` becomes the data attribute (e.g. paintMode → data-paint-mode). */
  function segmented<T extends string>(key: string, options: [T, string][], current: T, pick: (v: T) => void): HTMLElement {
    return h('div.segmented', {}, ...options.map(([v, label]) => h('button', {
      type: 'button', className: current === v ? 'active' : '', dataset: { [key]: v },
      onclick: () => { pick(v); render(); },
    }, label)));
  }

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

  function areaTarget(area: ScatterArea): ScatterTarget {
    /** The area as it was when the preview began (the panel may have been drawn before a later change). */
    let original: ScatterArea | null = null;
    return {
      values: area,
      commit: (patch) => apply(updateArea(area.id, patch)),
      // The renderer re-places an area whose object is new, so a preview swaps in a copy and never edits the area.
      preview: (patch) => {
        sliding = true;
        original ??= app.doc.scatter?.find((a) => a.id === area.id) ?? null;
        if (original) swapArea(area.id, { ...original, ...patch });
      },
      endPreview: () => {
        if (original) swapArea(area.id, original);
        original = null;
        endSlide();
      },
    };
  }

  function swapArea(id: string, to: ScatterArea): void {
    const areas = app.doc.scatter;
    const i = areas?.findIndex((a) => a.id === id) ?? -1;
    if (!areas || i < 0) return;
    areas[i] = to;
    app.refresh();
  }

  function newAreaTarget(): ScatterTarget {
    const tool = app.tools.scatter;
    return {
      values: tool.settings,
      commit: (patch) => { tool.settings = { ...tool.settings, ...patch }; render(); },
      preview: (patch) => { sliding = true; tool.settings = { ...tool.settings, ...patch }; },
      endPreview: endSlide,
    };
  }

  function scatterControls(t: ScatterTarget): HTMLElement[] {
    const v = t.values;
    const preset = h('select', { dataset: { scatterPreset: '' } },
      ...(Object.keys(PRESET_LABELS) as ScatterPreset[]).map((k) => h('option', { value: k }, PRESET_LABELS[k])));
    preset.value = v.preset;
    preset.addEventListener('change', () => {
      const k = preset.value as ScatterPreset;
      t.commit(k === 'custom' ? { preset: k } : { preset: k, picks: PRESETS[k].map((p) => ({ ...p })) });
    });
    const edit = (picks: ScatterPick[]) => t.commit({ preset: 'custom', picks });
    const rows = app.library.list('object').slice().sort((a, b) => a.name.localeCompare(b.name)).map((m) => {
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
      return h('div.row', {}, h('label.field', {}, box, h('span', {}, m.name)), more);
    });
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
    const brushSlider = slider('Brush', brush.brush, 0.5, 10, 0.5, (x) => { sliding = true; brush.brush = x; }, (x) => `${x} squares`, endSlide);
    brushSlider.querySelector('input')!.setAttribute('data-scatter-brush', '');
    const all: (HTMLElement | null)[] = [
      h('label.field', {}, h('span', {}, 'Preset'), preset),
      h('div.field', {}, h('span', {}, 'Props'), ...rows),
      density,
      sizeSlider('Size min', 'sizeMin', 'data-scatter-size-min'),
      sizeSlider('Size max', 'sizeMax', 'data-scatter-size-max'),
      app.activeTool.id === 'scatter' ? brushSlider : null,
    ];
    return all.filter((x): x is HTMLElement => !!x);
  }

  function scatterAreaSection(area: ScatterArea): HTMLElement {
    return h('section', {}, h('h2', {}, 'Scatter area'), ...scatterControls(areaTarget(area)),
      h('div.row', {},
        h('button', { type: 'button', dataset: { scatterReshuffle: '' }, onclick: () => apply(updateArea(area.id, { seed: crypto.getRandomValues(new Uint32Array(1))[0] })) }, 'Reshuffle'),
        h('button', { type: 'button', dataset: { scatterBreak: '' }, onclick: () => { apply(breakApart(app.doc, area, app.instancesOf(area.id))); app.select([]); } }, 'Break apart'),
        h('button.danger', { type: 'button', dataset: { scatterDelete: '' }, onclick: () => { apply(deleteArea(area.id)); app.select([]); } }, 'Delete area')));
  }

  /** The one selected area, if the selection is exactly one id and it is an area. */
  function selectedArea(): ScatterArea | null {
    const ids = app.selected();
    return ids.length === 1 ? app.doc.scatter?.find((a) => a.id === ids[0]) ?? null : null;
  }

  function toolSection(): HTMLElement | null {
    const t = app.activeTool.id;
    if (t === 'scatter') {
      // Shown with no area selected (an object, wall or light may be); a drag then paints a new area.
      const areaIds = new Set((app.doc.scatter ?? []).map((a) => a.id));
      if (app.selected().some((id) => areaIds.has(id))) return null;
      return h('section', {}, h('h2', {}, 'New scatter area'), ...scatterControls(newAreaTarget()),
        h('p.hint', {}, 'Drag to paint an area. Click an area to select it. Alt-drag cuts. Esc deselects.'));
    }
    if (t === 'brush') {
      const b = app.tools.brush;
      const slotName = app.doc.ground.slots[b.slot] ? app.library.get(app.doc.ground.slots[b.slot]!)?.name : null;
      const painting = h('p', {}, slotName ? `Painting: ${slotName} (slot ${b.slot + 1})` : `Slot ${b.slot + 1} is empty. Choose a texture on the left.`);
      const modeRow = segmented<PaintMode>('paintMode', [['squares', 'Squares'], ['soft', 'Soft brush']], b.mode, (v) => (b.mode = v));
      const bordersBox = h('input', { type: 'checkbox', checked: bordersOn(app.doc), dataset: { borders: '' } });
      bordersBox.addEventListener('change', () => apply(setBorders(bordersBox.checked)));
      const bordersRow = h('label.field', {}, bordersBox, h('span', {}, 'Borders between textures'));
      if (b.mode === 'soft') {
        return h('section', {}, h('h2', {}, 'Paint'), modeRow, bordersRow, painting,
          slider('Size', b.radius, 0.25, 10, 0.25, (v) => (b.radius = v), (v) => `${v} sq`),
          slider('Strength', b.strength, 0.05, 1, 0.05, (v) => (b.strength = v)),
          slider('Hardness', b.hardness, 0, 1, 0.05, (v) => (b.hardness = v)));
      }
      const shapeRow = segmented<SquareShape>('squareShape', [['pencil', 'Pencil'], ['rect', 'Rectangle'], ['fill', 'Fill']], b.shape, (v) => (b.shape = v));
      const hints: Record<SquareShape, string> = {
        pencil: 'Click or drag to paint whole squares. Shift-click draws a straight line from the last square.',
        rect: 'Drag a box; every square inside is painted when you let go. Esc cancels.',
        fill: 'Click a square to paint every connected square of the same texture.',
      };
      return h('section', {}, h('h2', {}, 'Paint'), modeRow, bordersRow, painting, shapeRow,
        b.shape === 'pencil'
          ? h('div.field', {}, h('span', {}, 'Size (squares)'), segmented<'1' | '2' | '3'>('squareSize', [['1', '1'], ['2', '2'], ['3', '3']], String(b.squareSize) as '1' | '2' | '3', (v) => (b.squareSize = Number(v) as 1 | 2 | 3)))
          : null,
        h('p.hint', {}, hints[b.shape]));
    }
    if (t === 'wall') {
      const w = app.tools.wall;
      const kinds: [WallKind, string][] = [['wall', 'Wall'], ['door', 'Door'], ['window', 'Window']];
      return h('section', {}, h('h2', {}, 'Walls'),
        h('div.segmented', {}, ...kinds.map(([k, label]) => h('button', {
          type: 'button', className: w.kind === k ? 'active' : '', dataset: { kind: k },
          onclick: () => { w.kind = k; render(); },
        }, label))),
        h('p.hint', {}, 'Click to add points, double-click or Enter to finish, Esc to cancel. Hold Alt to place freely. With Door or Window chosen, click an existing wall segment to convert it.'));
    }
    if (t === 'room') {
      const r = app.tools.room;
      const floors = app.library.list('ground').slice().sort((a, b) => a.name.localeCompare(b.name));
      const floor = h('select', { dataset: { roomFloor: '' } },
        h('option', { value: '' }, 'No floor'),
        ...floors.map((m) => h('option', { value: m.id }, m.name)));
      floor.value = r.floor ?? '';
      floor.addEventListener('change', () => { r.floor = floor.value || null; render(); });
      const hint = r.shape === 'box'
        ? 'Drag a box to make a room. Alt-drag to erase room area.'
        : 'Click the corners; walls run straight across or down. Enter, double-click or click the first corner to finish. Esc cancels.';
      return h('section', {}, h('h2', {}, 'Rooms'),
        segmented<'box' | 'shape'>('roomShape', [['box', 'Box'], ['shape', 'Shape']], r.shape, (v) => (r.shape = v)),
        h('label.field', {}, h('span', {}, 'Floor'), floor),
        h('p.hint', {}, hint),
        r.floor && !floorSlotFor(app.doc, r.floor) ? h('p.warning', {}, "All 8 ground slots are in use, so this floor can't be added. Pick a texture already on the map, or No floor.") : null);
    }
    if (t === 'light') return h('section', {}, h('h2', {}, 'Lights'), h('p.hint', {}, 'Click the map to add a light. Click a light to select it; drag to move. Delete removes it.'));
    return h('section', {}, h('h2', {}, 'Select'), h('p.hint', {},
      app.tools.select.placeAsset ? 'Click the map to place the object. Esc to stop placing.' : 'Click an object or wall to select it. Drag to move. R / Shift+R rotate, [ ] scale, F flip, Delete removes.'));
  }

  function selectionSection(): HTMLElement | null {
    const ids = app.selected();
    if (!ids.length) return null;
    const area = selectedArea();
    if (area) return scatterAreaSection(area);
    const objs = app.doc.objects.filter((o) => ids.includes(o.id));
    const light = app.doc.lights.find((l) => ids.includes(l.id));
    const walls = app.doc.walls.filter((w) => ids.includes(w.id));
    if (objs.length) {
      const o = objs[0];
      const name = app.library.get(o.asset)?.name ?? 'Missing image';
      return h('section', {}, h('h2', {}, objs.length > 1 ? `${objs.length} objects` : name),
        numberInput('Rotation (°)', o.rotation, -360, 360, 15, (v) => apply(batch('Rotate', objs.map((x) => updateObject(x.id, { rotation: ((v % 360) + 360) % 360 }))))),
        numberInput('Scale', o.scale, 0.1, 20, 0.1, (v) => apply(batch('Scale', objs.map((x) => updateObject(x.id, { scale: v }))))),
        h('div.row', {},
          h('button', { type: 'button', onclick: () => apply(batch('Flip', objs.map((x) => updateObject(x.id, { flipX: !x.flipX })))) }, 'Flip'),
          h('button', { type: 'button', onclick: () => apply(batch('Raise', objs.map((x) => reorderObject(x.id, 'top')))) }, 'To front'),
          h('button', { type: 'button', onclick: () => apply(batch('Lower', objs.map((x) => reorderObject(x.id, 'bottom')))) }, 'To back')),
        h('button.danger', { type: 'button', onclick: () => { apply(deleteObjects(objs.map((x) => x.id))); app.select([]); } }, 'Delete'));
    }
    if (light) {
      const color = h('input', { type: 'color', value: light.color });
      color.addEventListener('change', () => apply(updateLight(light.id, { color: color.value })));
      return h('section', {}, h('h2', {}, 'Light'),
        numberInput('Radius (squares)', light.radius, 0.5, 100, 0.5, (v) => apply(updateLight(light.id, { radius: v }))),
        h('label.field', {}, h('span', {}, 'Colour'), color),
        intensitySlider(light),
        h('button.danger', { type: 'button', onclick: () => { apply(deleteLight(light.id)); app.select([]); } }, 'Delete'));
    }
    if (walls.length) {
      return h('section', {}, h('h2', {}, 'Wall'), h('p', {}, `${walls[0].points.length - 1} segment(s)`),
        h('button.danger', { type: 'button', onclick: () => { apply(batch('Delete', walls.map((w) => deleteWall(w.id)))); app.select([]); } }, 'Delete'));
    }
    return null;
  }

  function mapSection(): HTMLElement {
    const name = h('input', { type: 'text', value: app.doc.name });
    name.addEventListener('change', () => {
      const from = app.doc.name, to = name.value.trim() || 'Untitled map';
      if (to !== from) apply({ label: 'Rename map', do: (d) => void (d.name = to), undo: (d) => void (d.name = from) });
    });
    return h('section', {}, h('h2', {}, 'Map'), h('label.field', {}, h('span', {}, 'Name'), name),
      h('p', {}, `${app.doc.width} × ${app.doc.height} squares`));
  }

  function render(): void {
    body.replaceChildren(...[toolSection(), selectionSection(), mapSection()].filter((x): x is HTMLElement => !!x));
  }

  app.on('tool', render);
  app.on('selection', render);
  app.on('doc', render);
  app.library.onChange(() => (sliding ? (staleAfterSlide = true) : render()));
  app.on('history', render);   // undo/redo can change map settings shown here (e.g. Borders)
  return h('aside.panel.properties', {}, body);
}
