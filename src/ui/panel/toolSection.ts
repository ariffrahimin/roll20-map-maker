import type { App } from '../../app';
import { SOFT_RADIUS, type PaintMode, type SquareShape } from '../../editor/tools/brushTool';
import type { RoofMaterial } from '../../model/roofs';
import { CAVE_WIDTH } from '../../editor/tools/caveBrush';
import type { RoomShape } from '../../editor/tools/roomTool';
import { CLICK_A_WALL } from '../../editor/tools/wallTool';
import { isOpenGround } from '../../model/floors';
import { floorSlotFor } from '../../model/floorSlot';
import type { GroundState, WallKind } from '../../model/types';
import { h } from '../dom';
import { pictureName, shownName } from '../libraryFilter';
import { thumbnailUrl } from '../thumbnails';
import { baseLayer } from '../../model/layers';
import { brushKeys, groundOptions, roofOptions, segmented, slider, squares, turnRow, wallLookRows, type Panel } from './fields';
import { nextLightSection } from './lightSection';
import { newPathSection } from './pathSection';
import { newScatterSection } from './scatterSection';
import { textToolSection } from './textSection';

/** The settings of the tool in use. */
export function toolSection(p: Panel): HTMLElement | null {
  const { app } = p;
  const t = app.activeTool.id;
  if (t === 'path') return newPathSection(p);
  if (t === 'scatter') return newScatterSection(p);
  if (t === 'text') return textToolSection(p);
  if (t === 'brush') {
    const b = app.tools.brush;
    const target = app.layerTarget('paint');
    const upper = target?.kind === 'paint' && target !== baseLayer(app.doc);
    const open = target?.kind === 'paint' && !!target.ground && isOpenGround(app.doc, target.ground);
    const slotAsset = (target?.kind === 'paint' && !(open && b.slot === 0) ? target.ground?.slots[b.slot] : null) ?? null;
    // Erase lowers an upper layer's coverage and opens an open floor; another base layer has none to lower.
    const opRow = upper || open ? segmented<'paint' | 'erase'>(p, 'brushOp', [['paint', 'Paint'], ['erase', 'Erase']], b.erase ? 'erase' : 'paint', (v) => (b.erase = v === 'erase')) : null;
    const texture = slotAsset ? app.library.get(slotAsset) : null;
    const painting = h('p.painting', { dataset: { painting: '' } }, ...(texture ? [h('img', { src: thumbnailUrl(app.library, texture.id), alt: '', draggable: false }), shownName(texture)] : ['Choose a texture on the left']));
    const modeRow = segmented<PaintMode>(p, 'paintMode', [['squares', 'Squares'], ['soft', 'Soft brush']], b.mode, (v) => (b.mode = v));
    if (b.mode === 'soft') {
      return h('section', {}, h('h2', {}, 'Paint'), opRow, modeRow, painting,
        slider('Brush size', b.radius, SOFT_RADIUS.min, SOFT_RADIUS.max, SOFT_RADIUS.step, (v) => (b.radius = v), squares),
        slider('Strength', b.strength, 0.05, 1, 0.05, (v) => (b.strength = v)),
        slider('Hardness', b.hardness, 0, 1, 0.05, (v) => (b.hardness = v)),
        brushKeys(p) ? h('p.hint', {}, brushKeys(p)) : null);
    }
    const shapeRow = segmented<SquareShape>(p, 'squareShape', [['pencil', 'Pencil'], ['rect', 'Rectangle'], ['fill', 'Fill']], b.shape, (v) => (b.shape = v));
    const how: Record<SquareShape, string> = {
      pencil: 'Click or drag to paint whole squares. Shift-click draws a straight line from the last square.' + brushKeys(p),
      rect: 'Drag a box; every square inside is painted when you let go. Esc cancels.',
      fill: 'Click a square to paint every connected square of the same texture.',
    };
    return h('section', {}, h('h2', {}, 'Paint'), opRow, modeRow, painting, shapeRow,
      b.shape === 'pencil'
        ? h('div.field', {}, h('span', {}, 'Brush size'), segmented<'1' | '2' | '3'>(p, 'squareSize', [['1', '1'], ['2', '2'], ['3', '3']], String(b.squareSize) as '1' | '2' | '3', (v) => (b.squareSize = Number(v) as 1 | 2 | 3)))
        : null,
      h('p.hint', {}, how[b.shape]));
  }
  if (t === 'wall') {
    const w = app.tools.wall;
    const back = p.hints('delete').map((k) => `, ${k} to take back the last point`).join('');
    const hint = w.kind === 'wall'
      ? `Click to add points, double-click or Enter to finish${back}, Esc to cancel. Click the first point again to close the wall. Hold Alt to ${app.settings.get().snap ? 'place freely' : 'snap to the grid'}. Click a door, window or opening to make it wall again.`
      : `${CLICK_A_WALL[w.kind]}.`;
    const kinds: [WallKind, string][] = [['wall', 'Wall'], ['door', 'Door'], ['window', 'Window'], ['opening', 'Opening'], ['secret', 'Secret door']];
    return h('section', {}, h('h2', {}, 'Walls'),
      h('div.segmented.cols-3', {}, ...kinds.map(([k, label]) => h('button', {
        type: 'button', className: w.kind === k ? 'active' : '', dataset: { kind: k },
        onclick: () => { w.kind = k; p.render(); },
      }, label))),
      ...wallLookRows(p, w.look, (patch) => (w.look = { ...w.look, ...patch })),
      h('p.hint', {}, hint));
  }
  if (t === 'room') {
    const r = app.tools.room;
    const cave = r.shape === 'cave';
    const floor = h('select', { dataset: { roomFloor: '' } },
      h('option', { value: '' }, 'No floor'),
      ...groundOptions(app));
    const chosen = cave ? r.caveFloor : r.floor;
    floor.value = chosen ?? '';
    floor.addEventListener('change', () => { r[cave ? 'caveFloor' : 'floor'] = floor.value || null; p.render(); });
    const shapes = segmented<RoomShape>(p, 'roomShape', [['box', 'Box'], ['shape', 'Shape'], ['cave', 'Cave']], r.shape, (v) => (r.shape = v));
    const noSlot = chosen && floorGround(app) && !floorSlotFor(app.doc, chosen, floorGround(app))
      ? h('p.warning', {}, "This layer already has 8 textures, so this floor can't be added. Pick one that is on the map, or No floor.") : null;
    if (cave) {
      const brush = slider('Brush size', r.caveWidth, CAVE_WIDTH.min, CAVE_WIDTH.max, CAVE_WIDTH.step, (v) => (r.caveWidth = v), squares);
      brush.querySelector('input')!.setAttribute('data-cave-width', '');
      const fill = !!app.doc.cave?.fill;
      return h('section', {}, h('h2', {}, 'Rooms'), shapes,
        h('label.field', {}, h('span', {}, 'Floor'), floor),
        brush,
        h('div.field', {}, h('span', {}, 'Rock around caves'),
          segmented<'edge' | 'fill'>(p, 'caveRock', [['edge', 'Edge only'], ['fill', 'Fill the map']], fill ? 'fill' : 'edge', (v) => r.fillMap(v === 'fill'))),
        h('p.hint', {}, `Drag to dig a cave. Alt-drag fills rock back in.${brushKeys(p)} Caves stop at room walls: join them with a door or an opening.`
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
      : `Click the corners; walls run straight across or down. Enter, double-click or click the first corner to finish.${p.hints('delete').map((k) => ` ${k} takes back the last corner.`).join('')} Esc cancels.`;
    return h('section', {}, h('h2', {}, 'Rooms'),
      shapes,
      h('label.field', {}, h('span', {}, 'Floor'), floor),
      h('label.field', {}, h('span', {}, 'Roof'), roof),
      roofHint,
      ...wallLookRows(p, r.look, (patch) => (r.look = { ...r.look, ...patch })),
      h('p.hint', {}, hint),
      noSlot);
  }
  if (t === 'light') return app.doc.lights.some((l) => app.selected().includes(l.id)) ? null : nextLightSection(p);
  if (app.tools.select.setDown) return h('section', {}, h('h2', {}, 'Select'), h('p.hint', { dataset: { setDown: '' } }, 'Click to set it down, Shift-click to keep it in the hand. Esc puts it away.'), turnRow(p));
  const inHand = app.tools.select.placeAsset;
  if (inHand) return h('section', {}, h('h2', {}, pictureName(app.library, inHand)), h('p.hint', {}, 'Click the map to place the object. Hold Shift to place more. Esc stops placing.'), turnRow(p));
  return h('section', {}, h('h2', {}, 'Select'), h('p.hint', {},
    "Click something to pick it, or drag a box round several. Double-click picks a whole room, Alt-click what lies beneath. Drag to move; drag a room's wall to make it larger or smaller."));
}

/** The ground room floors are painted on: the paint layer used last (none yet: every slot is free). */
function floorGround(app: App): GroundState | undefined {
  const layer = app.layerTarget('paint');
  return layer?.kind === 'paint' ? layer.ground : undefined;
}
