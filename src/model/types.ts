/** A point in grid units: 1.0 = one square. */
export type Vec2 = { x: number; y: number };

/** "starter:<kind>" for built-in assets, "user:<sha256-hex>" for imported ones. */
export type AssetId = string;

/** Resolution of the ground blend masks. */
export const MASK_PX_PER_SQUARE = 16;
/** Ground texture slots per map: two RGBA splat maps. */
export const GROUND_SLOTS = 8;

export const MIN_MAP_SIDE = 1;
export const MAX_MAP_SIDE = 100;

export interface GroundState {
  /** Length 8. Slot 0 is the base texture and is never null. */
  slots: (AssetId | null)[];
  /**
   * Two splat maps, each (width*16) x (height*16) RGBA.
   * Channel i of map j holds the weight of slot j*4+i.
   * Invariant: the 8 weights of every mask pixel sum to 255.
   */
  weights: [Uint8ClampedArray, Uint8ClampedArray];
  /** Ragged borders where solid squares of different textures meet. Missing means on. */
  borders?: boolean;
}

export interface PlacedObject {
  id: string;
  asset: AssetId;
  /** Centre of the object. */
  pos: Vec2;
  /** Degrees, clockwise. */
  rotation: number;
  scale: number;
  flipX: boolean;
  z: number;
  /** Id of the object layer it sits on. Missing or unknown means the bottom-most object layer (see itemLayer). */
  layer?: string;
  /** 0-based image version of a starter prop that has several; missing means the automatic pick. */
  variant?: number;
}

/** An 'opening' is a gap in the wall: nothing is drawn there and it blocks nothing. */
/** A secret door is known to the GM alone: players are given plain wall in its place. */
export type WallKind = 'wall' | 'door' | 'window' | 'opening' | 'secret';
/** How a wall is drawn. Plain is the original flat line. */
export type WallStyle = 'plain' | 'masonry' | 'rough' | 'wood' | 'battlement';
export type WallThickness = 'thin' | 'standard' | 'thick';

export interface Wall {
  id: string;
  points: Vec2[];
  /** Kind of each segment; length points.length - 1. */
  kinds: WallKind[];
  /** Made by the Rooms tool; otherwise an ordinary wall. */
  room?: true;
  /** Absent: plain (maps made before wall styles). */
  style?: WallStyle;
  /** Absent: standard. */
  thickness?: WallThickness;
}

export interface Light {
  id: string;
  pos: Vec2;
  /** Squares. */
  radius: number;
  /** '#rrggbb' */
  color: string;
  /** 0..1 */
  intensity: number;
}

/** Room membership per square and "is a room edge" flags per unit grid edge. */
export interface RoomState {
  /** width*height, row-major. 0 means no room. */
  ids: Uint16Array;
  /** width*(height+1). h[y*width+x] is the edge from (x,y) to (x+1,y): the top edge of square (x,y). */
  h: Uint8Array;
  /** (width+1)*height. v[y*(width+1)+x] is the edge from (x,y) to (x,y+1): the left edge of square (x,y). */
  v: Uint8Array;
  /** width*height roof codes (see model/roofs): nonzero only on room squares. Missing when no square has a roof. */
  roofs?: Uint8Array;
}

/**
 * The painted cave. Never changed in place once it is in a map: every change makes a new object, and a new
 * mask when cells change, so the edge worked out from it can be reused.
 */
export interface CaveState {
  /** 8 cells per square along each axis (see scatterMask), row-major: 1 = dug, 0 = rock. Room squares stay 0. */
  mask: Uint8Array;
  /** Solid rock covers everything outside caves and rooms. */
  fill?: true;
}

export type LayerKind = 'paint' | 'objects' | 'walls' | 'lights' | 'roofs';

export interface LayerBase {
  id: string;
  kind: LayerKind;
  name: string;
  hidden?: boolean;
  locked?: boolean;
}

/**
 * Painted ground. The bottom layer (the base) is fully covered: its weights sum to 255. Every other paint
 * layer's weights sum to 0..255, the coverage (0 = see-through). `ground` is missing until first used;
 * the base layer always has it.
 */
