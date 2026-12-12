import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { MapDoc } from '../model/types';

let glowTexture: Texture | null = null;
function glow(): Texture {
  if (glowTexture) return glowTexture;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTexture = Texture.from(c);
  return glowTexture;
}

/** Editor preview of lights: an additive glow plus a small handle. Exported as data, never baked. */
export class LightLayer extends Container {
  private glows = new Container();
  private handles = new Graphics();

  constructor() {
    super();
    this.addChild(this.glows, this.handles);
  }

  sync(doc: MapDoc): void {
    this.glows.removeChildren().forEach((c) => c.destroy());
    this.handles.clear();
    for (const l of doc.lights) {
      const s = new Sprite({ texture: glow(), anchor: 0.5, blendMode: 'add' });
      s.width = s.height = l.radius * 2;
      s.position.set(l.pos.x, l.pos.y);
      s.tint = l.color;
      s.alpha = 0.55 * l.intensity;
      this.glows.addChild(s);
      this.handles.circle(l.pos.x, l.pos.y, 0.16).fill({ color: l.color }).stroke({ width: 0.04, color: 0x000000, alpha: 0.7 });
    }
  }
}
