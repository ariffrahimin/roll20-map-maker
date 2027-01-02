import { decodeImageSize } from './assets/decode';
import { TEMPLATES } from './templates/templates';
import { MapBuilder } from './templates/builder';
import { AssetLibrary } from './assets/library';
import { FILE_ACTIONS, OnePress, bindClipboardEvents, fieldKeeps, fieldKind, isForPage, watchButtonKeys } from './editor/clipboardInput';
import { afterLayersChanged, claimLayer, forPlayers, initialMemory, remember, resolveTarget, type LayerMemory } from './editor/layerTargets';
import { keyTable } from './editor/keyEdits';
import { Keymap, PICK_ACTIONS, TOOL_ACTIONS, type ActionId } from './editor/keymap';
import { keyOnMap, landTool } from './editor/picked';
import { Writing } from './editor/writing';
import { StepPicks } from './editor/stepPicks';
import { BrushTool } from './editor/tools/brushTool';
import { LightTool } from './editor/tools/lightTool';
import { PathTool } from './editor/tools/pathTool';
import { SelectTool } from './editor/tools/selectTool';
import { newId, placedNotice } from './editor/tools/tool';
import type { AreaShift, HandPicture, ObjectLook, PreviewLook, Tool, ToolContext, ToolId, ToolPointer } from './editor/tools/tool';
import { RoomTool } from './editor/tools/roomTool';
import { defaultPathSettings } from './model/pathStyles';
import { DEFAULT_SETTINGS } from './model/scatterPresets';
import { ScatterTool } from './editor/tools/scatterTool';
import { TextTool } from './editor/tools/textTool';
import { WallTool } from './editor/tools/wallTool';
import { beneathOf } from './model/beneath';
import type { FloorWay } from './model/floors';
import { guideFloor } from './model/floorGuide';
import { itemsInBox } from './model/boxSelect';
import { clipIds, clipOfMap, copyItems, duplicateItems, landing, needsObjectLayer, outlineOf, pasteAt, pasteBy, turnClip, type Clip, type Paste, type Targets } from './model/clipboard';
import type { SettingsStore } from './settings/settings';
import { deleteItems } from './model/deleteItems';
import { clampToMap } from './model/geometry';
import { History, type Command, type FloorStep, type NewFloor } from './model/history';
import { houseOf, list, type Floor, type House } from './model/house';
import { copyHouse, pasteOthers, pasteWithLayer, saidOfPaint } from './model/houseClip';
import { deleteOthers, deleteRest, takeOff } from './model/placeHouse';
import { wholeRooms } from './model/wholeRooms';
import { wheelFactor } from './editor/wheel';
import { createMap, type GroundRect } from './model/mapDoc';
import { keptAfterSize, resizeMap, type SizeChange } from './model/mapSize';
import type { ScatterInstance } from './model/scatterPlace';
import * as layerCommands from './model/layerCommands';
import { type Refusal, layerById, layerOfItem, roofsLayer } from './model/layers';
import { noticeMs } from './ui/noticeBar';
import { KIND_NAME, openingById, watchOpenings } from './model/openings';
import { gridKey } from './model/origin';
import type { Placement } from './model/placement';
import type { RoomOutline } from './model/roomClip';
import { pruneSelection } from './model/selection';
import type { Placed } from './model/placeItems';
import { namesOf, notesOf } from './model/texts';
import { roofGroupById, roofGroups } from './model/roofs';
import { planRoomChange } from './model/rooms';
import { batch, setCave, setRooms } from './model/commands';
import { stampCave } from './model/caves';
import { caveShape, distanceAt } from './model/caveShape';
import type { AssetId, Layer, LayerKind, MapDoc, MapName, MapPath, ObjectsLayer, Vec2, Wall, WallKind } from './model/types';
import { ArtPacks } from './packs/artPacks';
import { PackStore } from './packs/packStore';
import type { Platform } from './platform/types';
import { carriedArt } from './project/projectFile';
import type { StepDone } from './project/session';
import { nameBox } from './render/letters';
import { MapRenderer } from './render/mapRenderer';
import { mapOfClip } from './rooms/roomMap';
import { READY_ROOMS } from './rooms/readyRooms';
import { drawRoom } from './rooms/roomPicture';
import { readyRoom, type RoomInHand } from './rooms/takeRoom';
import { SavedRooms } from './rooms/savedRooms';
import type { ToSave } from './ui/saveRoom';
import type { ThemeController } from './ui/theme';
import { forgetThumbnails } from './ui/thumbnails';
import { ZOOM_STEP, type MapView } from './render/viewport';

type Listener = () => void;
/** What a step does on the floors that aren't open, and the layer for objects that it adds to the open one. */
type Around = Pick<Exclude<Placed, Refusal>, 'others' | 'added' | 'says'> & { layer?: ObjectsLayer };
/** A copy of what is selected; `says` names what hidden and locked layers of a house kept back, by floor. */
type Copied = ReturnType<typeof copyItems> & { says?: string[] };

/** The kind of layer each tool puts things on. */
const TOOL_LAYER: Partial<Record<ToolId, LayerKind>> = { brush: 'paint', room: 'walls', wall: 'walls', light: 'lights', scatter: 'objects', path: 'objects' };

/** The editor: owns the map, its undo history, the asset library, the renderer and the tools. */
/** `floor` is the next one that way, without its map when that can't be read; null without any. The others are about the stairs with this id on the open map. */
export interface StairsWays {
  floor(way: FloorWay): { name: string; doc: MapDoc | null } | null;
  /** Opens that floor at the same place, with the stairs there picked. */
  go(id: string, way: FloorWay): void;
  put(id: string, way: FloorWay): void;
  /** Adds a floor and puts the stairs on it. */
  add(id: string, way: FloorWay): void;
}

/** The floors of the open map's building, and steps on several of them. */
export interface Building {
  /** The open map. */
  readonly openId: string;
  /** Moves on with every change to any map of the project. */
  readonly revision: number;
  /** With their names as the Floors list shows them; none for a map without floors. */
  floors(): Floor[];
  /** Does the steps as one. What is being typed or half drawn has to end before they are worked out. The `added` floors are named here; back come their names in the Floors list, highest first. */
  apply(steps: FloorStep[], added?: NewFloor[]): string[];
  step(way: 'undo' | 'redo'): StepDone;
  /** Whether the project has this map and it can be opened. */
  has(id: string): boolean;
  /** Opens another map at the place that is in view. */
  goTo(id: string): void;
}

/** Something a message offers to do. `holds`: whether that still makes sense, asked after every change; without it, it always does. */
interface Offer { button: string; run: () => void; holds?: () => boolean }

export class App implements ToolContext {
  ready = false;
  history: History;
  /** The rooms the GM keeps on this computer. */
  readonly saved: SavedRooms;
  /** The art packs on this computer, and those the website has. */
  readonly packs: ArtPacks;
  readonly tools: { brush: BrushTool; select: SelectTool; wall: WallTool; room: RoomTool; light: LightTool; scatter: ScatterTool; path: PathTool; text: TextTool };
  /** The name or note being typed. */
  readonly writing: Writing;
  activeTool: Tool;
  /** Extra handlers for app-level shortcuts (save, open, export...), set by the UI. */
  actions: Partial<Record<ActionId, () => void>> = {};
  /** What each key does now. */
  keys: Keymap;
  /** The light or dark look, set by the shell before the window is built. */
  theme!: ThemeController;

