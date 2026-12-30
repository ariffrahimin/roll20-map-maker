import { BufferImageSource, Mesh, MeshGeometry, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { bordersOn, maskSize, type GroundRect } from '../model/mapDoc';
import { originOf } from '../model/origin';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type GroundState, type MapDoc } from '../model/types';
import { groundFragment, groundVertex } from './groundShader';
import { updateSolidMap, wallEdges, type SquareSpan, type WallEdges } from './solidMap';
import type { TextureCache } from './textures';


function splatSource(data: Uint8ClampedArray, w: number, h: number): BufferImageSource {
  return new BufferImageSource({
    resource: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: w, height: h,
    format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
  });
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The painted ground: up to 8 tiled textures blended by two splat maps, with ragged borders where
 * solidly painted squares of different textures meet. Drawn in grid units.
 */
export class GroundLayer extends Mesh<MeshGeometry, Shader> {
  private splats: [BufferImageSource, BufferImageSource];
  /** Per-square border data for the shader; see updateSolidMap. */
  private solid: Uint8Array;
  private solidSource: BufferImageSource;
  private solidDirty: SquareSpan | null = null;
  /** Walled grid edges the solid map was last computed with. */
  private walls: WallEdges;
  private uniforms: UniformGroup;
  private dirty = false;
  private slotIds: (string | null)[] = [];
  private pending = new Set<Promise<unknown>>();

  /**
   * `lodBias` is added to the mip level of every texture sample (never going below full size). The screen
   * leaves it at 0, where a sharper level would shimmer when panning; export uses EXPORT_LOD_BIAS.
   * `coverage`: an upper paint layer, see-through where its weights sum to less than full; the base layer is opaque.
   * `open`: the base of an open floor with something beneath it, see-through where slot 0 is.
   */
  constructor(private doc: MapDoc, readonly ground: GroundState, private lib: AssetLibrary, private textures: TextureCache, private look: { lodBias?: number; coverage?: boolean; open?: boolean } = {}) {
    const { w, h } = maskSize(doc), origin = originOf(doc), { lodBias = 0, coverage = false, open = false } = look;
    const splats: [BufferImageSource, BufferImageSource] = [splatSource(ground.weights[0], w, h), splatSource(ground.weights[1], w, h)];
    const uniforms = new UniformGroup({
      uMapSize: { value: new Float32Array([doc.width, doc.height]), type: 'vec2<f32>' },
      uOrigin: { value: new Float32Array([origin.x, origin.y]), type: 'vec2<f32>' },
      uTileA: { value: new Float32Array([2, 2, 2, 2]), type: 'vec4<f32>' },
      uTileB: { value: new Float32Array([2, 2, 2, 2]), type: 'vec4<f32>' },
      uBorders: { value: 1, type: 'f32' },
      uLodBias: { value: lodBias, type: 'f32' },
      uCoverage: { value: coverage || open ? 1 : 0, type: 'f32' },
      uOpen: { value: open ? 1 : 0, type: 'f32' },
      uUseA: { value: new Float32Array(4), type: 'vec4<f32>' },
      uUseB: { value: new Float32Array(4), type: 'vec4<f32>' },
    });
    const solid = new Uint8Array(doc.width * doc.height * 4);
    const solidSource = new BufferImageSource({
      resource: solid, width: doc.width, height: doc.height,
      format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'nearest', addressMode: 'clamp-to-edge',
    });
    const resources: Record<string, unknown> = { uSplat0: splats[0], uSplat1: splats[1], uSolid: solidSource, groundUniforms: uniforms };
    for (let i = 0; i < GROUND_SLOTS; i++) resources[`uTex${i}`] = textures.blank;
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, doc.width, 0, doc.width, doc.height, 0, doc.height]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    super({ geometry, shader: Shader.from({ gl: { vertex: groundVertex, fragment: groundFragment }, resources }) });
    this.splats = splats;
    this.uniforms = uniforms;
    this.solid = solid;
    this.solidSource = solidSource;
    this.walls = wallEdges(doc);
    this.updateSolid({ x0: 0, y0: 0, x1: doc.width - 1, y1: doc.height - 1 });
    this.syncSlots();
  }

  /** Re-read which textures the slots use, whether borders are on, and where walls cut borders off (call after any of them changes). */
  syncSlots(): void {
    const walls = wallEdges(this.doc);
    if (!sameBytes(walls.h, this.walls.h) || !sameBytes(walls.v, this.walls.v)) {
      this.walls = walls;
      this.updateSolid({ x0: 0, y0: 0, x1: this.doc.width - 1, y1: this.doc.height - 1 });
    }
    const tiles = new Float32Array(GROUND_SLOTS).fill(2);
    const use = new Float32Array(GROUND_SLOTS);
    this.ground.slots.forEach((id, i) => {
      use[i] = id ? 1 : 0;
      const meta = id ? this.lib.get(id) : undefined;
      if (meta) tiles[i] = meta.width / meta.pxPerSquare;
      if (this.slotIds[i] === id) return;
      this.slotIds[i] = id;
      const res = this.shader!.resources;
      if (!id) {
        res[`uTex${i}`] = this.textures.blank;
        return;
      }
      res[`uTex${i}`] = this.textures.blank;
      const p = this.textures.get(id).then((t) => {
        if (this.destroyed || this.slotIds[i] !== id) return;
        if (!this.textures.isMissing(t)) t.source.style.addressMode = 'repeat';
        res[`uTex${i}`] = t.source as TextureSource;
      });
      this.pending.add(p);
      void p.finally(() => this.pending.delete(p));
    });
    (this.uniforms.uniforms.uTileA as Float32Array).set(tiles.subarray(0, 4));
    (this.uniforms.uniforms.uTileB as Float32Array).set(tiles.subarray(4, 8));
    (this.uniforms.uniforms.uUseA as Float32Array).set(use.subarray(0, 4));
    (this.uniforms.uniforms.uUseB as Float32Array).set(use.subarray(4, 8));
    this.uniforms.uniforms.uBorders = bordersOn(this.doc) ? 1 : 0;
    this.uniforms.update();
  }

  /** Frees the textures made here too: each holds a whole layer's weights, on the graphics card and in memory. */
  override destroy(options?: Parameters<Mesh['destroy']>[0]): void {
    const { geometry, shader } = this, own = [...this.splats, this.solidSource];
    super.destroy(options);
    geometry.destroy(true);
    shader!.destroy();
    for (const s of own) s.destroy();
  }

  /** Resolves once every slot texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /**
   * Mark the weights as changed; they are re-uploaded once before the next frame. With `rect`, only
   * the squares it touches are re-checked for borders; without it, every square is.
   */
  markDirty(rect?: GroundRect): void {
    this.dirty = true;
    const d = this.doc;
    const span: SquareSpan = rect
      ? {
          x0: Math.max(0, Math.floor(rect.mx / MASK_PX_PER_SQUARE)),
          y0: Math.max(0, Math.floor(rect.my / MASK_PX_PER_SQUARE)),
          x1: Math.min(d.width - 1, Math.ceil((rect.mx + rect.w) / MASK_PX_PER_SQUARE) - 1),
          y1: Math.min(d.height - 1, Math.ceil((rect.my + rect.h) / MASK_PX_PER_SQUARE) - 1),
        }
      : { x0: 0, y0: 0, x1: d.width - 1, y1: d.height - 1 };
    const cur = this.solidDirty;
    this.solidDirty = cur
      ? { x0: Math.min(cur.x0, span.x0), y0: Math.min(cur.y0, span.y0), x1: Math.max(cur.x1, span.x1), y1: Math.max(cur.y1, span.y1) }
      : span;
  }

  /** Called once per frame by the renderer. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.splats[0].update();
    this.splats[1].update();
    if (this.solidDirty) {
      this.updateSolid(this.solidDirty);
      this.solidDirty = null;
    }
  }

  private updateSolid(span: SquareSpan): void {
    updateSolidMap(this.doc, this.solid, span, this.walls, this.ground, this.look.open);
    this.solidSource.update();
  }
}
