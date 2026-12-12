import { BufferImageSource, Mesh, MeshGeometry, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { maskSize } from '../model/mapDoc';
import { GROUND_SLOTS, type MapDoc } from '../model/types';
import type { TextureCache } from './textures';

const vertex = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

const fragment = /* glsl */ `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uSplat0;
uniform sampler2D uSplat1;
uniform sampler2D uTex0; uniform sampler2D uTex1; uniform sampler2D uTex2; uniform sampler2D uTex3;
uniform sampler2D uTex4; uniform sampler2D uTex5; uniform sampler2D uTex6; uniform sampler2D uTex7;
uniform vec2 uMapSize;   // squares
uniform vec4 uTileA;     // squares per texture tile, slots 0-3
uniform vec4 uTileB;     // slots 4-7
void main() {
  vec4 a = texture(uSplat0, vUV);
  vec4 b = texture(uSplat1, vUV);
  vec2 sq = vUV * uMapSize;
  vec3 c = texture(uTex0, sq / uTileA.x).rgb * a.r
         + texture(uTex1, sq / uTileA.y).rgb * a.g
         + texture(uTex2, sq / uTileA.z).rgb * a.b
         + texture(uTex3, sq / uTileA.w).rgb * a.a
         + texture(uTex4, sq / uTileB.x).rgb * b.r
         + texture(uTex5, sq / uTileB.y).rgb * b.g
         + texture(uTex6, sq / uTileB.z).rgb * b.b
         + texture(uTex7, sq / uTileB.w).rgb * b.a;
  float total = dot(a, vec4(1.0)) + dot(b, vec4(1.0));
  finalColor = vec4(c / max(total, 0.0001), 1.0);
}`;

function splatSource(data: Uint8ClampedArray, w: number, h: number): BufferImageSource {
  return new BufferImageSource({
    resource: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: w, height: h,
    format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
  });
}

/** The painted ground: up to 8 tiled textures blended by two splat maps. Drawn in grid units. */
export class GroundLayer extends Mesh<MeshGeometry, Shader> {
  private splats: [BufferImageSource, BufferImageSource];
  private uniforms: UniformGroup;
  private dirty = false;
  private slotIds: (string | null)[] = [];
  private pending = new Set<Promise<unknown>>();

  constructor(private doc: MapDoc, private lib: AssetLibrary, private textures: TextureCache) {
    const { w, h } = maskSize(doc);
    const splats: [BufferImageSource, BufferImageSource] = [splatSource(doc.ground.weights[0], w, h), splatSource(doc.ground.weights[1], w, h)];
    const uniforms = new UniformGroup({
      uMapSize: { value: new Float32Array([doc.width, doc.height]), type: 'vec2<f32>' },
      uTileA: { value: new Float32Array([2, 2, 2, 2]), type: 'vec4<f32>' },
      uTileB: { value: new Float32Array([2, 2, 2, 2]), type: 'vec4<f32>' },
    });
    const resources: Record<string, unknown> = { uSplat0: splats[0], uSplat1: splats[1], groundUniforms: uniforms };
    for (let i = 0; i < GROUND_SLOTS; i++) resources[`uTex${i}`] = textures.blank;
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, doc.width, 0, doc.width, doc.height, 0, doc.height]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    super({ geometry, shader: Shader.from({ gl: { vertex, fragment }, resources }) });
    this.splats = splats;
    this.uniforms = uniforms;
    this.syncSlots();
  }

  /** Re-read which textures the slots use (call after slots change). */
  syncSlots(): void {
    const tiles = new Float32Array(GROUND_SLOTS).fill(2);
    this.doc.ground.slots.forEach((id, i) => {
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
        if (this.slotIds[i] !== id) return;
        if (!this.textures.isMissing(t)) t.source.style.addressMode = 'repeat';
        res[`uTex${i}`] = t.source as TextureSource;
      });
      this.pending.add(p);
      void p.finally(() => this.pending.delete(p));
    });
    (this.uniforms.uniforms.uTileA as Float32Array).set(tiles.subarray(0, 4));
    (this.uniforms.uniforms.uTileB as Float32Array).set(tiles.subarray(4, 8));
    this.uniforms.update();
  }

  /** Resolves once every slot texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /** Mark the weights as changed; they are re-uploaded once before the next frame. */
  markDirty(): void {
    this.dirty = true;
  }

  /** Called once per frame by the renderer. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.splats[0].update();
    this.splats[1].update();
  }
}