  /** The message over the map ("House floor is locked"), null when it has had its time (see `noticeMs`). */
  notice: string | null = null;
  /** The locked or hidden layer the message is about. */
  blockedLayer: string | null = null;
  /** What else the message offers to do. */
  offer: Offer | null = null;
  /** "Save to Library…", set by the UI. */
  saveToLibrary: () => void = () => {};
  /** Adds a floor above or below the open map and opens it, set by the UI. */
  addFloor: (way: FloorWay) => void = () => {};
  /** Gives the other floors of the building the squares that `c` would give the open one, each as a step of its own, set by the UI. */
  changeOtherFloors: (c: SizeChange) => void = () => {};
  /** Where stairs of the open map lead and what to do about it, set by the UI. */
  stairs: StairsWays = { floor: () => null, go: () => {}, put: () => {}, add: () => {} };
  /** The pictures the open project uses, set by the UI, which knows all its maps. */
  usedArt: () => ReadonlySet<AssetId> = () => new Set(carriedArt(this.doc));

  /** The open map's building, highest floor first, set by the UI. */
  floors: () => readonly MapDoc[] = () => [];
  /** The same as steps need it, set by the UI; null without a project, when there is nothing to undo either. */
  building: Building | null = null;
  /** What `house` found last, and for which map, selection and state of the project. Things on two maps can have the same ids, and opening another map is no change. */
  private found: { doc: MapDoc; openId: string; ids: string[]; revision: number; house: House | null } | null = null;

  private selection: string[] = [];
  /** The selection before and after each placement and each size change, for Undo and Redo. */
  private picks = new StepPicks();
  private mem: LayerMemory;
  /** The layer list as it was before the last history change: where a deleted selected layer sat. */
  private layersBefore: readonly Layer[];
  /** Ids, hidden and locked of every layer, to tell when the selection needs pruning. */
  private layerState = '';
  /** The size and first corner of the map as it was last shown. */
  private shownGrid = '';
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = { selection: new Set<Listener>(), tool: new Set<Listener>(), doc: new Set<Listener>(), history: new Set<Listener>(), view: new Set<Listener>(), layer: new Set<Listener>(), notice: new Set<Listener>(), keys: new Set<Listener>(), 'need-texture': new Set<Listener>(), 'edit-text': new Set<Listener>(), 'pick-tool': new Set<Listener>(), 'show-saved': new Set<Listener>() };
  private unsubHistory: () => void = () => {};
  private panning: { last: Vec2 } | null = null;
  /** The pointers that are down on the map with a tool. */
  private pressing = new Set<number>();
  /** The key (`KeyboardEvent.code`) held down to move the map. */
  private panKey: string | null = null;
  /** What Copy or Cut last took. It outlives map switches, not the project. */
  private clip: Clip | null = null;
  /** The saved room in the hand. */
  private held: string | null = null;
  /** The saved room that is still being read; `drop` is where to set it down at once, null to take it in the hand. */
  private wish: { id: string; drop: { x: number; y: number } | null } | null = null;
  /** The pointer over the canvas, as it last moved there; null when it is elsewhere. */
  private hover: ToolPointer | null = null;
  /** Whether `followSoon` is about to run. */
  private following = false;
  private onePress = new OnePress();
  /** The slider being dragged: it has a new value, but hasn't said yet that this is the one to keep. */
  private sliding: HTMLInputElement | null = null;
  /** The slider `endSlide` spoke for, until it moves again: what it still says about that drag itself is not another change. */
  private slid: HTMLInputElement | null = null;

  private constructor(
    readonly platform: Platform,
    readonly library: AssetLibrary,
    public doc: MapDoc,
    readonly renderer: MapRenderer,
    /** What the GM chose for the app; remembered on this computer. */
    readonly settings: SettingsStore,
  ) {
    const keymap = () => new Keymap(keyTable(settings.get().keys), platform.isMac);
    this.keys = keymap();
    renderer.setSharp(settings.get().sharpMap);
    settings.onChange((s, changed) => {
      if (changed.has('sharpMap')) renderer.setSharp(s.sharpMap);
      if (changed.has('floorGuide')) this.followFloors();
      if (!changed.has('keys')) return;
      this.keys = keymap();
      // The key held to move the map may mean something else now.
      this.panKey = this.panning = null;
      this.emit('keys');
    });
    this.saved = new SavedRooms(platform);
    this.packs = new ArtPacks(library, new PackStore(platform, __APP_VERSION__), __APP_VERSION__, { usedArt: () => this.usedArt(), letGoOf: (ids) => this.letGoOf(ids) });
    // A room in the hand, or on its way there, goes with its pack.
    this.packs.onChange(() => {
      const held = this.roomInHand;
      if (held?.startsWith('pack:') && !this.packs.rooms().some((p) => p.rooms.some((r) => r.id === held))) this.putRoomAway();
    });
    library.onSwap((ids) => this.swapArt(ids));
    this.history = new History(doc);
    this.mem = initialMemory(doc);
    this.layersBefore = doc.layers;
    this.layerState = layerStateOf(doc);
    this.shownGrid = gridKey(doc);
    this.watchHistory();
    // Whoever says whether all is saved goes by the history.
    this.writing = new Writing(this, () => this.emit('history'));
    this.tools = { brush: new BrushTool(this), select: new SelectTool(this), wall: new WallTool(this), room: new RoomTool(this), light: new LightTool(this), scatter: new ScatterTool(this), path: new PathTool(this), text: new TextTool(this) };
    this.activeTool = this.tools.select;
    this.tools.select.onPlacingChange = () => {
      const { setDown, placeAsset } = this.tools.select;
      if (!setDown) this.held = null;
      if (setDown || placeAsset) this.wish = null;
      this.emit('tool');
    };
    this.bindInput();
  }

