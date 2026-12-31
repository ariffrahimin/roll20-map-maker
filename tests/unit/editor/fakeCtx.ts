import { AssetLibrary } from '../../../src/assets/library';
import { afterLayersChanged, claimLayer, initialMemory, remember } from '../../../src/editor/layerTargets';
import { StepPicks } from '../../../src/editor/stepPicks';
import { FIRST_KEYS, Keymap } from '../../../src/editor/keymap';
import { Writing } from '../../../src/editor/writing';
import { placedNotice, type HandPicture, type ObjectLook, type ToolContext } from '../../../src/editor/tools/tool';
import { layerById } from '../../../src/model/layers';
import { History, type FloorStep } from '../../../src/model/history';
import { houseOf, type Floor, type House } from '../../../src/model/house';
import { createMap } from '../../../src/model/mapDoc';
import { watchOpenings } from '../../../src/model/openings';
import { pruneSelection } from '../../../src/model/selection';
import type { Placement } from '../../../src/model/placement';
import { placeArea } from '../../../src/model/scatterPlace';
import type { Layer, LayerKind, MapDoc, MapPath, ScatterArea, Vec2, WallKind } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';

const noPlatform = {} as Platform;
const keys = new Keymap(FIRST_KEYS, false);

/** `floors`: the building that `doc` is in, for houses with floors. */
export async function fakeCtx(doc: MapDoc = createMap({ width: 10, height: 10 }), floors: Floor[] = []) {
  const lib = new AssetLibrary(noPlatform, async () => null);
  await lib.loadStarter();
  const calls = { snap: true, groundDirty: 0, needTexture: 0, settings: 0, refresh: 0, preview: null as Vec2[] | null, previewKind: null as WallKind | null, previewWidth: undefined as number | undefined, selected: [] as string[], previewRect: null as { x: number; y: number; w: number; h: number } | null, previewLook: null as string | null, previewCircle: null as { x: number; y: number; r: number } | null, previewCells: null as Uint8Array | null, previewCopy: null as object | null, copyAt: null as Vec2 | null, marksMove: false, marks: null as Placement | null, previewPicture: null as HandPicture | null, previewLabel: null as { text: string; at: Vec2 } | null, previewDot: null as Vec2 | null, previewObject: null as ObjectLook[] | null, previewPath: null as MapPath | null, pathHandles: null as Vec2[] | null, shifted: null as { ids: string[]; by: Vec2; as?: ReadonlyMap<string, ScatterArea> } | null, hover: null as string | null, notices: [] as string[], blocked: null as string | null, editing: null as string | null, allFloors: true, others: [] as FloorStep[][], deleted: 0 };
  const history = new History(doc);
  // The selected and last-used layers, kept as the App keeps them.
  let mem = initialMemory(doc);
  let layersBefore: readonly Layer[] = doc.layers;
  history.onChange(() => {
    mem = afterLayersChanged(doc, mem, layersBefore);
    layersBefore = doc.layers;
  });
  const picks = new StepPicks();
  /** Undo and Redo as the App does them, with the selection. */
  const step = (way: 'undo' | 'redo') => () => {
    const now = calls.selected, last = history.top, still = watchOpenings(doc, now);
    if (history[way]()) calls.selected = pruneSelection(doc, picks.back(way === 'undo' ? last : history.top, way, now) ?? still(now));
  };
  const ctx: ToolContext & { calls: typeof calls; undo: () => void; redo: () => void; layerId: () => string; selectLayer: (id: string) => void } = {
    doc,
    history,
    lib,
    calls,
    undo: step('undo'),
    redo: step('redo'),
    markGroundDirty: () => void calls.groundDirty++,
    refresh: () => void calls.refresh++,
    setPreviewWall: (pts, kind, width) => { calls.preview = pts; calls.previewKind = pts && kind; calls.previewWidth = width; },
    setPreviewRect: (r, look) => { calls.previewRect = r; calls.previewLook = r ? look ?? 'paint' : null; },
    setPreviewCircle: (c) => void (calls.previewCircle = c),
    setPreviewCells: (m) => void (calls.previewCells = m),
    setPreviewCopy: (o, marks) => { calls.previewCopy = o; calls.copyAt = null; calls.marksMove = !!marks; calls.marks = marks ?? null; },
    setPreviewPicture: (p) => void (calls.previewPicture = p),
    movePreviewCopy: (d) => void (calls.copyAt = d),
    setPreviewLabel: (l) => void (calls.previewLabel = l),
    setPreviewObject: (o) => void (calls.previewObject = o),
    setPreviewDot: (p) => void (calls.previewDot = p),
    settingsChanged: () => void calls.settings++,
    setPreviewPath: (p) => void (calls.previewPath = p),
    setPathHandles: (pts) => void (calls.pathHandles = pts),
    shiftAreas: (s) => void (calls.shifted = s && { ...s, ids: [...s.ids] }),
    setHover: (id) => void (calls.hover = id),
    pxPerSquare: () => 70,
    select: (ids: string[]) => void (calls.selected = ids),
    selected: () => calls.selected,
    useLayer: (kind: LayerKind, opts?: { select?: boolean }) => {
      const r = claimLayer(doc, history, mem, kind, opts?.select ?? true);
      mem = r.mem;
      if (r.notice) ctx.notify(r.notice, r.blocked);
      return r.layer;
    },
    free: (alt) => alt === calls.snap,
    keyAction: (e) => keys.actionFor(e),
    notify: (text, blocked) => { calls.notices.push(text); calls.blocked = blocked ?? null; },
    needTexture: () => void calls.needTexture++,
    layerId: () => mem.selected,
    selectLayer: (id: string) => {
      const l = layerById(doc, id);
      if (l) mem = remember(mem, l);
    },
    applyPlaced: (p) => {
      if ('notice' in p) {
        ctx.notify(p.notice, p.blocked);
        return false;
      }
      for (const { id, command } of p.others ?? []) command.do(floors.find((f) => f.id === id)!.doc!);
      if (p.others) calls.others.push(p.others);
      history.apply(p.command);
      picks.note(p.command, calls.selected, p.ids);
      calls.groundDirty += p.ground.length;
      calls.selected = p.ids;
      calls.refresh++;
      const says = placedNotice(doc, p);
      if (says) calls.notices.push(says);
      return true;
    },
    applyDelete: (c) => { calls.deleted++; ctx.applyPlaced({ command: c, ids: [], ground: [] }); },
    along: (): House | null => {
      const here = floors.find((f) => f.doc === doc);
      return here && calls.allFloors ? houseOf(floors, here.id, calls.selected) : null;
    },
    // No typefaces here: each letter is half as wide as high.
    nameBox: (n) => ({ w: Math.max(1, ...n.text.split('\n').map((l) => l.length)) * 0.5 * n.size, h: n.text.split('\n').length * n.size }),
    editText: (id) => void (calls.editing = id),
    get writing() { return writing; },
    instancesOf: (id: string) => {
      const a = doc.scatter?.find((x) => x.id === id);
      return a ? placeArea(doc, a, lib) : [];
    },
  };
  const writing = new Writing(ctx);
  return ctx;
}

export const ptr = (x: number, y: number, mods: Partial<{ shift: boolean; alt: boolean; mod: boolean; button: number; held: boolean }> = {}) => ({
  grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0, shift: false, alt: false, mod: false, ...mods,
});
export const key = (k: string, mods: Partial<KeyboardEventInit & Pick<KeyboardEvent, 'getModifierState'>> = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, getModifierState: () => false, ...mods }) as unknown as KeyboardEvent;
