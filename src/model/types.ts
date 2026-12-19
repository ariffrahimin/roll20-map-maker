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
  /** 0-based image version of a starter prop that has several; missing means the automatic pick. */
  variant?: number;
}

export type WallKind = 'wall' | 'door' | 'window';
/** How a wall is drawn. Plain is the original flat line. */
export type WallStyle = 'plain' | 'masonry' | 'rough' | 'wood';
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
}

export interface MapDoc {
  version: 1;
  name: string;
  /** Squares. */
  width: number;
  height: number;
  ground: GroundState;
  objects: PlacedObject[];
  walls: Wall[];
  lights: Light[];
  /** Missing means no rooms. */
  rooms?: RoomState;
  /** Missing means no scatter areas. Later areas draw above earlier ones. */
  scatter?: ScatterArea[];
  /** Missing means no paths. Later paths draw above earlier ones. */
  paths?: MapPath[];
}

export type PathStyle = 'dirt-road' | 'cobblestone-road' | 'trail' | 'river' | 'stream' | 'custom';

export interface MapPath {
  id: string;
  /** Squares. */
  points: Vec2[];
  style: PathStyle;
  texture: AssetId;
  width: number;
  edges: number;
  bank: boolean;
}

export type PathSettings = Omit<MapPath, 'id' | 'points'>;

export interface ScatterPick {
  asset: AssetId;
  /** Weighted 3 instead of 1. */
  more: boolean;
}

export type ScatterPreset = 'forest' | 'rocky' | 'scrub' | 'custom';

export interface ScatterArea {
  id: string;
  preset: ScatterPreset;
  picks: ScatterPick[];
  density: number;
  sizeMin: number;
  sizeMax: number;
  /** uint32. */
  seed: number;
  /** Full map size, (width*8) x (height*8), row-major; 1 means in the area. */
  mask: Uint8Array;
}
