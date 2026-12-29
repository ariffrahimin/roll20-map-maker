import type { AssetLibrary } from '../../assets/library';
import { isGmItem } from '../../model/gmLayer';
import { playersMap } from '../../model/secrets';
import { addArea, addObject, batch, deleteArea, paintArea } from '../../model/commands';
import type { Command } from '../../model/history';
import { brushCells, emptyMask, isEmpty, maskAt, readCells, stamp, unionRect, writeCells, type CellRect } from '../../model/scatterMask';
import { drawZ, placeArea, type ScatterInstance } from '../../model/scatterPlace';
import { DEFAULT_SETTINGS } from '../../model/scatterPresets';
import type { AssetId, MapDoc, PlacedObject, ScatterArea, ScatterPick, ScatterPreset, Vec2 } from '../../model/types';
import { versionOf } from '../../model/variants';
import { isOpen, itemLayer, openInOrder } from '../../model/layers';
import { pruneSelection } from '../../model/selection';
import { CLICK_SLOP, newId, stepped, type Tool, type ToolContext, type ToolPointer } from './tool';

export type ScatterSettings = { preset: ScatterPreset; picks: ScatterPick[]; density: number; sizeMin: number; sizeMax: number };

/** The brush's diameter in squares. */
export const SCATTER_BRUSH = { min: 0.5, max: 10, step: 0.5 };

/** The last area in `doc.scatter` whose mask holds `p` (later areas draw on top). */
export function areaAt(doc: MapDoc, p: Vec2): ScatterArea | null {
  const areas = openInOrder(doc, doc.scatter ?? []);
  for (let i = areas.length - 1; i >= 0; i--) if (maskAt(doc, areas[i].mask, p)) return areas[i];
  return null;
}

/** The props to break an area apart into: as the players' map shows them, or a path that only the GM sees would leave a clearing there for good. */
export function propsApart(doc: MapDoc, area: ScatterArea, lib: AssetLibrary): ScatterInstance[] {
  return placeArea(isGmItem(doc, area) ? doc : playersMap(doc), area, lib);
}

/**
 * One undo step that removes the area and adds its props as ordinary objects, keeping their
 * pos, rotation, scale and flip. They go below every existing object, stacked as the scatter
 * layer drew them.
 */
export function breakApart(doc: MapDoc, area: ScatterArea, instances: ScatterInstance[]): Command {
  const minZ = doc.objects.length ? Math.min(...doc.objects.map((o) => o.z)) : 0;
  const n = instances.length;
  const drawn = [...instances].sort((a, b) => drawZ(a.key) - drawZ(b.key));
  const objects: PlacedObject[] = drawn.map((i, k) => ({
    id: newId(), asset: i.asset, pos: { ...i.pos }, rotation: i.rotation, scale: i.scale, flipX: i.flipX, z: minZ - n + k,
    variant: versionOf(i.asset, `${area.id}:${i.key}`),
    ...(area.layer !== undefined ? { layer: area.layer } : {}),
  }));
  return batch('Break apart', [deleteArea(area.id), ...objects.map(addObject)]);
}

/** An area a stroke changes. */
type Target = {
  /** The whole mask as it was before the stroke. */
  before: Uint8Array;
  /** Cells the stroke has changed so far (a bound, not exact). */
  rect: CellRect | null;
};

type Stroke = {
  value: 0 | 1;
  /** Alt with nothing selected: cut every area the brush passes over. */
  cutAll: boolean;
  /** Area id -> what it was before the stroke. Without `cutAll`, only these areas are painted. */
  targets: Map<string, Target>;
  /** The new area being painted (it is on the map, but not in history, until the stroke ends). */
  created: { id: string; hadScatter: boolean } | null;
  last: Vec2;
};

/**
 * Paints scatter areas. A click selects the area under the pointer; a drag paints, live:
 * a new area with nothing selected, growing the selected area otherwise, and with Alt it
 * cuts. Each stroke is one undo step (none if it changed nothing).
 */
export class ScatterTool implements Tool {
  readonly id = 'scatter';
  /** What a new area gets. A private copy: DEFAULT_SETTINGS is shared. */
  settings: ScatterSettings = copySettings(DEFAULT_SETTINGS);
  /** Brush diameter in squares. */
  brush = 2;

  private press: { grid: Vec2; screen: Vec2; alt: boolean } | null = null;
  private stroke: Stroke | null = null;
  /** Where the brush's circle shows. */
  private pointer: Vec2 | null = null;

  constructor(private ctx: ToolContext) {}

