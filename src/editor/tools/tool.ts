import type { AssetLibrary } from '../../assets/library';
import type { ActionId } from '../keymap';
import type { History } from '../../model/history';
import type { GroundRect } from '../../model/mapDoc';
import type { RoomOutline } from '../../model/roomClip';
import type { ScatterInstance } from '../../model/scatterPlace';
import type { Layer, LayerKind, MapDoc, MapPath, Vec2, WallKind } from '../../model/types';

/** How a dragged rectangle looks: about to be painted or built, or picking what is inside. */
export type PreviewLook = 'paint' | 'select';

/** What tools may touch. The App implements this; tests use a fake. */
export interface ToolContext {
  readonly doc: MapDoc;
  readonly history: History;
  readonly lib: AssetLibrary;
  /** A paint layer's weights changed (`layerId` missing: every paint layer). */
  markGroundDirty(rect?: GroundRect, layerId?: string): void;
  refresh(): void;
  setPreviewWall(points: Vec2[] | null, kind: WallKind): void;
  /** Outline of a rectangle being dragged, in grid squares (or null to clear it). The look is 'paint' unless given. */
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null, look?: PreviewLook): void;
  /** Outline of the brush, centre and radius in grid squares (or null to clear it). */
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void;
  /** Outline of the cells brushed so far, 8 per square (or null to clear it). */
  setPreviewCells(mask: Uint8Array | null): void;
  /** Outline of rooms about to be set down, where they were copied from (or null to clear it). */
  setPreviewCopy(o: RoomOutline | null): void;
  /** Shows that outline moved by `d` squares. */
  movePreviewCopy(d: Vec2): void;
  /** A tool's setting changed from the keyboard: the panel shows it. */
  settingsChanged(): void;
  /** An unfinished path, drawn as a real one on top of the others (or null to clear it). */
  setPreviewPath(p: MapPath | null): void;
  /** Round handles at these points, in grid squares (or null to clear them). */
  setPathHandles(points: Vec2[] | null): void;
  /** Screen pixels per square at the current zoom. */
  pxPerSquare(): number;
  select(ids: string[]): void;
  selected(): string[];
  /**
   * The layer new things of this kind go on: selected unless `select` is false; an "Objects" layer is
   * added (its own undo step) when there is none. Null, after a notice, when it is hidden or locked.
   */
  useLayer(kind: LayerKind, opts?: { select?: boolean }): Layer | null;
  /** Whether placing and moving ignore the grid now, with or without Alt held: Alt does the opposite of the Snap setting. */
  free(alt: boolean): boolean;
  /** What a key press means now (see `src/editor/keymap.ts`). */
  keyAction(e: KeyboardEvent): ActionId | null;
  /** A short notice in the status bar. */
  notify(text: string): void;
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
}

export type ToolId = 'brush' | 'select' | 'wall' | 'room' | 'light' | 'scatter' | 'path' | 'pan';

export interface Tool {
  readonly id: ToolId;
  onPointerDown(e: ToolPointer): void;
  onPointerMove(e: ToolPointer): void;
  onPointerUp(e: ToolPointer): void;
  onDoubleClick?(): void;
  /** Returns true when the key was handled. */
  onKey?(k: KeyboardEvent): boolean;
  /** The map or the selection changed outside the tool (undo, redo, a panel, a tool switch): update what it shows. */
  sync?(): void;
  /** Abandon any in-progress action without touching history. */
  cancel(): void;
  /** Called before undo/redo/save: finish (brush) or drop (wall) any in-progress action. */
  /** Finish or drop in-progress work before undo/save/tool switch. Returns true if it dropped unfinished work. `forRedo`: the paths tool then leaves an unfinished path alone, as finishing it would clear the redo history. */
  commitPending(forRedo?: boolean): boolean;
}

export const newId = (): string => crypto.randomUUID();
