import type { AssetLibrary } from '../../assets/library';
import type { ActionId } from '../keymap';
import type { Writing } from '../writing';
import type { Command, History } from '../../model/history';
import type { House } from '../../model/house';
import { type Refusal, roofsLayer } from '../../model/layers';
import type { GroundRect } from '../../model/mapDoc';
import type { Placed } from '../../model/placeItems';
import type { Placement } from '../../model/placement';
import type { RoomOutline } from '../../model/roomClip';
import type { ScatterInstance } from '../../model/scatterPlace';
import type { Square } from '../../model/squares';
import type { Layer, LayerKind, MapDoc, MapName, MapPath, PlacedObject, ScatterArea, Vec2, WallKind } from '../../model/types';

/** How a rectangle looks: dragged, about to be painted or built, or picking what is inside; or the squares under the brush, an outline without a fill. */
export type PreviewLook = 'paint' | 'select' | 'brush';

/** How an object looks before it is on the map. The id is the one it will be placed with: its version comes from that. */
export type ObjectLook = Pick<PlacedObject, 'id' | 'asset' | 'pos' | 'rotation' | 'scale' | 'flipX'>;

/** A saved room's picture as it lies in the hand: it shows its whole small map, `w` × `h` squares from 0, 0, put as `turned` says. */
export interface HandPicture { url: string; w: number; h: number; turned?: Placement }

/** Scatter areas drawn elsewhere than they lie while they are dragged: moved by `by` squares, and those in `as` from what stands there instead of the map's own. */
export interface AreaShift { ids: ReadonlySet<string>; by: Vec2; as?: ReadonlyMap<string, ScatterArea> }

/** What tools may touch. The App implements this; tests use a fake. */
export interface ToolContext {
  readonly doc: MapDoc;
  readonly history: History;
  readonly lib: AssetLibrary;
  /** A paint layer's weights changed (`layerId` missing: every paint layer). */
  markGroundDirty(rect?: GroundRect, layerId?: string): void;
  refresh(): void;
  /** A wall being drawn, or what a click makes of a piece of one (or null to clear it); `width` in squares is that of the wall a door is closed in. */
  setPreviewWall(points: Vec2[] | null, kind: WallKind, width?: number): void;
  /** Outline of a rectangle being dragged, or of the squares under the brush, in grid squares (or null to clear it). The look is 'paint' unless given. */
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null, look?: PreviewLook): void;
  /** Outline of the brush, centre and radius in grid squares (or null to clear it). */
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void;
  /** Outline of the cells brushed so far, 8 per square (or null to clear it). */
  setPreviewCells(mask: Uint8Array | null): void;
  /** Outline of rooms about to be set down, where they come from (or null to clear it). With `marks`, the marks of what is selected are shown turned as it says, and move with it. */
  setPreviewCopy(o: RoomOutline | null, marks?: Placement): void;
  /** A saved room's picture, faint beneath that outline and moving with it (or null to clear it). */
  setPreviewPicture(p: HandPicture | null): void;
  /** Shows that outline moved by `d` squares. */
  movePreviewCopy(d: Vec2): void;
  /** A small box of text beside grid point `at`, the same size at every zoom (or null to clear it). */
  setPreviewLabel(l: { text: string; at: Vec2 } | null): void;
  /** Objects about to be placed, half see-through above the map's own (or null to clear them). */
  setPreviewObject(o: ObjectLook[] | null): void;
  /** A dot on grid point `p`, the same size at every zoom: where the next point of a wall lands (or null to clear it). */
  setPreviewDot(p: Vec2 | null): void;
  /** A tool's setting changed from the keyboard: the panel shows it. */
  settingsChanged(): void;
  /** An unfinished path, drawn as a real one on top of the others (or null to clear it). */
  setPreviewPath(p: MapPath | null): void;
  /** Round handles at these points, in grid squares (or null to clear them). */
  setPathHandles(points: Vec2[] | null): void;
  /** Draws scatter areas, with their outlines, elsewhere than they lie, without placing their trees anew for every step (or null for where they lie); shown whole with the next `refresh`. */
  shiftAreas(s: AreaShift | null): void;
  /** A thin outline round what a click would take (or null to clear it). */
  setHover(id: string | null): void;
  /** Screen pixels per square at the current zoom. */
  pxPerSquare(): number;
  select(ids: string[]): void;
  selected(): string[];
  /** Applies a placement and selects what was placed; false, after a notice, when it can't be done. */
  applyPlaced(p: Placed): boolean;
  /** Applies `c`, which deletes what is picked. Of a house with floors that is only the open one; a button then does the same to the others. */
  applyDelete(c: Command): void;
  /** What goes along when what is picked is moved or turned: a house's other floors. Null when it is no whole house, when it has none, and when the GM wants the open floor alone. */
  along(): House | null;
  /**
   * The layer new things of this kind go on: selected unless `select` is false; an "Objects" layer is
   * added (its own undo step) when there is none. Null, after a notice, when it is hidden or locked.
   */
  useLayer(kind: LayerKind, opts?: { select?: boolean }): Layer | null;
  /** Whether placing and moving ignore the grid now, with or without Alt held: Alt does the opposite of the Snap setting. */
  free(alt: boolean): boolean;
  /** What a key press means now (see `src/editor/keymap.ts`). */
  keyAction(e: KeyboardEvent): ActionId | null;
  /** A short message over the map. `blocked`: the id of the locked or hidden layer it is about, which it then offers to open. */
  notify(text: string, blocked?: string): void;
  /** Paint was asked for where no texture is chosen: says so and shows the textures. */
  needTexture(): void;
  /** The size of a name's letters in squares, before it is turned. */
  nameBox(n: MapName): { w: number; h: number };
  /** Puts the cursor in the field of this name or note. */
  editText(id: string): void;
  /** The name or note that is being typed. */
  readonly writing: Writing;
  /** The props an area shows now (empty for an unknown area). */
  instancesOf(areaId: string): ScatterInstance[];
}

