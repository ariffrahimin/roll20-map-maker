import { Buffer, BufferUsage, Container, Geometry, Mesh, Shader, UniformGroup } from 'pixi.js';
import { floorShift } from '../model/floors';
import { guideLines } from '../model/floorGuide';
import { partOnMap } from '../model/geometry';
import type { MapDoc, Vec2 } from '../model/types';
import type { SizeOf } from '../rooms/roomMap';

/** Pixels on the page, at every zoom. */
const WIDTH_PX = 1.5;
/** A dash and the gap after it, in squares. Those of doors and windows are short. */
const DASH = [0.3, 0.2], SHORT = [0.1, 0.1];

const vertex = /* glsl */ `#version 300 es
in vec2 aPosition;  // squares
in vec4 aLine;      // the way across the line; how far along it, in squares; which side of it
in vec2 aDash;
out vec2 vAt;       // along in squares, across in pixels of the page
flat out vec2 vDash;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uSize; // pixels of the page per square, those of the screen per one of the page
void main() {
  float reach = ${(WIDTH_PX / 2).toFixed(2)} + 1.0 / uSize.y;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition + aLine.xy * aLine.w * reach / uSize.x, 1.0)).xy, 0.0, 1.0);
  vAt = vec2(aLine.z, aLine.w * reach);
  vDash = aDash;
}`;

const fragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAt;
flat in vec2 vDash;
out vec4 finalColor;
uniform vec2 uSize;
uniform vec3 uColor;
void main() {
  // How far inside the dash, and inside the line, in pixels of the screen.
  float half_ = vDash.x * 0.5, along = (half_ - abs(mod(vAt.x, vDash.x + vDash.y) - half_)) * uSize.x * uSize.y;
  float across = (${(WIDTH_PX / 2).toFixed(2)} - abs(vAt.y)) * uSize.y;
  float a = clamp(along + 0.5, 0.0, 1.0) * clamp(across + 0.5, 0.0, 1.0);
  if (a <= 0.0) discard;
  finalColor = vec4(uColor, 1.0) * a;
}`;

/** The walls, doors and stairs of the next floor as dashed lines, on the screen only. One pair of triangles for each line, so that thousands cost nothing to speak of. */
export class GuideLayer extends Container {
  private uniforms = new UniformGroup({ uSize: { value: new Float32Array([70, 1]), type: 'vec2<f32>' }, uColor: { value: new Float32Array(3), type: 'vec3<f32>' } });
  private mesh: Mesh<Geometry, Shader> | null = null;
  private now: { doc: MapDoc; next: MapDoc; x: number; y: number; width: number; height: number } | null = null;

  /** Shows `next` over `doc`, or nothing. Cheap while both stay the same; `anew` when something changed on `next`. True when it changed. */
  set(doc: MapDoc, next: MapDoc | null, sizeOf: SizeOf, anew = false): boolean {
    const d = next && floorShift(next, doc), { width, height } = doc, was = this.now;
    if (!anew && (next ? was?.doc === doc && was.next === next && was.x === d!.x && was.y === d!.y && was.width === width && was.height === height : !was)) return false;
    this.now = next && { doc, next, ...d!, width, height };
    this.mesh?.geometry.destroy(true);
    this.mesh?.destroy();
    this.mesh = null;
    if (!next) return true;
    const { walls, openings, stairs } = guideLines(doc, next, sizeOf), at: number[] = [], line: number[] = [], dash: number[] = [], index: number[] = [];
    const add = (points: Vec2[], [on, off]: number[]) => points.slice(1).forEach((to, i) => {
      const part = partOnMap(points[i], to, doc);
      if (!part) return;
      const [a, b] = part, len = Math.hypot(b.x - a.x, b.y - a.y), nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len, n = at.length / 2;
      // Begins and ends with half a dash, so that corners are closed.
      const period = len / Math.max(1, Math.round(len / (on + off))), long = (on * period) / (on + off);
      for (const [p, along] of [[a, long / 2], [b, len + long / 2]] as const) for (const side of [-1, 1]) {
        at.push(p.x, p.y);
        line.push(nx, ny, along, side);
        dash.push(long, period - long);
      }
      index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    });
    for (const l of [...walls, ...stairs]) add(l, DASH);
    for (const l of openings) add(l, SHORT);
    if (!index.length) return true;
    const buffer = (data: number[]) => new Buffer({ data: new Float32Array(data), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const geometry = new Geometry({
      attributes: { aPosition: { buffer: buffer(at), format: 'float32x2' }, aLine: { buffer: buffer(line), format: 'float32x4' }, aDash: { buffer: buffer(dash), format: 'float32x2' } },
      indexBuffer: new Buffer({ data: new Uint32Array(index), usage: BufferUsage.INDEX | BufferUsage.COPY_DST }),
    });
    this.mesh = this.addChild(new Mesh<Geometry, Shader>({ geometry, shader: Shader.from({ gl: { vertex, fragment }, resources: { guideUniforms: this.uniforms } }) }));
    return true;
  }

  fitTo(pxPerSquare: number, resolution: number): void {
    const size = this.uniforms.uniforms.uSize as Float32Array;
    if (size[0] === pxPerSquare && size[1] === resolution) return;
    size.set([pxPerSquare, resolution]);
    this.uniforms.update();
  }

  color(c: number): void {
    (this.uniforms.uniforms.uColor as Float32Array).set([(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);
    this.uniforms.update();
  }
}
