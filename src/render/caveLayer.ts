import { BufferImageSource, Container, Mesh, MeshGeometry, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { CAVE_PAD, caveShape, type CaveShape } from '../model/caveShape';
import { originOf } from '../model/origin';
import { CELLS_PER_SQUARE } from '../model/scatterMask';
import type { AssetId, MapDoc, Vec2 } from '../model/types';
import { caveFragment, caveVertex } from './caveShader';
import type { TextureCache } from './textures';

const STONE: AssetId = 'starter:cobblestone', ROCK: AssetId = 'starter:solid-rock';
/** Squares per tile of the lip's stones, as rough stone walls have them. */
const STONE_TILE = 1.6;

function source(data: Uint8Array, width: number, height: number, scaleMode: 'linear' | 'nearest'): BufferImageSource {
  return new BufferImageSource({ resource: data, width, height, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha', scaleMode, addressMode: 'clamp-to-edge' });
}

/** The distance grid for the shader, with which way the edge faces the light worked out from the unrounded distances. */
function shapeSource(s: CaveShape | null): BufferImageSource {
  if (!s) return source(new Uint8Array([0, 128, 0, 255]), 1, 1, 'nearest');
  const { cols, rows, distance: d } = s, data = new Uint8Array(cols * rows * 4);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x;
    const gx = d[x < cols - 1 ? i + 1 : i] - d[x > 0 ? i - 1 : i], gy = d[y < rows - 1 ? i + cols : i] - d[y > 0 ? i - cols : i];
    const len = Math.hypot(gx, gy);
    data[4 * i] = Math.round((d[i] + 1) * 127.5);
    data[4 * i + 1] = Math.round(((len > 1e-6 ? (gx + gy) / (len * Math.SQRT2) : 0) + 1) * 127.5);
    data[4 * i + 3] = 255;
  }
  return source(data, cols, rows, 'linear');
}

function roomSource(doc: MapDoc): BufferImageSource {
  const data = new Uint8Array(doc.width * doc.height * 4);
  doc.rooms?.ids.forEach((id, i) => { if (id) data[4 * i] = 255; });
  return source(data, doc.width, doc.height, 'nearest');
}

/**
 * The cave's stone lip, its shadow and the rock around it, in grid units: one mesh over the part of the map they
 * reach. The cave's floor is ordinary paint on a paint layer. Its sight lines are exported separately.
 */
export class CaveLayer extends Container {
  private mesh: Mesh<MeshGeometry, Shader> | null = null;
  private uniforms: UniformGroup;
  private drawn: { shape: CaveShape | null; ids: Uint16Array | undefined; fill: boolean; width: number; height: number; origin: Vec2 } | null = null;
  private loading: Promise<void> | null = null;

  /** `lodBias`: see GroundLayer. */
  constructor(private lib: AssetLibrary, private textures: TextureCache, { lodBias = 0 } = {}) {
    super();
    this.uniforms = new UniformGroup({
      uShapeXform: { value: new Float32Array(4), type: 'vec4<f32>' },
      uOrigin: { value: new Float32Array(2), type: 'vec2<f32>' },
      uTiles: { value: new Float32Array([STONE_TILE, 2]), type: 'vec2<f32>' },
      uReady: { value: new Float32Array(2), type: 'vec2<f32>' },
      uFill: { value: 0, type: 'f32' },
      uLodBias: { value: lodBias, type: 'f32' },
    });
  }

  /** Re-reads the cave; cheap when neither it nor the rooms changed. */
  sync(doc: MapDoc): void {
    const shape = caveShape(doc), fill = !!doc.cave?.fill, ids = doc.rooms?.ids, origin = originOf(doc);
    this.visible = !!shape || fill;
    if (!this.visible) {
      this.drop();
      return;
    }
    const was = this.drawn;
    const resized = !was || was.width !== doc.width || was.height !== doc.height;
    const moved = !was || was.origin.x !== origin.x || was.origin.y !== origin.y;
    if (was && !resized && !moved && was.shape === shape && was.ids === ids && was.fill === fill) return;
    this.load();
    const mesh = (this.mesh ??= this.makeMesh());
    const res = mesh.shader!.resources;
    if (!was || was.shape !== shape) this.replace(res, 'uShape', shapeSource(shape));
    if (resized || was.ids !== ids) this.replace(res, 'uRooms', roomSource(doc));
    if (shape) {
      const size = [shape.cols / CELLS_PER_SQUARE, shape.rows / CELLS_PER_SQUARE];
      (this.uniforms.uniforms.uShapeXform as Float32Array).set([1 / size[0], 1 / size[1], CAVE_PAD / size[0], CAVE_PAD / size[1]]);
    }
    this.uniforms.uniforms.uFill = fill ? 1 : 0;
    (this.uniforms.uniforms.uOrigin as Float32Array).set([origin.x, origin.y]);
    this.uniforms.update();
    const [x0, y0, x1, y1] = fill ? [0, 0, doc.width, doc.height] : reach(shape!, doc);
    mesh.geometry.positions = new Float32Array([x0, y0, x1, y0, x1, y1, x0, y1]);
    this.drawn = { shape, ids, fill, width: doc.width, height: doc.height, origin };
  }

  /** Resolves once the stone and rock textures have loaded, if the map needs them. */
  async settled(): Promise<void> {
    await this.loading;
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.drop();
    super.destroy(options);
  }

  private makeMesh(): Mesh<MeshGeometry, Shader> {
    const geometry = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    const resources = { uShape: this.textures.blank, uRooms: this.textures.blank, uStone: this.textures.blank, uRock: this.textures.blank, caveUniforms: this.uniforms };
    const mesh = new Mesh({ geometry, shader: Shader.from({ gl: { vertex: caveVertex, fragment: caveFragment }, resources }) });
    this.addChild(mesh);
    this.useTextures(mesh);
    return mesh;
  }

  /** Puts a texture made here in place of the one made before it. */
  private replace(res: Record<string, unknown>, name: 'uShape' | 'uRooms', next: BufferImageSource): void {
    const old = res[name] as TextureSource;
    res[name] = next;
    if (old !== this.textures.blank) old.destroy();
  }

  private load(): void {
    this.loading ??= Promise.all([this.textures.get(STONE), this.textures.get(ROCK)]).then(() => {
      if (this.mesh) this.useTextures(this.mesh);
    });
  }

  private useTextures(mesh: Mesh<MeshGeometry, Shader>): void {
    ([[STONE, 'uStone'], [ROCK, 'uRock']] as const).forEach(([id, name], i) => {
      const t = this.textures.peek(id);
      if (!t || this.textures.isMissing(t)) return;
      t.source.style.addressMode = 'repeat';
      t.source.style.update();
      mesh.shader!.resources[name] = t.source;
      (this.uniforms.uniforms.uReady as Float32Array)[i] = 1;
      const meta = this.lib.get(id);
      if (id === ROCK && meta) (this.uniforms.uniforms.uTiles as Float32Array)[1] = meta.width / meta.pxPerSquare;
    });
    this.uniforms.update();
  }

  private drop(): void {
    if (!this.mesh) return;
    const res = this.mesh.shader!.resources, own = [res.uShape, res.uRooms] as TextureSource[];
    const { geometry, shader } = this.mesh;
    this.mesh.destroy();
    geometry.destroy();
    shader!.destroy();
    for (const s of own) if (s !== this.textures.blank) s.destroy();
    this.mesh = null;
    this.drawn = null;
  }
}

/** The part of the map a cave's lip and shadow can reach: x0, y0, x1, y1 in squares. */
function reach(s: CaveShape, doc: MapDoc): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const loop of s.edges) for (const p of loop) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (x0 > x1) return [0, 0, 0, 0];
  return [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(doc.width, x1 + 1), Math.min(doc.height, y1 + 1)];
}
