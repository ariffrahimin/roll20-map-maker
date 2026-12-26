import { deleteItems } from '../model/deleteItems';
import { STARTER_TRAPS, starterVersions } from '../assets/starterArt';
import type { App } from '../app';
import { SOFT_RADIUS, type PaintMode, type SquareShape } from '../editor/tools/brushTool';
import { batch, deleteArea, deleteObjects, deletePath, reorderObjects, setBorders, setRoofMaterial, setSegmentKind, setWallLook, updateArea, updateLight, updateObject, updatePath } from '../model/commands';
import { floorOf, roofOf, setFloor, setRoof } from '../model/roomSettings';
import { wholeRooms, type WholeRooms } from '../model/wholeRooms';
import type { Command } from '../model/history';
import { ROOF_LABELS, ROOF_MATERIALS, roofGroupById, roofGroups, type RoofMaterial } from '../model/roofs';
import { bordersOn } from '../model/mapDoc';
import { openingById, type Opening } from '../model/openings';
import { CAVE_WIDTH } from '../editor/tools/caveBrush';
import { newId } from '../editor/tools/tool';
import type { RoomShape } from '../editor/tools/roomTool';
import { CLICK_A_WALL } from '../editor/tools/wallTool';
import { floorSlotFor } from '../model/floorSlot';
import { SCATTER_BRUSH, breakApart, type ScatterSettings } from '../editor/tools/scatterTool';
import { EDGES_RANGE, PATH_STYLES, PATH_STYLE_LABELS, styleOf, WIDTH_RANGE } from '../model/pathStyles';
import { DENSITY_RANGE, PRESETS, PRESET_LABELS, SIZE_RANGE } from '../model/scatterPresets';
import { versionOf } from '../model/variants';
import type { GroundState, Light, MapPath, PathSettings, PathStyle, PlacedObject, ScatterArea, ScatterPick, ScatterPreset, WallKind, WallStyle, WallThickness } from '../model/types';
import type { TurnWay } from '../model/placement';
import { WALL_STYLE_LABELS, WALL_THICKNESS_LABELS, lookOf, type WallLook } from '../model/wallLook';
import type { ActionId } from '../editor/keymap';
import { h } from './dom';
import { showMapSizeWindow } from './mapSizeWindow';
import { thumbnailUrl } from './thumbnails';
import { baseLayer, layerOfItem, objectLayers, roofsLayer } from '../model/layers';
import type { Placed } from '../model/placeItems';
import { moveToLayer } from '../model/layerCommands';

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

/**
 * Right panel: settings for the active tool, the selection, and the map. `watchMap` reports
 * changes to the open map made outside its undo history (a rename from the Maps list).
 */