  static async create(host: HTMLElement, platform: Platform, settings: SettingsStore): Promise<App> {
    const library = new AssetLibrary(platform, decodeImageSize);
    await library.loadStarter();
    const doc = createMap({});
    const renderer = await MapRenderer.create(host, doc, library);
    const app = new App(platform, library, doc, renderer, settings);
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
      Object.assign(window, { __app: app, __mapDoc: { createMap }, __layerCommands: layerCommands, __roomCommands: { planRoomChange, setRooms }, __roofs: { roofGroups }, __caves: { caveShape, distanceAt, setCave, stampCave }, __scatterDefaults: DEFAULT_SETTINGS, __pathDefaults: defaultPathSettings, __templates: { TEMPLATES, MapBuilder }, __rooms: { clipOfMap, copyItems, turnClip, outlineOf, mapOfClip, drawRoom, readyRoom, READY_ROOMS } });
    }
    app.ready = true;
    return app;
  }

  // ToolContext
  get lib(): AssetLibrary {
    return this.library;
  }
  markGroundDirty(rect?: GroundRect, layerId?: string): void {
    this.renderer.markGroundDirty(rect, layerId);
  }
  refresh(): void {
    this.followFloors();
    this.renderer.refresh();
  }
  /** Shows what lies beneath the open floor, and the guide, as they are now: after a change to it, or to the list of floors; `anew` when one that isn't open was changed. */
  followFloors(anew = false): void {
    const floors = this.floors();
    this.renderer.setBeneath(beneathOf(this.doc, floors), anew);
    this.renderer.setGuide(this.settings.get().floorGuide ? guideFloor(this.doc, floors) : null, anew);
  }
  setPreviewWall(points: Vec2[] | null, kind: WallKind, width?: number): void {
    this.renderer.setPreviewWall(points, kind, width);
  }
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null, look?: PreviewLook): void {
    this.renderer.setPreviewRect(r, look);
  }
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void {
    this.renderer.setPreviewCircle(c);
  }
  setPreviewCells(mask: Uint8Array | null): void {
    this.renderer.setPreviewCells(mask);
  }
  setPreviewCopy(o: RoomOutline | null, marks?: Placement): void {
    this.renderer.setPreviewCopy(o, marks);
  }
  setPreviewPicture(p: HandPicture | null): void {
    this.renderer.setPreviewPicture(p);
  }
  movePreviewCopy(d: Vec2): void {
    this.renderer.movePreviewCopy(d);
  }
  setPreviewLabel(l: { text: string; at: Vec2 } | null): void {
    this.renderer.setPreviewLabel(l);
  }
  setPreviewObject(o: ObjectLook[] | null): void {
    this.renderer.setPreviewObject(o);
  }
  setPreviewDot(p: Vec2 | null): void {
    this.renderer.setPreviewDot(p);
  }
  settingsChanged(): void {
    this.emit('tool');
  }
  setPreviewPath(p: MapPath | null): void {
    this.renderer.setPreviewPath(p);
  }
  setPathHandles(points: Vec2[] | null): void {
    this.renderer.setPathHandles(points);
  }
  shiftAreas(s: AreaShift | null): void {
    this.renderer.shiftAreas(s);
  }
  setHover(id: string | null): void {
    this.renderer.setHover(id);
  }
  pxPerSquare(): number {
    return this.renderer.viewport.pxPerSquare;
  }
  select(ids: string[]): void {
    this.selectLayerOf(ids);
    // Things on hidden or locked layers can't be selected.
    this.setSelection(pruneSelection(this.doc, ids));
  }
  /** Selecting something on the map selects its layer, unless only the GM sees it: what is placed next shouldn't be missing for players. */
  private selectLayerOf(ids: string[]): void {
    const layer = ids.length ? layerOfItem(this.doc, ids[0]) : undefined;
    if (layer && !(layer.kind === 'objects' && layer.gm)) this.setMemory(remember(this.mem, layer));
  }
  private setSelection(ids: string[]): void {
    if (this.writing.id !== null && !ids.includes(this.writing.id)) this.writing.land();
    this.selection = ids;
    this.renderer.setSelection(ids);
    this.activeTool.sync?.();
    this.emit('selection');
  }
  selected(): string[] {
    return this.selection;
  }
  nameBox(n: MapName): { w: number; h: number } {
    return nameBox(n);
  }
  editText(id: string): void {
    if (this.selection.length !== 1 || this.selection[0] !== id) this.select([id]);
    this.emit('edit-text');
  }
  instancesOf(areaId: string): ScatterInstance[] {
    return this.renderer.scatter.instancesOf(areaId);
  }
  useLayer(kind: LayerKind, opts?: { select?: boolean }): Layer | null {
    const r = claimLayer(this.doc, this.history, this.mem, kind, opts?.select ?? true);
    this.setMemory(r.mem);
    if (r.notice) this.notify(r.notice, r.blocked);
    return r.layer;
  }
  free(alt: boolean): boolean {
    return alt === this.settings.get().snap;
  }
  keyAction(e: KeyboardEvent): ActionId | null {
    return this.keys.actionFor(e);
  }
  /** `about`: the locked or hidden layer it is about, or something to do about it. */
  notify(text: string, about?: string | Offer): void {
    clearTimeout(this.noticeTimer);
    this.notice = text;
    this.blockedLayer = typeof about === 'string' ? about : null;
    this.offer = typeof about === 'object' ? about : null;
    this.noticeTimer = setTimeout(() => this.endNotice(), noticeMs(text));
    this.emit('notice');
  }
  endNotice(): void {
    clearTimeout(this.noticeTimer);
    if (this.notice === null) return;
    this.notice = this.blockedLayer = this.offer = null;
    this.emit('notice');
  }

  /** Takes a message away when what it offers makes no sense any more, for something else was done. */
  checkOffer(): void {
    if (this.offer?.holds && !this.offer.holds()) this.endNotice();
  }

  needTexture(): void {
    this.notify('Choose a texture first');
    this.emit('need-texture');
  }

  /** The selected layer's id. */
  get layerId(): string {
    return this.mem.selected;
  }

  selectLayer(id: string): void {
    const layer = layerById(this.doc, id);
    if (layer) this.setMemory(remember(this.mem, layer));
  }

  /** Where things of this kind would go now (no layer is added or selected); null when an "Objects" layer would be added first. */
  layerTarget(kind: LayerKind): Layer | null {
    return resolveTarget(this.doc, this.mem, kind).layer;
  }

  private setMemory(mem: LayerMemory): void {
    if (mem === this.mem) return;
    const changed = mem.selected !== this.mem.selected;
    this.mem = mem;
    if (changed) this.emit('layer');
  }

  setTool(id: Exclude<ToolId, 'pan'>): void {
    this.dropWish();
    if (id === 'brush') this.offerTextures();
    // Picking Select again while placing an object, or setting a copied room down, stops that.
    if (this.activeTool.id === id) {
      if (id === 'select') {
        this.tools.select.stopPlacing();
        this.tools.select.stopSetDown();
      }
      return;
    }
    this.finishPending();
    this.activeTool.cancel();
    this.activeTool = this.tools[id];
    this.markToolLayer();
    this.activeTool.sync?.();
    this.pointAgain();
    this.emit('pick-tool');
    this.emit('tool');
  }

  /** What the tool rail and the tools' keys do: like `setTool`, but the Library also follows when the tool was on already. */
  pickTool(id: Exclude<ToolId, 'pan'>): void {
    const was = this.activeTool;
    this.setTool(id);
    if (this.activeTool === was) this.emit('pick-tool');
  }

  /** The place on the map at a point of the window; null beside the map's squares. */
  mapPoint(at: { x: number; y: number }): Vec2 | null {
    const r = this.renderer.canvas.getBoundingClientRect(), p = this.renderer.viewport.screenToGrid({ x: at.x - r.left, y: at.y - r.top });
    return p.x >= 0 && p.y >= 0 && p.x <= this.doc.width && p.y <= this.doc.height ? p : null;
  }

  /** Places an object once at a point of the window, as at the end of a drag from the Library: turned and sized as it is in the hand, if it is there. Beside the map it is only put away. */
  dropAsset(asset: AssetId, at: { x: number; y: number }): void {
    const { select } = this.tools, to = this.mapPoint(at);
    if (!to) return select.stopPlacing();
    if (select.placeAsset !== asset) {
      this.setTool('select');
      select.startPlacing(asset);
    }
    select.drop(to);
  }

  /** Other pictures have these ids now: whatever shows them is drawn anew. */
  swapArt(ids: AssetId[]): void {
    forgetThumbnails(ids);
    this.renderer.swapArt(ids);
  }

  /** These are no longer in the Library: a tool that holds one goes back to its first choice. */
  letGoOf(ids: AssetId[]): void {
    const gone = new Set(ids), { select, room, path, scatter } = this.tools;
    if (select.placeAsset && gone.has(select.placeAsset)) select.stopPlacing();
    for (const tool of [room, path, scatter]) tool.letGoOf(gone);
    this.emit('tool');
  }

  /** Shows the textures when Paint is picked, also once more, and has none to paint with. */
  private offerTextures(): void {
    const layer = this.layerTarget('paint');
    if (layer?.kind === 'paint' && !this.tools.brush.hasTexture(layer)) this.emit('need-texture');
  }

  /**
   * Swaps in another map. Pass its undo history and saved view to resume it; otherwise it starts fresh and fitted.
   * Throws when the map can't be shown; the one before is back then, as it was.
   */
  setDoc(doc: MapDoc, history?: History, view?: MapView | null): void {
    this.dropWish();
    this.writing.land();
    this.activeTool.cancel();
    const was = { doc: this.doc, history: this.history, view: this.currentView(), mem: this.mem, selection: this.selection };
    try {
      this.showDoc(doc, history ?? new History(doc), view ?? null, initialMemory(doc));
    } catch (e) {
      // Not by another setDoc: the tools draw the shown map again when they cancel, and that is the one that can't be drawn.
      try {
        this.showDoc(was.doc, was.history, was.view, was.mem);
        this.setSelection(was.selection);
      } catch {
        // What was wrong with the new map is what has to be told.
      }
      throw e;
    }
    this.otherPlace();
  }

  /** Selects the layer the tool works on: the paint or object layer used last, the walls or the lights. Without an object layer there is none yet. */
  private markToolLayer(): void {
    const kind = TOOL_LAYER[this.activeTool.id];
    const layer = kind && this.layerTarget(kind);
    if (layer) this.setMemory(remember(this.mem, layer));
  }

  private showDoc(doc: MapDoc, history: History, view: MapView | null, mem: LayerMemory): void {
    this.endNotice();
    this.doc = doc;
    this.history = history;
    this.mem = mem;
    this.layersBefore = doc.layers;
    this.layerState = layerStateOf(doc);
    this.shownGrid = gridKey(doc);
    this.watchHistory();
    this.select([]);
    this.markToolLayer();
    this.emit('layer');
    this.renderer.setDoc(doc, beneathOf(doc, this.floors()));
    if (view) this.renderer.viewport.setView(view);
    else this.fitView();
    this.emit('doc');
    this.emit('view');
  }

  /** Gives the open map another size, as one undo step, and with `floors` the other floors of its building the same squares; an unfinished road or wall is finished first, and a room's side being dragged is dropped. False when the size stays as it is. */
  changeMapSize(c: SizeChange, floors = false): boolean {
    this.tools.select.side.drop();
    this.finishPending();
    const change = resizeMap(this.doc, c, newId);
    if (!change) return false;
    // First, while this one still has its size: theirs changes by as much.
    if (floors) this.changeOtherFloors(c);
    const before = this.selection, { walls } = this.doc;
    this.history.apply(change);
    this.afterHistory(null, walls);
    this.picks.note(change, before, this.selection);
    if (floors) this.followFloors(true);
    return true;
  }

  private fitView(): void {
    const { width, height } = this.renderer.screenSize;
    this.renderer.viewport.fit(this.doc, width, height);
  }

  /** Shows the whole map in the middle of the view. */
  fitMap(): void {
    this.fitView();
    this.viewJumped();
  }

  /** After a step that changed the map's size, done, undone or redone: shows the map anew. False when the size is as it was. For `ids` and `walls` see `afterHistory`. */
  private followSize(ids: string[] | null, walls: Wall[]): boolean {
    const grid = gridKey(this.doc);
    if (grid === this.shownGrid) return false;
    this.shownGrid = grid;
    // Everything a tool holds is about the squares as they were. Cancelling alone would add an unfinished road to the
    // map, and clear the armed piece without telling the panels.
    this.tools.path.dropDraft();
    this.tools.select.stopPlacing();
    this.activeTool.cancel();
    this.setSelection(ids ? pruneSelection(this.doc, ids) : keptAfterSize(this.doc, walls, this.selection));
    this.renderer.refresh();
    this.fitView();
    this.otherPlace();
    this.emit('doc');
    this.emit('view');
    return true;
  }

  currentView(): MapView {
    return this.renderer.viewport.view();
  }

  /** Finishes what is being typed, or a half-drawn wall, path, stroke or drag, into the open map's history. What can't stand on its own yet, such as a room outline, stays as it is. */
  finishPending(): void {
    this.writing.land();
    if (this.activeTool.finishPending) this.activeTool.finishPending();
    else this.activeTool.commitPending();
  }

  /** Whether something is being done that is one step once it ends: a drag, a stroke, a name or note, a slider. */
  get midway(): boolean {
    return this.pressing.size > 0 || this.writing.unsaved || !!this.sliding?.isConnected;
  }

  /** Zooms in (factor > 1) or out about the centre of the canvas. */
  zoomBy(factor: number): void {
    this.zoomTo(this.renderer.viewport.zoom * factor);
  }

  /** Shows the map at this zoom (1 is actual size), about the centre of the canvas. */
  zoomTo(zoom: number): void {
    const { width, height } = this.renderer.screenSize;
    this.renderer.viewport.zoomTo({ x: width / 2, y: height / 2 }, zoom);
    this.viewJumped();
  }

  /** Moves the view only when this place isn't in it: then it comes to the middle. */
  bringIntoView(p: Vec2): void {
    const { width, height } = this.renderer.screenSize, { viewport } = this.renderer, at = viewport.gridToScreen(p), edge = 24;
    if (at.x >= edge && at.y >= edge && at.x <= width - edge && at.y <= height - edge) return;
    viewport.panBy(width / 2 - at.x, height / 2 - at.y);
    this.viewJumped();
  }

  private viewJumped(): void {
    this.emit('view');
    this.pointAgain();
  }

  /** After the map moved away under a pointer that stands still, or the tool is another: what shows there is worked out for the place it is over now. */
  private pointAgain(): void {
    this.findPointer();
    if (this.hover) this.activeTool.onPointerMove(this.hover);
    this.follow();
  }

  /** After another map or size came under a pointer that stands still: what showed there goes, until the pointer or the view moves. */
  private otherPlace(): void {
    this.findPointer();
    this.activeTool.onPointerLeave?.();
    this.follow();
  }

  /** Gives the pointer the place on the map that it is over now. */
  private findPointer(): void {
    if (this.hover) this.hover = { ...this.hover, grid: this.renderer.viewport.screenToGrid(this.hover.screen) };
  }

  /** The pointer looks as the active tool says, or as a hand while the map is being moved: then a click takes, places and paints nothing. */
  private follow(): void {
    const hand = this.panning ? 'grabbing' : this.panKey !== null ? 'grab' : null;
    if (hand) this.setHover(null);
    this.renderer.setPointerShown(!hand);
    this.renderer.canvas.style.cursor = hand ?? this.activeTool.cursor?.() ?? 'crosshair';
  }

  /** The same once what is going on now is over, however many things it changes: only then has all of it reached the map. */
  private followSoon(): void {
    if (this.following) return;
    this.following = true;
    queueMicrotask(() => {
      this.following = false;
      this.follow();
    });
  }

  /** The pointer left the map: nothing shows under it, and Paste goes to the middle of the view. */
  leaveMap(): void {
    this.hover = null;
    this.activeTool.onPointerLeave?.();
  }

  setGridVisible(visible: boolean): void {
    this.renderer.setGridVisible(visible);
    this.emit('view');
  }

  undo(): void {
    // Undo while a wall, road or room outline is being drawn takes back its last point only; it doesn't also undo the step
    // before it. With a copied room still to be set down, or a box being dragged, it drops that; and a name without a letter yet.
    if (this.dropWish() || this.tools.select.stopSetDown() || this.writing.dropEmpty() || this.activeTool.takeBack?.() || this.activeTool.commitPending()) return;
    this.writing.land();
    this.takeStep('undo');
  }

  redo(): void {
    // What is being drawn stays unfinished: recording it as a step would wipe the redo history.
    this.writing.land();
    this.activeTool.commitPending(true);
    this.takeStep('redo');
    // As when the drawing began: a Backspace too many must find nothing picked.
    if (this.activeTool.drawing) this.select([]);
  }

  private takeStep(way: 'undo' | 'redo'): void {
    const { building, doc } = this;
    if (!building) return;
    const now = this.selection, { walls } = doc, still = watchOpenings(doc, now), done = building.step(way);
    if (!done) return;
    if ('first' in done) {
      const { id, name } = done.first;
      return this.notify(`First ${way} what you did since on ${name}`, { button: 'Go there', run: () => building.goTo(id), holds: () => building.has(id) });
    }
    if (this.doc !== doc) {
      // The floor that was open is gone, and another one shows, with nothing picked.
      this.afterHistory();
    } else {
      const kept = still(now);
      this.afterHistory(this.picks.back(done.did, way, now) ?? (kept.length < now.length ? kept : null), walls);
    }
    if (done.shared) this.followFloors(true);
  }

  /** Whether the selection holds anything that can be copied. */
  canCopy(): boolean {
    return this.selection.length > 0 && copyItems(this.doc, this.selection).clip !== null;
  }

  canPaste(): boolean {
    return this.clip !== null;
  }

  /** Forgets the copy (its images may not be in the next project). */
  clearCopy(): void {
    this.clip = null;
  }

  /** Picks what a box round the whole map would pick, with Select. What is being drawn, dragged or placed ends as when another tool is picked. */
  selectAll(): void {
    this.finishPending();
    this.setTool('select');
    this.select(itemsInBox(this.doc, { x: 0, y: 0, w: this.doc.width, h: this.doc.height }));
  }

  copySelection(): void {
    this.take('Copied');
  }

  /** Copies the selection, then deletes what was copied and nothing else. */
  cutSelection(): void {
    // As with Delete: a room being dragged out against a picked wall would have a gap there.
    if (!this.selection.length || this.tools.room.dragging) return;
    const clip = this.take('Cut'), house = clip && this.along(), { building } = this;
    const del = clip && (house ? takeOff(house.open, clipIds(clip), newId) : deleteItems(this.doc, clipIds(clip), newId));
    if (!del) return;
    if ('notice' in del) return this.notify(del.notice, del.blocked);
    const others = house && deleteOthers(house, newId);
    if (others && 'notice' in others) return this.notify(others.notice);
    if (others) building!.apply([{ id: building!.openId, command: del }, ...others.steps]);
    else this.history.apply(del);
    this.clip = { ...clip, cut: true };
    // A wall that stays with the room next door is no longer picked: the next Delete would take it.
    const cut = new Set(clipIds(clip));
    this.afterHistory(this.selection.filter((id) => !cut.has(id)));
    if (others) this.followFloors(true);
  }

  /** What Copy would take now of the open floor, for keeping it as a room, and with it the whole house if it has other floors; null, with a notice, when that is nothing. What was copied before stays. */
  clipToSave(): ToSave | null {
    this.writing.land();
    if (!this.selection.length) return null;
    const { clip, leftOut, house } = this.landAndCopy((): Copied & Pick<ToSave, 'house'> => {
      const plain = copyItems(this.doc, this.selection), h = this.house();
      if (!h?.others.length) return plain;
      const whole = copyHouse(h);
      return { ...plain, house: { clip: whole.clip, says: whole.says, all: this.settings.get().allFloors } };
    });
    if (clip) return { clip, leftOut, ...(house && { house }) };
    this.notify(cantTake('saved'));
    return null;
  }

  /** Remembers what can be copied of the selection, and says so when part of it can't. */
  private take(done: 'Copied' | 'Cut'): Clip | null {
    // What is typed ends first: a name without a letter isn't there to copy.
    this.writing.land();
    if (!this.selection.length) return null;
    const { clip, leftOut, says = [] } = this.landAndCopy(() => this.copied());
    if (clip) this.clip = clip;
    if (!clip) {
      if (leftOut) this.notify(this.cantCopyAny());
    } else if (leftOut || says.length) this.notify([`${done}.`, ...(leftOut ? [`${cantTake('copied')}${done === 'Cut' ? ', so they stay' : ''}.`] : []), ...says].join(' '));
    return clip;
  }

  /** A copy of what is selected: a house with all its floors, unless the GM wants the open one alone. */
  private copied(): Copied {
    const house = this.along();
    return house ? copyHouse(house) : copyItems(this.doc, this.selection);
  }

  /** Ends a stroke or drag first when there is something to copy, so that the copy and the map agree; with nothing to copy it goes on. `copied` is what `copy` gave before, if it was asked already. */
  private landAndCopy<T extends Copied>(copy: () => T, copied = copy()): T {
    if (!copied.clip) return copied;
    const was = this.history.revision;
    landTool(this.activeTool);
    return this.history.revision === was ? copied : copy();
  }

  /** Why nothing that is selected can be copied. */
  private cantCopyAny(): string {
    const o = openingById(this.doc, this.selection[0]);
    return o ? `${o.kind === 'opening' ? 'An' : 'A'} ${KIND_NAME[o.kind]} can't be copied without its wall` : cantTake('copied');
  }

  /** Adds what was copied, under the pointer or in the middle of the view. Rooms wait for a click there. */
  pasteCopy(): void {
    if (!this.clip || !this.fits(pasteAt(this.doc, this.clip, this.pastePoint(), this.pasteTargets(this.clip), newId))) return;
    this.finishPending();
    if (this.clip.rooms) this.setRoomsDown(this.clip);
    else this.paste(this.clip, this.pastePoint());
  }

  /** Whether a paste can be done; if not, a notice says why. Asked first, so that a stroke or drag goes on when nothing will come of it. */
  private fits(p: Paste): boolean {
    if ('notice' in p) this.notify(p.notice, p.blocked);
    return !('notice' in p);
  }

  /** The saved room in the hand, or on its way there. */
  get roomInHand(): string | null {
    return this.wish?.id ?? this.held;
  }

  /** Forgets the room that is still being read; false when there is none. */
  private dropWish(): boolean {
    if (!this.wish) return false;
    this.wish = null;
    this.emit('tool');
    return true;
  }

  /** Takes a saved room in the hand, or puts it away when it is the one there. False when it couldn't, with a notice, or when something else was wanted before it was read. */
  async takeRoom(id: string, open: () => Promise<RoomInHand | null>): Promise<boolean> {
    const again = this.roomInHand === id, { select } = this.tools;
    this.dropWish();
    select.stopPlacing();
    select.stopSetDown();
    if (again) return true;
    const wish: NonNullable<App['wish']> = this.wish = { id, drop: null };
    this.emit('tool');
    const room = await open().catch(() => null);
    if (this.wish !== wish) return false;
    if (!room) this.notify("This room can't be read");
    if (!room || !this.fits(pasteAt(this.doc, room.clip, this.pastePoint(), this.pasteTargets(room.clip), newId))) {
      this.dropWish();
      return false;
    }
    this.finishPending();
    // From being read to being held in one go: whoever watches never sees it gone.
    this.wish = null;
    this.held = id;
    this.setTool('select');
    let { lost } = room;
    select.startSetDown(room.clip, this.pastePoint(), (turned, to) => {
      const also = lost ? [`${lost} picture${lost === 1 ? '' : 's'} of this room can't be read and ${lost === 1 ? 'is' : 'are'} left out`] : [];
      if (!this.paste(turned, to, true, room.art, also)) return false;
      lost = 0;
      return true;
    }, room.picture ?? undefined);
    if (wish.drop) this.dropRoom(wish.drop);
    return true;
  }

  /** Puts the saved room in the hand away, or stops waiting for it. */
  putRoomAway(): void {
    this.dropWish();
    if (this.held) this.tools.select.stopSetDown();
  }

  /** Opens the Library at the GM's own rooms. */
  showSaved(): void {
    this.emit('show-saved');
  }

  /** The end of a drag from the Library: sets the room down at a point of the window, as soon as it has been read. Beside the map it is only put away. */
  dropRoom(at: { x: number; y: number }): void {
    const { select } = this.tools, to = this.mapPoint(at);
    if (this.wish && to) return void (this.wish.drop = at);
    this.dropWish();
    if (to && this.held) select.landAt(to);
    // Also when it couldn't land: nobody holds it any more.
    select.stopSetDown();
  }

  /** Lets the pointer choose where the clip's rooms go: they replace the floor there. */
  private setRoomsDown(clip: Clip): void {
    this.setTool('select');
    this.tools.select.startSetDown(clip, this.pastePoint(), (turned, to) => this.paste(turned, to, true));
  }

  /** Where a paste goes on the open map. A house with floors is to look there as it does on the others: as it was copied. */
  private pasteTargets(clip: Clip): Targets {
    // What isn't secret stays that way, also while the GM's layer is selected.
    const open = resolveTarget(this.doc, forPlayers(this.doc, this.mem), 'objects').layer, chosen = layerById(this.doc, this.mem.selected);
    return { objects: open?.id ?? '', paint: this.layerTarget('paint')!.id, ...(chosen?.kind === 'objects' && chosen.gm && { gm: chosen.id }), ...(clip.others?.length && { asCopied: true }) };
  }

  /**
   * Sets a clip down, whether it was copied or comes from the Library: a house with all floors that the clip has, as one step.
   * `inHand`: the pointer chose the place, and the tool says whether it stays in the hand. `art` is what the project doesn't
   * have yet, `also` what else there is to say once it is done.
   */
  private paste(clip: Clip, at: Vec2, inHand = false, art: RoomInHand['art'] = [], also: string[] = []): boolean {
    const whole = !!clip.others?.length;
    // What is typed ends before the steps are worked out.
    if (whole) this.writing.land();
    const { doc } = this, d = landing(doc, clip, at);
    if ('notice' in d) return this.applyPlaced(d);
    // The map may have no object layer that players see: one is added, with a house in the same step, else as when placing an object.
    const layer = needsObjectLayer(doc, clip) ? resolveTarget(doc, forPlayers(doc, this.mem), 'objects').create : undefined;
    let p = whole && layer ? pasteWithLayer(doc, clip, d, this.pasteTargets(clip), layer, newId) : pasteBy(doc, clip, d, this.pasteTargets(clip), newId);
    const around = 'notice' in p ? {} : this.pasteAround(clip, d, p);
    if ('notice' in around) return this.applyPlaced(around);
    if (!('notice' in p) && !whole && layer) {
      this.setMemory(claimLayer(doc, this.history, forPlayers(doc, this.mem), 'objects').mem);
      p = pasteBy(doc, clip, d, this.pasteTargets(clip), newId);
    }
    if (!('notice' in p)) this.library.addArt(art.splice(0));
    return this.finishPaste(p, inHand, whole ? { ...around, layer } : around, also);
  }

  /** What setting the clip down moved by `d`, with `here` on the open floor, does above and below it; nothing for a clip of one floor. */
  private pasteAround(clip: Clip, d: Vec2, here: Exclude<Paste, Refusal>): Around | Refusal {
    const { building, doc } = this;
    if (!building || !clip.others?.length) return {};
    const { openId } = building, known = building.floors();
    const floors = known.length ? known : [{ id: openId, level: 0, name: doc.name, doc }], p = pasteOthers(clip, d, floors, openId, newId);
    if ('notice' in p) return p;
    return { others: p.steps, added: p.added, says: [...saidOfPaint(floors.find((f) => f.id === openId)!.name, doc, clip, d, here), ...p.says] };
  }

  /** Adds a copy of the selection beside it, or lets the pointer choose the place when it holds rooms; what Paste adds stays as it was. */
  duplicateSelection(): void {
    this.writing.land();
    if (!this.selection.length) return;
    const first = this.copied();
    if (!first.clip) {
      if (first.leftOut) this.notify(this.cantCopyAny());
      return;
    }
    if (!this.fits(first.clip.rooms ? pasteAt(this.doc, first.clip, this.pastePoint(), this.pasteTargets(first.clip), newId) : duplicateItems(this.doc, first.clip, newId))) return;
    const { clip, leftOut, says = [] } = this.landAndCopy(() => this.copied(), first);
    if (!clip) return;
    // What is only being drawn ends as when another tool is picked. After the copy: a finished road is selected.
    this.finishPending();
    if (clip.rooms) {
      this.setRoomsDown(clip);
      if (says.length) this.notify([...(leftOut ? [`${cantTake('copied')}.`] : []), ...says].join(' '));
      else if (leftOut) this.notify(cantTake('copied'));
    } else if (this.finishPaste(duplicateItems(this.doc, clip, newId)) && leftOut) this.notify(`Duplicated. ${cantTake('copied')}.`);
  }

  private finishPaste(p: Paste, inHand = false, { layer, ...around }: Around = {}, also: string[] = []): boolean {
    if ('notice' in p) return this.applyPlaced(p);
    // Picking Select again would put away what is in the hand.
    if (!inHand) this.setTool('select');
    this.applyPlaced({ ...p, ground: p.ground ? [p.ground] : [], ...around }, also);
    // A house clears the paint of other layers there too.
    if (around.others && p.ground) this.markGroundDirty(p.ground.rect);
    if (layer) this.setMemory(remember(forPlayers(this.doc, this.mem), layer));
    this.selectLayerOf(p.ids);
    return true;
  }

  /** What goes along with what is picked, and what of the house stays; null when that is nothing. Worked out once for each selection and change: it takes up to a tenth of a second. */
  house(): House | null {
    const { building, doc, selection: ids, found } = this;
    if (!building) return null;
    const { revision, openId } = building;
    // Taking hold of what is picked picks it again.
    if (found?.doc !== doc || found.openId !== openId || found.revision !== revision || found.ids.length !== ids.length || ids.some((id, i) => id !== found.ids[i])) {
      this.found = { doc, openId, ids, revision, house: ids.length && doc.floor && wholeRooms(doc, ids) ? houseOf(building.floors(), openId, ids) : null };
    }
    return this.found!.house;
  }

  along(): House | null {
    return this.settings.get().allFloors ? this.house() : null;
  }

  applyDelete(c: Command): void {
    const h = this.along(), before = this.selection;
    this.applyPlaced({ command: c, ids: [], ground: [] });
    if (h?.others.length) this.offerOthers(c, h, before);
  }

  /** Says that the other floors of the house deleted by `c` are still there, and offers to delete them, as one step together with `c`. `before` was picked. */
  private offerOthers(c: Command, h: House, before: string[]): void {
    const building = this.building!, { history } = this, { revision } = building;
    const holds = () => this.building === building && this.history === history && building.revision === revision && history.top === c;
    const run = () => {
      this.writing.land();
      if (!holds()) return;
      const gone = deleteRest(h, newId);
      if ('notice' in gone) return this.notify(gone.notice, gone.blocked);
      const both = batch(c.label, [c, ...(gone.open ? [gone.open] : [])]);
      // Together, so that nobody sees the open floor come back for a moment.
      try {
        History.together([history], () => {
          building.step('undo');
          try {
            building.apply([{ id: building.openId, command: both }, ...gone.steps]);
          } catch (e) {
            // What was deleted first stays deleted.
            building.step('redo');
            throw e;
          }
        });
      } catch (e) {
        console.error(e);
        return this.notify('The other floors could not be deleted');
      }
      this.picks.note(both, before, []);
      this.renderer.refresh();
      if (gone.open) this.markGroundDirty();
      this.followFloors(true);
      if (gone.says.length) this.notify(gone.says.join(' '));
    };
    this.notify('Its other floors are still there', { button: 'Delete them too', run, holds });
  }

  applyPlaced(p: Placed, also: string[] = []): boolean {
    if ('notice' in p) {
      this.notify(p.notice, p.blocked);
      return false;
    }
    const before = this.selection, { others } = p;
    let added: string[] = [];
    // Together, so that who follows the map hears of the step when its things are picked: what goes along is worked out once.
    History.together([this.history], () => {
      if (others) added = this.building!.apply([{ id: this.building!.openId, command: p.command }, ...others], p.added);
      else this.history.apply(p.command);
      for (const g of p.ground) this.markGroundDirty(g.rect, g.layer);
      // What was there already stays picked, whatever layer was clicked since.
      this.setSelection(pruneSelection(this.doc, p.ids));
    });
    this.picks.note(p.command, before, this.selection);
    this.refresh();
    if (others) this.followFloors(true);
    const says = placedNotice(this.doc, added.length ? { ...p, says: [`Added ${list(added)}.`, ...(p.says ?? [])] } : p, also);
    if (says) this.notify(says, p.roofsHidden && roofsLayer(this.doc).id);
    return true;
  }

  private pastePoint(): Vec2 {
    const { width, height } = this.renderer.screenSize;
    const under = this.hover && this.renderer.viewport.screenToGrid(this.hover.screen);
    if (under && under.x >= 0 && under.y >= 0 && under.x <= this.doc.width && under.y <= this.doc.height) return under;
    return clampToMap(this.renderer.viewport.screenToGrid({ x: width / 2, y: height / 2 }), this.doc);
  }

  on(event: keyof App['listeners'], cb: Listener): () => void {
    this.listeners[event].add(cb);
    return () => this.listeners[event].delete(cb);
  }

  private watchHistory(): void {
    this.unsubHistory();
    this.unsubHistory = this.history.onChange(() => {
      this.afterLayersChange();
      this.followFloors();
      this.emit('history');
    });
  }

  private emit(event: keyof App['listeners']): void {
    if (event !== 'notice') this.followSoon();
    for (const cb of this.listeners[event]) cb();
  }

  /** Keeps the selected and last-used layers pointing at layers that exist, and drops selected items whose layer was hidden or locked. */
  private afterLayersChange(): void {
    this.setMemory(afterLayersChanged(this.doc, this.mem, this.layersBefore));
    this.layersBefore = this.doc.layers;
    const state = layerStateOf(this.doc);
    const layersChanged = state !== this.layerState;
    this.layerState = state;
    const kept = pruneSelection(this.doc, this.selection);
    if (kept.length === this.selection.length) return;
    // A tool mid-gesture may delete what it had selected; leave that to afterHistory. Prune now when a layer was hidden or
    // locked, or when a selected item still exists but was moved onto a closed layer.
    const movedAway = this.selection.some((id) => !kept.includes(id) && itemExists(this.doc, id));
    if (layersChanged || movedAway) this.setSelection(kept);
  }

  /**
   * Follows a step done, undone or redone. `ids` is what to select then; null leaves what is selected, as far as it is
   * still there. `walls` are the walls from before a step that may have changed the map's size.
   */
  private afterHistory(ids: string[] | null = null, walls = this.doc.walls): void {
    if (this.followSize(ids, walls)) return;
    const kept = pruneSelection(this.doc, ids ?? this.selection);
    if (ids || kept.length !== this.selection.length) this.setSelection(kept);
    this.activeTool.sync?.();
    this.renderer.refresh();
    this.renderer.markGroundDirty();
  }

  private pointer(e: PointerEvent | MouseEvent): ToolPointer {
    const r = this.renderer.canvas.getBoundingClientRect();
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top };
    return {
      grid: this.renderer.viewport.screenToGrid(screen), screen, button: e.button,
      shift: e.shiftKey, alt: e.altKey, mod: this.platform.isMac ? e.metaKey : e.ctrlKey, held: e.buttons !== 0,
    };
  }

  private runAction(a: ActionId): void {
    switch (a) {
      case 'tool:brush': return this.pickTool('brush');
      case 'tool:select': return this.pickTool('select');
      case 'tool:wall': return this.pickTool('wall');
      case 'tool:room': return this.pickTool('room');
      case 'tool:light': return this.pickTool('light');
      case 'tool:scatter': return this.pickTool('scatter');
      case 'tool:path': return this.pickTool('path');
      case 'tool:text': return this.pickTool('text');
      case 'grid': return this.setGridVisible(!this.renderer.gridVisible);
      case 'undo': return this.undo();
      case 'redo': return this.redo();
      case 'copy': return this.copySelection();
      case 'cut': return this.cutSelection();
      case 'paste': return this.pasteCopy();
      case 'duplicate': return this.duplicateSelection();
      case 'select-all': return this.selectAll();
      case 'fit': return this.fitMap();
      case 'zoom-actual': return this.zoomTo(1);
      case 'zoom-in': return this.zoomBy(ZOOM_STEP);
      case 'zoom-out': return this.zoomBy(1 / ZOOM_STEP);
      default: this.actions[a]?.();
    }
  }

  /** Ends the drag of a slider as letting go would, so what a key does next finds its value in the map, as a step of its own. */
  private endSlide(): void {
    const el = this.sliding;
    if (!el?.isConnected) return;
    // Before the event: the panel is drawn anew by it, and a slider taken away in mid-drag says "change" once more.
    this.slid = el;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /**
   * Leaves a field so that it hands over what was typed, then goes back to it: what the GM types next must not act on
   * the map. A panel drawn anew meanwhile has another field in its place, found by its words. `finish` as before a save.
   */
  private landField(target: EventTarget | null, finish: boolean): void {
    const el = target as HTMLInputElement, panel = el.closest('aside'), text = fieldKind(el) === 'text';
    const [from, to] = text ? [el.selectionStart, el.selectionEnd] : [null, null];
    const words = (x: Element) => [x.closest('section')?.querySelector('h2')?.textContent, x.closest('label.field')?.querySelector('span')?.textContent];
    const [heading, label] = words(el);
    /** What the field changes: the Map section the open map, any other the tool or what is selected. */
    const changes = (): unknown[] => [this.doc, ...(heading === 'Map' ? [] : [this.activeTool, ...this.selection])];
    const before = changes();
    el.blur();
    if (finish) {
      // Now, as it may draw the panel anew. A road finished here is selected: typing on must not reach it.
      const picked = this.selection;
      this.finishPending();
      if (this.selection !== picked) this.select(picked);
    }
    let back: HTMLInputElement | undefined = el;
    if (!el.isConnected) {
      const now = changes();
      if (!panel || !label || now.length !== before.length || now.some((x, i) => x !== before[i])) return;
      back = [...panel.querySelectorAll<HTMLInputElement>('label.field input, label.field textarea, label.field select')].find((x) => { const [h, l] = words(x); return h === heading && l === label; });
    }
    back?.focus({ preventScroll: true });
    if (from != null) back?.setSelectionRange(from, to);
  }

  private bindInput(): void {
    const canvas = this.renderer.canvas;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.hover = this.pointer(e);
      if (e.button === 1 || this.panKey !== null) {
        e.preventDefault();
        this.panning = { last: { x: e.clientX, y: e.clientY } };
      } else {
        // What is typed in a box counts from here on, as the next light's radius does for the light placed now.
        if (fieldKind(document.activeElement) === 'text') (document.activeElement as HTMLElement).blur();
        this.pressing.add(e.pointerId);
        this.activeTool.onPointerDown(this.hover);
      }
      this.follow();
    });
    // After a tap the browser presses its mouse once more, which would take the cursor out of the field that the tap opened.
    canvas.addEventListener('mousedown', (e) => { if (!this.hover?.held) e.preventDefault(); });
    canvas.addEventListener('pointerleave', () => this.leaveMap());
    canvas.addEventListener('pointermove', (e) => {
      this.hover = this.pointer(e);
      if (this.panning) {
        this.renderer.viewport.panBy(e.clientX - this.panning.last.x, e.clientY - this.panning.last.y);
        this.panning.last = { x: e.clientX, y: e.clientY };
        this.emit('view');
        return;
      }
      this.activeTool.onPointerMove(this.hover);
      this.follow();
    });
    const up = (e: PointerEvent) => {
      // A cancelled press reports no usable place: it ends where the pointer was last.
      if (e.type === 'pointerup') this.hover = this.pointer(e);
      else if (this.hover) this.hover = { ...this.hover, held: false };
      if (this.panning) {
        this.panning = null;
        return this.pointAgain();
      }
      this.pressing.delete(e.pointerId);
      this.activeTool.onPointerUp(this.hover ?? this.pointer(e));
      this.follow();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', (e) => this.pressing.delete(e.pointerId));
    canvas.addEventListener('dblclick', (e) => {
      if (this.panKey === null) this.activeTool.onDoubleClick?.(this.pointer(e));
      this.follow();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect(), s = this.settings.get();
      this.renderer.viewport.zoomAt({ x: e.clientX - r.left, y: e.clientY - r.top }, wheelFactor(e.deltaY, s.wheelSpeed, s.wheelReversed));
      this.emit('view');
    }, { passive: false });

    window.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.type !== 'range') return;
      this.sliding = el;
      this.slid = null;
    }, true);
    window.addEventListener('change', (e) => {
      this.sliding = null;
      if (e.isTrusted && e.target === this.slid) e.stopImmediatePropagation();
    }, true);
    const isForButton = watchButtonKeys();
    const held = ({ altKey: alt, shiftKey: shift }: KeyboardEvent) => {
      if (this.hover) this.hover = { ...this.hover, alt, shift };
      this.activeTool.onAlt?.(alt, shift);
    };
    // Only a text box has something to select: elsewhere, also in a window, the browser would mark every word there is.
    window.addEventListener('keydown', (e) => { if (this.keys.actionFor(e) === 'select-all' && fieldKind(e.target) !== 'text') e.preventDefault(); }, true);
    window.addEventListener('keydown', (e) => {
      held(e);
      const kind = fieldKind(e.target), action = this.keys.actionFor(e);
      // A window over the map has the keyboard, also after a click on its plain background.
      if (document.querySelector('dialog[open]') || (kind && document.querySelector('section.start-screen:not([hidden])'))) return;
      if (fieldKeeps(e.target, action, e, this.platform.isMac) || isForButton(e)) return;
      // With the list of maps open, these would change the map behind it, out of sight.
      if (action && PICK_ACTIONS.has(action) && document.querySelector('section.map-switcher:not([hidden])')) return e.preventDefault();
      if (action || e.key === 'Escape') this.endSlide();
      if (action === 'pan') {
        this.panKey ??= e.code;
        e.preventDefault();
        return;
      }
      if (action === 'copy' || action === 'cut' || action === 'paste' || action === 'duplicate') {
        // Copy, cut and paste are the page's in any field; Duplicate only where a field takes typing.
        if (isForPage(action, action === 'duplicate' && kind === 'control' ? null : e.target)) return;
        e.preventDefault();
        // Holding the keys down is still one press, not a pile of copies.
        if (!e.repeat && (action === 'duplicate' || this.onePress.takes(action, 'key', performance.now()))) this.runAction(action);
        return;
      }
      // On a map without floors these keys are the page's, as before there were floors.
      if ((action === 'floor-up' || action === 'floor-down') && !this.floors().length) return;
      if (action && !TOOL_ACTIONS.has(action)) {
        e.preventDefault();
        if (FILE_ACTIONS.has(action)) {
          // Holding the keys down is still one save.
          if (e.repeat) return;
          if (kind) this.landField(e.target, action === 'save' || action === 'save-as' || action === 'export');
        }
        this.runAction(action);
        return;
      }
      if ((e.key === 'Escape' && this.dropWish()) || keyOnMap(this, this.activeTool, e)) e.preventDefault();
    });
    bindClipboardEvents((a) => (a === 'paste' ? this.canPaste() : this.canCopy()), (a) => {
      if (this.onePress.takes(a, 'event', performance.now())) this.runAction(a);
    });
    window.addEventListener('keyup', (e) => {
      held(e);
      if (e.code === this.panKey) this.panKey = null;
    });
    // After all that a key did above.
    for (const key of ['keydown', 'keyup']) window.addEventListener(key, () => this.follow());
  }
}

/** What Copy and Save to Library leave behind: only the roofs of rooms that are taken whole come along. */
export const cantTake = (how: 'copied' | 'saved'): string => `Roofs without their house can't be ${how}`;

const layerStateOf = (doc: MapDoc): string => doc.layers.map((l) => `${l.id}:${l.hidden ? 1 : 0}${l.locked ? 1 : 0}`).join('|') + [doc.names, doc.notes].map((l) => `|${l?.hidden ? 1 : 0}${l?.locked ? 1 : 0}`).join('');

function itemExists(doc: MapDoc, id: string): boolean {
  const lists: { id: string }[][] = [doc.objects, doc.scatter ?? [], doc.paths ?? [], doc.walls, doc.lights, namesOf(doc), notesOf(doc)];
  return lists.some((list) => list.some((item) => item.id === id)) || roofGroupById(doc, id) !== null || openingById(doc, id) !== null;
}