export interface PaintLayer extends LayerBase {
  kind: 'paint';
  ground?: GroundState;
}
export interface ObjectsLayer extends LayerBase {
  kind: 'objects';
  /** What is on it only the GM sees: it is left out of what players get. */
  gm?: boolean;
}
export interface WallsLayer extends LayerBase { kind: 'walls' }
export interface LightsLayer extends LayerBase { kind: 'lights' }
/** Roofs over rooms (their materials live in the rooms data). Exactly one; can't be deleted. */
export interface RoofsLayer extends LayerBase { kind: 'roofs' }
export type Layer = PaintLayer | ObjectsLayer | WallsLayer | LightsLayer | RoofsLayer;

/** Paint layers a map may hold (a 100x100 map's paint layer is about 20 MB). */
export const MAX_PAINT_LAYERS = 8;

/** Which building a map belongs to, and which floor of it: 0 is the ground floor, cellars are below 0. */
export interface FloorOf {
  building: string;
  level: number;
  /** What lies beneath shows wherever slot 0 of the base ground is; that slot holds what older versions show there. */
  open?: true;
}

export interface MapDoc {
  version: 2;
  name: string;
  /** Squares. */
  width: number;
  height: number;
  /**
   * Where the corner the map was made with lies now, in squares; missing means 0, 0. What gets its look from its
   * place on the map (scatter, cave edges, ground, paths, walls, roofs) reads its place minus this, so that adding or
   * cutting squares on the left or top changes nothing else.
   */
  origin?: Vec2;
  /** Missing means a map of its own, not a floor of a building. */
  floor?: FloorOf;
  /** Bottom to top. layers[0] is the base paint layer; exactly one walls, one lights and one roofs layer. */
  layers: Layer[];
  objects: PlacedObject[];
  walls: Wall[];
  lights: Light[];
  /** Missing means no rooms. */
  rooms?: RoomState;
  /** Missing means no cave and no rock. */
  cave?: CaveState;
  /** Missing means no scatter areas. Later areas draw above earlier ones. */
  scatter?: ScatterArea[];
  /** Missing means no paths. Later paths draw above earlier ones. */
  paths?: MapPath[];
  /** Missing means no names. They lie above every layer. */
  names?: TextList<MapName>;
  /** Missing means no notes. They lie above the names, and players are never given them. */
  notes?: TextList<MapNote>;
}

/** The kinds of letters a name can have. */
export type Lettering = 'storybook' | 'carved' | 'old-script' | 'by-hand' | 'plain';

/** How a name looks, wherever it stands. */
export interface NameLook {
  letters: Lettering;
  /** How high its letters are, in squares. */
  size: number;
  /** '#rrggbb' */
  color: string;
  /** Degrees, clockwise. */
  rotation: number;
}

/** A name on the map, for the players. */
export interface MapName extends NameLook {
  id: string;
  /** Its middle. */
  pos: Vec2;
  text: string;
}

/** A number on the map and what the GM wrote for it. */
export interface MapNote {
  id: string;
  pos: Vec2;
  /** No other note on the map has it. */
  number: number;
  title: string;
  text: string;
}

/** All names, or all notes, with the marks that a layer has. */
export interface TextList<T> {
  hidden?: boolean;
  locked?: boolean;
  items: T[];
}

export type PathStyle = 'dirt-road' | 'cobblestone-road' | 'trail' | 'river' | 'stream' | 'custom';

export interface MapPath {
  id: string;
  /** Id of the object layer it sits on (see PlacedObject.layer). */
  layer?: string;
  /** Squares. */
  points: Vec2[];
  style: PathStyle;
  texture: AssetId;
  width: number;
  edges: number;
  bank: boolean;
}

export type PathSettings = Omit<MapPath, 'id' | 'points' | 'layer'>;

export interface ScatterPick {
  asset: AssetId;
  /** Weighted 3 instead of 1. */
  more: boolean;
}

export type ScatterPreset = 'forest' | 'pines' | 'deadwood' | 'rocky' | 'scrub' | 'rubble' | 'cave' | 'custom';

export interface ScatterArea {
  id: string;
  /** Id of the object layer it sits on (see PlacedObject.layer). */
  layer?: string;
  preset: ScatterPreset;
  picks: ScatterPick[];
  density: number;
  sizeMin: number;
  sizeMax: number;
  /** uint32. */
  seed: number;
  /** Where its candidate spots are counted from, in squares from the map's first corner, by halves: it moves with the area, so that its trees do. Missing: from that corner. */
  at?: Vec2;
  /** The id its drawings are picked by, so that a copy shows those of the area it is from; missing: its own. */
  look?: string;
  /** Full map size, (width*8) x (height*8), row-major; 1 means in the area. */
  mask: Uint8Array;
}