export interface ToolPointer {
  grid: Vec2;
  screen: Vec2;
  button: number;
  shift: boolean;
  alt: boolean;
  mod: boolean;
  /** Whether a button is down, or a finger or pen on the map. */
  held?: boolean;
}

export type ToolId = 'brush' | 'select' | 'wall' | 'room' | 'light' | 'scatter' | 'path' | 'text' | 'pan';

export interface Tool {
  readonly id: ToolId;
  onPointerDown(e: ToolPointer): void;
  onPointerMove(e: ToolPointer): void;
  onPointerUp(e: ToolPointer): void;
  /** Arrives after both of its clicks. */
  onDoubleClick?(e: ToolPointer): void;
  /** The pointer left the map: what follows it goes. */
  onPointerLeave?(): void;
  /** Whether Alt and Shift are held, at every key pressed or let go. */
  onAlt?(held: boolean, shift: boolean): void;
  /**
   * How the pointer looks over the map, as in CSS; a cross for tools without it. It is asked for once everything that
   * happened has reached the map, so this is also where Select outlines what a click would take.
   */
  cursor?(): string;
  /** Returns true when the key was handled. Otherwise it is for what is picked (see `picked.ts`). */
  onKey?(k: KeyboardEvent): boolean;
  /** The map or the selection changed outside the tool (undo, redo, a panel, a tool switch): update what it shows. */
  sync?(): void;
  /** Abandon any in-progress action without touching history. */
  cancel(): void;
  /** Drops the last point being drawn, and with the only one the drawing; false when nothing is being drawn. */
  takeBack?(): boolean;
  /** Whether points of a road, wall or outline are being drawn. */
  readonly drawing?: boolean;
  /** Finish (brush) or drop (wall) in-progress work before undo or redo. Returns true if it dropped unfinished work. `keepDrawing`, as for Redo: a road, wall or room that is only being drawn stays as it is. */
  commitPending(keepDrawing?: boolean): boolean;
  /**
   * Ends a stroke or drag where it is as letting go there would, as its own step, before a key acts on what is picked
   * (see `landTool`). A box and points clicked one by one stay, to go on with: nothing of them is on the map yet.
   */
  land?(): void;
  /** Before a save, an export, or another tool, map or size: finish what can stand on its own and leave the rest as it is. Tools without it do what `commitPending` does. */
  finishPending?(): void;
}

/** A brush size after one step bigger or smaller. */
export const stepped = (size: number, way: 'bigger' | 'smaller', { min, max, step }: { min: number; max: number; step: number }): number =>
  Math.min(max, Math.max(min, size + (way === 'bigger' ? step : -step)));

/** Screen pixels a press may move and still count as a click. */
export const CLICK_SLOP = 4;

/** Whether a press on `start` that is at `end` now is still a click. */
export const isClick = (ctx: ToolContext, start: Vec2, end: Vec2): boolean => Math.hypot(end.x - start.x, end.y - start.y) * ctx.pxPerSquare() < CLICK_SLOP;

/** Shows the box of squares between two corners, as far as it lies on the map, with its size beside the pointer at `at`; null clears both. */
export function showBox(ctx: ToolContext, box: { from: Square; to: Square } | null, at?: Vec2): void {
  let r: { x: number; y: number; w: number; h: number } | null = null;
  if (box) {
    const { from: a, to: b } = box, x = Math.max(0, Math.min(a.x, b.x)), y = Math.max(0, Math.min(a.y, b.y));
    const w = Math.min(ctx.doc.width, Math.max(a.x, b.x) + 1) - x, h = Math.min(ctx.doc.height, Math.max(a.y, b.y) + 1) - y;
    if (w > 0 && h > 0) r = { x, y, w, h };
  }
  ctx.setPreviewRect(r);
  ctx.setPreviewLabel(r && at ? { text: `${r.w} × ${r.h}`, at } : null);
}

/** What to say once `p` is applied, or null: a hidden roof that changed, layers whose things didn't come along, and what happened on other floors. `also` is what else there is to say, each without a full stop. */
export function placedNotice(doc: MapDoc, p: Exclude<Placed, Refusal>, also: string[] = []): string | null {
  const here: string[] = p.roofsHidden ? [`${roofsLayer(doc).name} is hidden`] : [], { stayed = [], says = [] } = p;
  if (stayed.length) here.push(`What is on ${[stayed.slice(0, -1).join(', '), ...stayed.slice(-1)].filter(Boolean).join(' and ')} stayed where it was`);
  here.push(...also);
  if (here.length + says.length < 2) return here[0] ?? says[0] ?? null;
  return [...here.map((s) => `${s}.`), ...says].join(' ');
}

export const newId = (): string => crypto.randomUUID();