/** The right panel: `top` (the Layers panel) above the tool, selection and map sections. */
export function buildPropertiesPanel(app: App, watchMap?: (redraw: () => void) => void, top?: HTMLElement): HTMLElement {
  const body = h('div.props');

  const apply = (c: Parameters<App['history']['apply']>[0]) => {
    app.history.apply(c);
    app.refresh();
    render();
  };

  /** Previews the intensity of all the lights live while dragging, then records one undoable step on release. */
  function intensitySlider(lights: Light[], change: (patch: Partial<Light>) => void): HTMLElement {
    const starts = lights.map((l) => l.intensity), [start] = starts;
    // Back where the slider began, each light has its own again: letting go there tells nobody.
    const show = (v: number) => lights.forEach((l, i) => { l.intensity = v === start ? starts[i] : v; });
    return slider('Intensity', start, 0.05, 1, 0.05, (v) => { show(v); app.refresh(); }, undefined, (v) => {
      show(start);
      if (v !== start) change({ intensity: v });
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

  /** The keys these actions have now, leaving out those without one. */
  const hints = (...ids: ActionId[]): string[] => ids.map((id) => app.keys.hint(id)).filter(Boolean);

  /** A sentence for the end of a hint: which keys change the brush. Empty when none do. */
  const brushKeys = (): string => {
    const by = hints('smaller', 'bigger');
    return by.length ? ` ${by.join(' and ')} ${by.length > 1 ? 'change' : 'changes'} the brush.` : '';
  };

  /** A row of buttons, one active; `key` becomes the data attribute (e.g. paintMode → data-paint-mode). */
  function segmented<T extends string>(key: string, options: [T, string][], current: T | undefined, pick: (v: T) => void): HTMLElement {
    return h('div.segmented', {}, ...options.map(([v, label]) => h('button', {
      type: 'button', className: current === v ? 'active' : '', dataset: { [key]: v },
      onclick: () => { pick(v); render(); },
    }, label)));
  }

  /** Style and thickness rows for walls: a tool's look for new walls, or the selected walls'. What `current` leaves out has no button lit. */
  function wallLookRows(current: Partial<WallLook>, pick: (patch: Partial<WallLook>) => void): HTMLElement[] {
    const styles = (['masonry', 'rough', 'wood', 'battlement', 'plain'] as WallStyle[]).map((v): [WallStyle, string] => [v, WALL_STYLE_LABELS[v]]);
    const sizes = (['thin', 'standard', 'thick'] as WallThickness[]).map((v): [WallThickness, string] => [v, WALL_THICKNESS_LABELS[v]]);
    const styleRow = segmented<WallStyle>('wallStyle', styles, current.style, (v) => pick({ style: v }));
    const sizeRow = segmented<WallThickness>('wallThickness', sizes, current.thickness, (v) => pick({ thickness: v }));
    styleRow.classList.add('cols-2');
    sizeRow.classList.add('cols-3');
    return [
      h('div.field.stacked', {}, h('span', {}, 'Style'), styleRow),
      h('div.field.stacked', {}, h('span', {}, 'Thickness'), sizeRow),
    ];
  }

  /** The ground textures by name, as choices. */
  const groundOptions = () => app.library.list('ground').slice().sort((a, b) => a.name.localeCompare(b.name)).map((m) => h('option', { value: m.id }, m.name));
  const roofOptions = () => [h('option', { value: '' }, 'None'), ...ROOF_MATERIALS.map((m) => h('option', { value: m }, ROOF_LABELS[m]))];

  /** Turn left, Turn right and Mirror, which do what their keys do, or null when that is nothing: one light or road alone has nothing to turn about. */
  function turnRow(): HTMLElement | null {
    const ids = new Set(app.selected()), among = (list: { id: string }[]) => list.filter((x) => ids.has(x.id)).length, { doc } = app;
    if (!app.tools.select.setDown && !app.tools.select.placeAsset && !among(doc.objects) && !among(doc.walls) && among(doc.lights) + among(doc.paths ?? []) < 2) return null;
    const ways: [TurnWay, string, ActionId][] = [['left', 'Turn left', 'rotate-back'], ['right', 'Turn right', 'rotate'], ['mirror', 'Mirror', 'flip']];
    return h('div.turn-row', {}, ...ways.map(([way, label, key]) => h('button', {
      type: 'button', dataset: { turn: way }, title: app.keys.title(label, key), onclick: () => app.tools.select.turn(way),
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
      return h('label.scatter-pick-row', { title: m.name }, box,
        h('img', { src: thumbnailUrl(app.library, m.id), alt: '', draggable: false }), h('span.pick-name', {}, m.name), more);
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
    const brushSlider = slider('Brush', brush.brush, SCATTER_BRUSH.min, SCATTER_BRUSH.max, SCATTER_BRUSH.step, (x) => { sliding = true; brush.brush = x; }, (x) => `${x} squares`, endSlide);
    brushSlider.querySelector('input')!.setAttribute('data-scatter-brush', '');
    const all: (HTMLElement | null)[] = [
      h('label.field', {}, h('span', {}, 'Preset'), preset),
      h('div.field.stacked', {}, h('span', {}, 'Props'), h('div.scatter-picks', {}, ...rows)),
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

  function pathTarget(path: MapPath): PathTarget {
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
      commit: (patch) => apply(updatePath(path.id, patch.style ? patch : handChange(path, patch))),
      // The renderer redraws a path whose object is new, so a preview swaps in a copy and never edits the path.
      preview: (patch) => {
        sliding = true;
        original ??= app.doc.paths?.find((p) => p.id === path.id) ?? null;
        if (original) swap({ ...original, ...patch });
      },
      endPreview: () => {
        if (original) swap(original);
        original = null;
        endSlide();
      },
    };
  }

  function newPathTarget(): PathTarget {
    const tool = app.tools.path;
    return {
      values: tool.settings,
      commit: (patch) => { tool.settings = { ...tool.settings, ...(patch.style ? patch : handChange(tool.settings, patch)) }; render(); },
      preview: (patch) => { sliding = true; tool.settings = { ...tool.settings, ...patch }; },
      endPreview: endSlide,
    };
  }

  function pathControls(t: PathTarget): HTMLElement[] {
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
      ...grounds.map((m) => h('option', { value: m.id }, m.name)));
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
      rangeSlider('Width', 'width', WIDTH_RANGE, WIDTH_RANGE.step, 'data-path-width', (x) => `${x} sq`),
      rangeSlider('Edges', 'edges', EDGES_RANGE, 0.05, 'data-path-edges'),
      h('label.field', {}, bank, h('span', {}, 'Bank'), h('span.hint', {}, 'darker edge')),
    ];
  }

  function pathSection(path: MapPath): HTMLElement {
    return h('section', {}, h('h2', {}, 'Path'), ...pathControls(pathTarget(path)),
      h('button.danger', { type: 'button', dataset: { pathDelete: '' }, onclick: () => { apply(deletePath(path.id)); app.select([]); } }, 'Delete path'));
  }

  /** The one selected path, if the selection is exactly one id and it is a path. */
  function selectedPath(): MapPath | null {
    const ids = app.selected();
    return ids.length === 1 ? app.doc.paths?.find((p) => p.id === ids[0]) ?? null : null;
  }

  function toolSection(): HTMLElement | null {
    const t = app.activeTool.id;
    if (t === 'path') {
      // Hidden while any path is selected (the Path section edits it).
      const pathIds = new Set((app.doc.paths ?? []).map((p) => p.id));
      if (app.selected().some((id) => pathIds.has(id))) return null;
      return h('section', {}, h('h2', {}, 'New path'), ...pathControls(newPathTarget()),
        h('p.hint', {}, 'Click to add points. Double-click or Enter to finish. Esc cancels.'));
    }
    if (t === 'scatter') {
      // Shown with no area selected (an object, wall or light may be); a drag then paints a new area.
      const areaIds = new Set((app.doc.scatter ?? []).map((a) => a.id));
      if (app.selected().some((id) => areaIds.has(id))) return null;
      return h('section', {}, h('h2', {}, 'New scatter area'), ...scatterControls(newAreaTarget()),
        h('p.hint', {}, 'Drag to paint an area. Click an area to select it. Alt-drag cuts. Esc deselects.' + brushKeys()));
    }
    if (t === 'brush') {
      const b = app.tools.brush;
      const target = app.layerTarget('paint');
      const upper = target?.kind === 'paint' && target !== baseLayer(app.doc);
      const slotAsset = (target?.kind === 'paint' ? target.ground?.slots[b.slot] : null) ?? null;
      const slotName = slotAsset ? app.library.get(slotAsset)?.name : null;
      // Erase lowers an upper layer's coverage; the base layer has none to lower.
      const opRow = upper ? segmented<'paint' | 'erase'>('brushOp', [['paint', 'Paint'], ['erase', 'Erase']], b.erase ? 'erase' : 'paint', (v) => (b.erase = v === 'erase')) : null;
      const painting = h('p', {}, slotName ? `Painting: ${slotName} (slot ${b.slot + 1})` : `Slot ${b.slot + 1} is empty. Choose a texture on the left.`);
      const modeRow = segmented<PaintMode>('paintMode', [['squares', 'Squares'], ['soft', 'Soft brush']], b.mode, (v) => (b.mode = v));
      const bordersBox = h('input', { type: 'checkbox', checked: bordersOn(app.doc), dataset: { borders: '' } });
      bordersBox.addEventListener('change', () => apply(setBorders(bordersBox.checked)));
      const bordersRow = h('label.field', {}, bordersBox, h('span', {}, 'Borders between textures'));
      if (b.mode === 'soft') {
        return h('section', {}, h('h2', {}, 'Paint'), opRow, modeRow, bordersRow, painting,
          slider('Size', b.radius, SOFT_RADIUS.min, SOFT_RADIUS.max, SOFT_RADIUS.step, (v) => (b.radius = v), (v) => `${v} sq`),
          slider('Strength', b.strength, 0.05, 1, 0.05, (v) => (b.strength = v)),
          slider('Hardness', b.hardness, 0, 1, 0.05, (v) => (b.hardness = v)),
          brushKeys() ? h('p.hint', {}, brushKeys()) : null);
      }
      const shapeRow = segmented<SquareShape>('squareShape', [['pencil', 'Pencil'], ['rect', 'Rectangle'], ['fill', 'Fill']], b.shape, (v) => (b.shape = v));
      const how: Record<SquareShape, string> = {
        pencil: 'Click or drag to paint whole squares. Shift-click draws a straight line from the last square.' + brushKeys(),
        rect: 'Drag a box; every square inside is painted when you let go. Esc cancels.',
        fill: 'Click a square to paint every connected square of the same texture.',
      };
      return h('section', {}, h('h2', {}, 'Paint'), opRow, modeRow, bordersRow, painting, shapeRow,
        b.shape === 'pencil'
          ? h('div.field', {}, h('span', {}, 'Size (squares)'), segmented<'1' | '2' | '3'>('squareSize', [['1', '1'], ['2', '2'], ['3', '3']], String(b.squareSize) as '1' | '2' | '3', (v) => (b.squareSize = Number(v) as 1 | 2 | 3)))
          : null,
        h('p.hint', {}, how[b.shape]));
    }
    if (t === 'wall') {
      const w = app.tools.wall;
      const back = hints('delete').map((k) => `, ${k} to take back the last point`).join('');
      const hint = w.kind === 'wall'
        ? `Click to add points, double-click or Enter to finish${back}, Esc to cancel. Click the first point again to close the wall. Hold Alt to ${app.settings.get().snap ? 'place freely' : 'snap to the grid'}. Click a door, window or opening to make it wall again.`
        : `${CLICK_A_WALL[w.kind]}.`;
      const kinds: [WallKind, string][] = [['wall', 'Wall'], ['door', 'Door'], ['window', 'Window'], ['opening', 'Opening']];
      return h('section', {}, h('h2', {}, 'Walls'),
        h('div.segmented', {}, ...kinds.map(([k, label]) => h('button', {
          type: 'button', className: w.kind === k ? 'active' : '', dataset: { kind: k },
          onclick: () => { w.kind = k; render(); },
        }, label))),
        ...wallLookRows(w.look, (patch) => (w.look = { ...w.look, ...patch })),
        h('p.hint', {}, hint));
    }
    if (t === 'room') {
      const r = app.tools.room;
      const cave = r.shape === 'cave';
      const floor = h('select', { dataset: { roomFloor: '' } },
        h('option', { value: '' }, 'No floor'),
        ...groundOptions());
      const chosen = cave ? r.caveFloor : r.floor;
      floor.value = chosen ?? '';
      floor.addEventListener('change', () => { r[cave ? 'caveFloor' : 'floor'] = floor.value || null; render(); });
      const shapes = segmented<RoomShape>('roomShape', [['box', 'Box'], ['shape', 'Shape'], ['cave', 'Cave']], r.shape, (v) => (r.shape = v));
      const noSlot = chosen && floorGround(app) && !floorSlotFor(app.doc, chosen, floorGround(app))
        ? h('p.warning', {}, "All 8 ground slots are in use, so this floor can't be added. Pick a texture already on the map, or No floor.") : null;
      if (cave) {
        const brush = slider('Brush', r.caveWidth, CAVE_WIDTH.min, CAVE_WIDTH.max, CAVE_WIDTH.step, (v) => (r.caveWidth = v), (v) => (v === 1 ? '1 square' : `${v} squares`));
        brush.querySelector('input')!.setAttribute('data-cave-width', '');
        const fill = !!app.doc.cave?.fill;
        return h('section', {}, h('h2', {}, 'Rooms'), shapes,
          h('label.field', {}, h('span', {}, 'Floor'), floor),
          brush,
          h('div.field', {}, h('span', {}, 'Rock around caves'),
            segmented<'edge' | 'fill'>('caveRock', [['edge', 'Edge only'], ['fill', 'Fill the map']], fill ? 'fill' : 'edge', (v) => r.fillMap(v === 'fill'))),
          h('p.hint', {}, `Drag to dig a cave. Alt-drag fills rock back in.${brushKeys()} Caves stop at room walls: join them with a door or an opening.`
            + (fill ? ' Rock covers everything outside caves and rooms.' : '')),
          noSlot);
      }
      const roof = h('select', { dataset: { roomRoof: '' } }, ...roofOptions());
      roof.value = r.roof ?? '';
      // Only with a roof chosen: without one, a box over a finished house joins its rooms.
      const roofHint = h('p.hint', { hidden: !r.roof, dataset: { roofHint: '' } }, 'Drag over a finished house to roof it. To join rooms, set Roof to None.');
      roof.addEventListener('change', () => { r.roof = (roof.value || null) as RoofMaterial | null; roofHint.hidden = !r.roof; });
      const hint = r.shape === 'box'
        ? "Drag a box to make a room. Start at another room's wall to put them side by side, or inside that room to make it larger. Alt-drag to erase room area."
        : `Click the corners; walls run straight across or down. Enter, double-click or click the first corner to finish.${hints('delete').map((k) => ` ${k} takes back the last corner.`).join('')} Esc cancels.`;
      return h('section', {}, h('h2', {}, 'Rooms'),
        shapes,
        h('label.field', {}, h('span', {}, 'Floor'), floor),
        h('label.field', {}, h('span', {}, 'Roof'), roof),
        roofHint,
        ...wallLookRows(r.look, (patch) => (r.look = { ...r.look, ...patch })),
        h('p.hint', {}, hint),
        noSlot);
    }
    if (t === 'light') return h('section', {}, h('h2', {}, 'Lights'), h('p.hint', {}, 'Click the map to add a light. Click a light to select it; drag to move.' + hints('delete').map((k) => ` ${k} removes it.`).join('')));
    if (app.tools.select.setDown) return h('section', {}, h('h2', {}, 'Select'), h('p.hint', { dataset: { setDown: '' } }, 'Click to set the room down. Esc cancels.'), turnRow());
    const inHand = app.tools.select.placeAsset;
    if (inHand) return h('section', {}, h('h2', {}, app.library.get(inHand)?.name ?? 'Missing image'), h('p.hint', {}, 'Click the map to place the object. Hold Shift to place more. Esc stops placing.'), turnRow());
    const keys = ([['turn', ' / ', 'rotate', 'rotate-back'], ['scale', ' ', 'smaller', 'bigger'], ['mirror', '', 'flip'], ['removes', '', 'delete']] as const).flatMap(([what, between, ...ids]) => {
      const by = hints(...ids);
      return by.length ? [`${by.join(between)} ${what}`] : [];
    });
    return h('section', {}, h('h2', {}, 'Select'), h('p.hint', {},
      'Click an object, light, door or wall to select it, or drag a box over empty ground to select several. Double-click picks a whole room, Alt-click what is beneath. Drag to move; drag a wall corner to reshape, or a door or window to slide it. ' + "Drag a room's wall to make the room larger or smaller." + (keys.length ? ` ${keys.join(', ')}.` : '')));
  }

  function selectionSection(): HTMLElement | null {
    const ids = app.selected();
    // With something in the hand the panel is about that.
    if (!ids.length || app.tools.select.setDown || app.tools.select.placeAsset) return null;
    const whole = wholeRooms(app.doc, ids);
    if (whole) return roomSection(whole, ids);
    const mixed = mixedSection(ids);
    if (mixed) return mixed;
    const area = selectedArea();
    if (area) return scatterAreaSection(area);
    const path = selectedPath();
    if (path) return pathSection(path);
    const opening = openingById(app.doc, ids[0]);
    if (opening) return openingSection(opening);
    const objs = app.doc.objects.filter((o) => ids.includes(o.id));
    const lights = app.doc.lights.filter((l) => ids.includes(l.id));
    const walls = app.doc.walls.filter((w) => ids.includes(w.id));
    if (objs.length) {
      const o = objs[0];
      const name = app.library.get(o.asset)?.name ?? 'Missing image';
      const count = objs.length === 1 ? starterVersions(o.asset) : 0;
      const order = (way: 'top' | 'bottom') => {
        const c = reorderObjects(app.doc, objs.map((x) => x.id), way);
        if (c) apply(c);
      };
      const step = (d: number) => apply(updateObject(o.id, { variant: (versionOf(o.asset, o.id, o.variant) + d + count) % count }));
      return h('section', {}, h('h2', {}, objs.length > 1 ? `${objs.length} objects` : name),
        count > 1 ? h('div.row', {},
          h('button', { type: 'button', dataset: { objectVersion: 'prev' }, 'aria-label': 'Previous version', onclick: () => step(-1) }, '‹'),
          h('span', { dataset: { objectVersionLabel: '' } }, `Version ${versionOf(o.asset, o.id, o.variant) + 1} of ${count}`),
          h('button', { type: 'button', dataset: { objectVersion: 'next' }, 'aria-label': 'Next version', onclick: () => step(1) }, '›')) : null,
        trapNote(objs),
        numberInput('Rotation (°)', o.rotation, -360, 360, 15, (v) => apply(batch('Rotate', objs.map((x) => updateObject(x.id, { rotation: ((v % 360) + 360) % 360 }))))),
        numberInput('Scale', o.scale, 0.1, 20, 0.1, (v) => apply(batch('Scale', objs.map((x) => updateObject(x.id, { scale: v }))))),
        turnRow(),
        h('div.row', {},
          h('button', { type: 'button', onclick: () => order('top') }, 'To front'),
          h('button', { type: 'button', onclick: () => order('bottom') }, 'To back')),
        h('button.danger', { type: 'button', onclick: () => { apply(deleteObjects(objs.map((x) => x.id))); app.select([]); } }, 'Delete'));
    }
    if (lights.length) {
      const [light] = lights, change = (patch: Partial<Light>) => apply(batch('Change light', lights.map((l) => updateLight(l.id, patch))));
      const color = h('input', { type: 'color', value: light.color });
      color.addEventListener('change', () => change({ color: color.value }));
      return h('section', {}, h('h2', {}, lights.length > 1 ? `${lights.length} lights` : 'Light'),
        numberInput('Radius (squares)', light.radius, 0.5, 100, 0.5, (v) => change({ radius: v })),
        h('label.field', {}, h('span', {}, 'Colour'), color),
        intensitySlider(lights, change),
        turnRow(),
        h('button.danger', { type: 'button', onclick: () => remove(lights.map((l) => l.id)) }, 'Delete'));
    }
    if (walls.length) {
      const ids = walls.map((w) => w.id);
      return h('section', {}, h('h2', {}, walls.length > 1 ? `${walls.length} walls` : 'Wall'),
        walls.length === 1 ? h('p', {}, `${walls[0].points.length - 1} segment(s)`) : null,
        ...wallLookRows(lookOf(walls[0]), (patch) => apply(setWallLook(ids, patch))),
        turnRow(),
        h('button.danger', { type: 'button', onclick: () => remove(walls.map((w) => w.id)) }, 'Delete'));
    }
    const roofs = ids.map((id) => roofGroupById(app.doc, id)).filter((g) => g !== null);
    if (roofs.length) return roofSection(roofs.map((g) => g.id));
    return null;
  }

  /** A picked door, window or opening. */
  function openingSection(o: Opening): HTMLElement {
    const kinds: [Opening['kind'], string][] = [['door', 'Door'], ['window', 'Window'], ['opening', 'Opening']];
    const row = segmented('openingKind', kinds, o.kind, (v) => { if (v !== o.kind) apply(setSegmentKind(o.wallId, o.index, v)); });
    row.classList.add('cols-3');
    return h('section', {}, h('h2', {}, kinds.find(([k]) => k === o.kind)![1]), row,
      h('button.danger', { type: 'button', onclick: () => remove([o.id]) }, 'Delete'));
  }

  function trapNote(objs: PlacedObject[]): HTMLElement | null {
    return objs.some((x) => STARTER_TRAPS.has(x.asset))
      ? h('p.hint', { dataset: { trapNote: '' } }, 'Players will see this. To keep it secret, put it on its own layer and hide that layer before you export.') : null;
  }

  /** Deletes what `ids` name and clears the selection, or says why it can't and keeps it. */
  function remove(ids: string[]): void {
    const c = deleteItems(app.doc, ids, newId);
    if (c && 'notice' in c) return app.notify(c.notice);
    if (c) app.applyPlaced({ command: c, ids: [], ground: [] });
    else app.select([]);
  }

  /** How many of each kind of thing `ids` name, leaving out kinds without any. */
  function kindsAmong(ids: string[]): [number, string][] {
    const doc = app.doc, among = (list: { id: string }[]) => list.filter((x) => ids.includes(x.id)).length;
    const counts: [number, string][] = [
      [among(doc.objects), 'object'], [among(doc.walls), 'wall'], [among(doc.paths ?? []), 'path'], [among(doc.lights), 'light'],
      [among(doc.scatter ?? []), 'scatter area'], [ids.filter((id) => roofGroupById(doc, id)).length, 'roof'],
    ];
    return counts.filter(([n]) => n);
  }

  const summaryOf = (kinds: [number, string][]) => h('p', { dataset: { selectionSummary: '' } }, kinds.map(([n, what]) => `${n} ${what}${n > 1 ? 's' : ''}`).join(', '));
  const trapNoteFor = (ids: string[]) => trapNote(app.doc.objects.filter((o) => ids.includes(o.id)));
  const deleteAll = (ids: string[]) => h('button.danger', { type: 'button', dataset: { action: 'delete-selection' }, onclick: () => remove(ids) }, 'Delete');

  /** A selection of two or more kinds of thing, or of several paths: how many of each, and one Delete for all of it. */
  function mixedSection(ids: string[]): HTMLElement | null {
    const kinds = kindsAmong(ids);
    if (kinds.length < 2 && (app.doc.paths ?? []).filter((p) => ids.includes(p.id)).length < 2) return null;
    const total = kinds.reduce((sum, [n]) => sum + n, 0);
    return h('section', {}, h('h2', {}, `${total} things selected`),
      summaryOf(kinds),
      trapNoteFor(ids),
      turnRow(),
      deleteAll(ids));
  }

  /** Rooms picked whole, with what else is picked: their floor, roof and the walls around them. */
  function roomSection({ rooms, squares, walls }: WholeRooms, ids: string[]): HTMLElement {
    /** One step that leaves `keep` picked. A notice, or nothing to change, puts back what the choice showed. */
    const change = (c: Omit<Extract<Placed, { command: Command }>, 'ids'> | { notice: string } | null, keep = app.selected()) => {
      if (!c || !app.applyPlaced('notice' in c ? c : { ...c, ids: keep })) render();
    };
    /** A list showing what the rooms have now, also when that is none of `options`, and "Mixed" when they differ. */
    const choice = (key: string, now: string, options: HTMLElement[], pick: (v: string) => void) => {
      const known = options.some((o) => (o as HTMLOptionElement).value === now);
      const select = h('select', { dataset: { [key]: '' } }, known ? null : h('option', { value: now, disabled: true }, now === 'mixed' ? 'Mixed' : now ? 'Missing image' : 'Not showing'), ...options);
      select.value = now;
      select.addEventListener('change', () => pick(select.value));
      return select;
    };
    const floor = choice('roomFloorNow', floorOf(app.doc, squares) ?? '', groundOptions(), (v) => {
      const c = setFloor(app.doc, squares, v);
      change(c && 'command' in c ? { command: c.command, ground: [{ rect: c.rect, layer: c.layer }] } : c);
    });
    const roof = choice('roomRoofNow', roofOf(app.doc, squares) ?? '', roofOptions(), (v) => {
      const c = setRoof(app.doc, squares, (v || null) as RoofMaterial | null);
      change(c && 'do' in c ? { command: c, ground: [], ...(roofsLayer(app.doc).hidden && { roofsHidden: true as const }) } : c,
        // A picked roof may join a neighbour's under the same id: Delete would take that one too.
        app.selected().filter((id) => !id.startsWith('roof:')));
    });
    const looks = app.doc.walls.filter((w) => walls.includes(w.id)).map(lookOf);
    const has = (patch: Partial<WallLook>) => looks.every((l) => l.style === (patch.style ?? l.style) && l.thickness === (patch.thickness ?? l.thickness));
    const [{ style, thickness }] = looks;
    const span = (of: number[]) => Math.max(...of) - Math.min(...of) + 1;
    return h('section', {}, h('h2', {}, rooms.length > 1 ? `${rooms.length} rooms` : 'Room'),
      rooms.length > 1 ? null : h('p', { dataset: { roomSize: '' } }, `${span(squares.map((s) => s.x))} × ${span(squares.map((s) => s.y))} squares`),
      summaryOf(kindsAmong(ids)),
      trapNoteFor(ids),
      h('label.field', {}, h('span', {}, 'Floor'), floor),
      h('label.field', {}, h('span', {}, 'Roof'), roof),
      ...wallLookRows({ ...(has({ style }) && { style }), ...(has({ thickness }) && { thickness }) }, (patch) => { if (!has(patch)) change({ command: setWallLook(walls, patch), ground: [] }); }),
      turnRow(),
      deleteAll(ids));
  }

  function roofSection(roofIds: string[]): HTMLElement {
    const groups = roofIds.map((id) => roofGroupById(app.doc, id)!);
    const material = h('select', { dataset: { roofMaterial: '' } }, ...ROOF_MATERIALS.map((m) => h('option', { value: m }, ROOF_LABELS[m])));
    material.value = groups[0].material;
    material.addEventListener('change', () => {
      const c = setRoofMaterial(app.doc, roofIds, material.value as RoofMaterial);
      if (!c) return;
      app.history.apply(c);
      // A roof that now matches its neighbour joins it, and the joined roof may go by another id: keep it selected.
      const firsts = groups.map((g) => g.squares[0]);
      app.select(roofGroups(app.doc).filter((g) => firsts.some((i) => g.squares.includes(i))).map((g) => g.id));
      app.refresh();
      render();
    });
    return h('section', {}, h('h2', {}, roofIds.length > 1 ? `${roofIds.length} roofs` : 'Roof'),
      h('label.field', {}, h('span', {}, 'Material'), material),
      h('button.danger', { type: 'button', dataset: { action: 'remove-roof' }, onclick: () => {
        const c = setRoofMaterial(app.doc, roofIds, null);
        if (c) apply(c);
        app.select([]);
      } }, roofIds.length > 1 ? 'Remove roofs' : 'Remove roof'));
  }

  function mapSection(): HTMLElement {
    const name = h('input', { type: 'text', value: app.doc.name });
    name.addEventListener('change', () => {
      const from = app.doc.name, to = name.value.trim() || 'Untitled map';
      if (to !== from) apply({ label: 'Rename map', do: (d) => void (d.name = to), undo: (d) => void (d.name = from) });
    });
    return h('section', {}, h('h2', {}, 'Map'), h('label.field', {}, h('span', {}, 'Name'), name),
      h('div.map-size', {}, h('span', {}, `${app.doc.width} × ${app.doc.height} squares`),
        h('button', { type: 'button', dataset: { action: 'map-size' }, onclick: () => void showMapSizeWindow(app) }, 'Map size…')));
  }

  /** "Layer": the object layer the selected objects, areas and paths sit on; changing it moves them there (one step). */
  function layerField(): HTMLElement | null {
    const doc = app.doc, ids = new Set(app.selected());
    const items = [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].filter((x) => ids.has(x.id)).map((x) => x.id);
    if (!items.length) return null;
    const on = new Set(items.map((id) => layerOfItem(doc, id)?.id));
    const several = on.size > 1;
    const select = h('select', { dataset: { layerSelect: '' } },
      several ? h('option', { value: '', disabled: true }, 'Several layers') : null,
      ...objectLayers(doc).reverse().map((l) => h('option', { value: l.id }, l.name)));
    select.value = several ? '' : [...on][0] ?? '';
    select.addEventListener('change', () => {
      if (select.value) apply(moveToLayer(items, select.value));
    });
    return h('label.field', {}, h('span', {}, 'Layer'), select);
  }

  /** The state of the map's history the panel was last drawn for. No two histories ever have the same. */
  let drawn = 0;

  /** The controls of the panel that are what `el` is, by their data attributes: two sections can each have one. */
  const alike = (el: HTMLElement) => [...body.querySelectorAll<HTMLElement>(el.tagName)].filter((x) => JSON.stringify(x.dataset) === JSON.stringify(el.dataset));

  /** Whether the last thing pressed was a key. `:focus-visible` can't tell: a list matches it after a click too. The panel is there as long as the window. */
  let byKeys = false;
  window.addEventListener('keydown', () => { byKeys = true; }, true);
  window.addEventListener('pointerdown', () => { byKeys = false; }, true);

  /**
   * Remembers the control in the panel that is worked by keys, and gives back what focuses the one drawn in its place.
   * After a choice with the mouse nothing gets the focus: a list would keep Delete and the other keys meant for the map.
   */
  function keepFocus(): () => void {
    const el = document.activeElement as HTMLElement | null;
    if (!byKeys || !el || !body.contains(el) || !Object.keys(el.dataset).length) return () => {};
    const before = alike(el), at = before.indexOf(el);
    return () => {
      const now = alike(el);
      if (now.length === before.length) now[at].focus({ preventScroll: true });
    };
  }

  function render(): void {
    const begun = app.history.revision, refocus = keepFocus();
    draw();
    // Taking away a box with a half-typed value records that value, too late for what was drawn. Once more is enough: nobody has typed in the new boxes.
    if (app.history.revision !== begun) draw();
    refocus();
  }

  function draw(): void {
    drawn = app.history.revision;
    const selection = selectionSection();
    const layer = selection && layerField();
    // Below the heading, or for a room below what it says of it: with its floor and roof.
    if (selection && layer) selection.insertBefore(layer, selection.querySelector('[data-room-floor-now]')?.parentElement ?? selection.children[1] ?? null);
    body.replaceChildren(...[toolSection(), selection, mapSection()].filter((x): x is HTMLElement => !!x));
  }

  app.on('tool', render);
  app.on('selection', render);
  app.on('doc', render);
  app.on('keys', render);
  app.library.onChange(() => (sliding ? (staleAfterSlide = true) : render()));
  // Undo and Redo can change map settings shown here (e.g. Borders). A save changes nothing here, and must not take away the box being typed in.
  app.on('history', () => { if (app.history.revision !== drawn) render(); });
  app.settings.onChange((_s, changed) => { if (changed.has('snap')) render(); });
  app.on('layer', render);     // the Paint section's Erase and slot follow the target layer
  watchMap?.(render);
  return h('aside.panel.properties', {}, top, body);
}

/** The ground room floors are painted on: the paint layer used last (none yet: every slot is free). */
function floorGround(app: App): GroundState | undefined {
  const layer = app.layerTarget('paint');
  return layer?.kind === 'paint' ? layer.ground : undefined;
}