  /** These pictures are no longer in the Library: the next area goes without them, and with nothing left gets the first choice. */
  letGoOf(gone: ReadonlySet<AssetId>): void {
    const picks = this.settings.picks.filter((p) => !gone.has(p.asset));
    if (picks.length === this.settings.picks.length) return;
    this.settings = picks.length ? { ...this.settings, picks } : { ...this.settings, preset: DEFAULT_SETTINGS.preset, picks: copySettings(DEFAULT_SETTINGS).picks };
  }

  onPointerDown(e: ToolPointer): void {
    // A stroke whose release never arrived (e.g. lost to Alt+Tab) ends here, as its own step.
    if (this.stroke) this.commitPending();
    this.showBrush(e.grid);
    if (e.button !== 0) return;
    this.press = { grid: e.grid, screen: e.screen, alt: e.alt };
  }

  onPointerMove(e: ToolPointer): void {
    this.showBrush(e.grid);
    const press = this.press;
    if (!press) return;
    if (!this.stroke) {
      if (Math.hypot(e.screen.x - press.screen.x, e.screen.y - press.screen.y) < CLICK_SLOP) return;
      if (!this.begin(press.alt)) {
        this.press = null;
        return;
      }
      this.lineTo(e.grid, new Set(this.stampAt(press.grid)));
      return;
    }
    this.lineTo(e.grid);
  }

  onPointerUp(_e: ToolPointer): void {
    if (this.stroke) {
      this.commitPending();
      return;
    }
    const press = this.press;
    this.press = null;
    if (!press) return;
    const area = areaAt(this.ctx.doc, press.grid);
    this.ctx.select(area ? [area.id] : []);
  }

  onKey(k: KeyboardEvent): boolean {
    if (k.key === 'Escape') {
      if (this.stroke) this.restore();
      else this.ctx.select([]);
      this.press = null;
      return true;
    }
    const action = this.ctx.keyAction(k);
    if (action !== 'smaller' && action !== 'bigger') return false;
    this.brush = stepped(this.brush, action, SCATTER_BRUSH);
    if (this.pointer) this.showBrush(this.pointer);
    this.ctx.settingsChanged();
    return true;
  }

  /** Records the stroke in progress as one undo step (nothing if it changed nothing). Never drops work. */
  commitPending(): boolean {
    this.press = null;
    const s = this.stroke;
    this.stroke = null;
    if (!s) return false;
    const { doc, history } = this.ctx;
    if (s.created) {
      const area = this.takeCreated(s.created);
      if (!isEmpty(area.mask)) {
        history.apply(addArea(area));
        this.ctx.select([area.id]);
      }
      this.ctx.refresh();
      return false;
    }
    const cmds: Command[] = [];
    const removed: string[] = [];
    for (const [id, t] of s.targets) {
      const area = doc.scatter?.find((a) => a.id === id);
      if (!area || !t.rect) continue;
      const before = readCells(doc, t.before, t.rect);
      const after = readCells(doc, area.mask, t.rect);
      if (sameBytes(before, after)) continue;
      cmds.push(paintArea(id, t.rect, before, after));
      if (s.value === 0 && isEmpty(area.mask)) {
        cmds.push(deleteArea(id));
        removed.push(id);
      }
    }
    if (s.cutAll) {
      if (cmds.length) history.apply(batch('Cut areas', cmds));
    } else if (cmds.length === 1) {
      history.apply(cmds[0]);
    } else if (cmds.length) {
      history.apply(batch('Cut scatter area', cmds));
    }
    if (removed.length) this.ctx.select(this.ctx.selected().filter((id) => !removed.includes(id)));
    this.ctx.refresh();
    return false;
  }

  /** A press that may still be a click stays one. */
  land(): void {
    if (!this.stroke) return;
    const ids = this.ctx.selected(), added = !!this.stroke.created;
    this.commitPending();
    // A new area is picked when it lands, but the key is for what was picked before.
    if (added) this.ctx.select(ids);
  }

  /** A tool switch keeps the paint. */
  cancel(): void {
    this.commitPending();
    this.onPointerLeave();
  }

  onPointerLeave(): void {
    this.pointer = null;
    this.ctx.setPreviewCircle(null);
  }

  private selectedArea(): ScatterArea | null {
    const areas = this.ctx.doc.scatter ?? [];
    for (const id of pruneSelection(this.ctx.doc, this.ctx.selected())) {
      const a = areas.find((x) => x.id === id);
      if (a) return a;
    }
    return null;
  }

  private showBrush(p: Vec2): void {
    this.pointer = p;
    this.ctx.setPreviewCircle({ x: p.x, y: p.y, r: this.brush / 2 });
  }

  /** Starts a stroke; false (and the press is dropped) when the object layer for a new area is hidden or locked. */
  private begin(alt: boolean): boolean {
    const doc = this.ctx.doc;
    const selected = this.selectedArea();
    const s: Stroke = { value: alt ? 0 : 1, cutAll: alt && !selected, targets: new Map(), created: null, last: this.press!.grid };
    if (selected) {
      s.targets.set(selected.id, { before: selected.mask.slice(), rect: null });
    } else if (!alt) {
      const layer = this.ctx.useLayer('objects');
      if (!layer) return false;
      const st = this.settings;
      const area: ScatterArea = {
        id: newId(), preset: st.preset, picks: st.picks.map((p) => ({ ...p })), density: st.density, sizeMin: st.sizeMin, sizeMax: st.sizeMax,
        seed: crypto.getRandomValues(new Uint32Array(1))[0], mask: emptyMask(doc), layer: layer.id,
      };
      s.created = { id: area.id, hadScatter: 'scatter' in doc };
      (doc.scatter ??= []).push(area);
      s.targets.set(area.id, { before: emptyMask(doc), rect: null });
    }
    this.stroke = s;
    return true;
  }

  /** Stamps along the segment from the last stamp to `p`, then shows the changed areas (and those in `changed` already). */
  private lineTo(p: Vec2, changed = new Set<string>()): void {
    const s = this.stroke!;
    const { last } = s;
    const dist = Math.hypot(p.x - last.x, p.y - last.y);
    const steps = Math.ceil(dist / Math.max(0.05, this.brush / 4));
    for (let i = 1; i <= steps; i++) {
      for (const id of this.stampAt({ x: last.x + ((p.x - last.x) * i) / steps, y: last.y + ((p.y - last.y) * i) / steps })) changed.add(id);
    }
    s.last = p;
    if (!changed.size) return;
    // A new object per changed area tells the renderer to place it again; other areas keep theirs.
    const areas = this.ctx.doc.scatter!;
    areas.forEach((a, i) => {
      if (changed.has(a.id)) areas[i] = { ...a };
    });
    this.ctx.refresh();
  }

  /** One brush stamp on every target (every area, when cutting all). Returns the ids it changed. */
  private stampAt(p: Vec2): string[] {
    const s = this.stroke!;
    const doc = this.ctx.doc;
    const rect = brushCells(doc, p, this.brush);
    if (!rect) return [];
    const out: string[] = [];
    for (const area of doc.scatter ?? []) {
      let t = s.targets.get(area.id);
      if (!t && !(s.cutAll && isOpen(itemLayer(doc, area)))) continue;
      const before = readCells(doc, area.mask, rect);
      stamp(doc, area.mask, p, this.brush, s.value);
      if (sameBytes(before, readCells(doc, area.mask, rect))) continue;
      if (!t) {
        // First change to this area: keep how it was.
        const whole = area.mask.slice();
        writeCells(doc, whole, rect, before);
        t = { before: whole, rect: null };
        s.targets.set(area.id, t);
      }
      t.rect = unionRect(t.rect, rect);
      out.push(area.id);
    }
    return out;
  }

  /** Esc mid-stroke: puts every changed mask back and drops a new area. */
  private restore(): void {
    const s = this.stroke!;
    this.stroke = null;
    const doc = this.ctx.doc;
    if (s.created) {
      this.takeCreated(s.created);
    } else {
      const areas = doc.scatter ?? [];
      areas.forEach((a, i) => {
        const t = s.targets.get(a.id);
        if (!t?.rect) return;
        writeCells(doc, a.mask, t.rect, readCells(doc, t.before, t.rect));
        areas[i] = { ...a };
      });
    }
    this.ctx.refresh();
  }

  /** Takes the stroke's new area off the map (without history) and returns it. */
  private takeCreated(c: { id: string; hadScatter: boolean }): ScatterArea {
    const doc = this.ctx.doc;
    const areas = doc.scatter!;
    const i = areas.findIndex((a) => a.id === c.id);
    const [area] = areas.splice(i, 1);
    if (!c.hadScatter && areas.length === 0) delete doc.scatter;
    return area;
  }
}

function copySettings(s: ScatterSettings): ScatterSettings {
  return { ...s, picks: s.picks.map((p) => ({ ...p })) };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
