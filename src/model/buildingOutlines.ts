import { outlineOf } from '../assets/artRules';
import { STARTER_PROPS } from '../assets/starterArt';
import { itemLayer } from './layers';
import type { AssetId, MapDoc, Vec2 } from './types';

/** A square of side `s` with its corners cut by 0.29 × the side. */
function octagon(s: number): Vec2[] {
  const h = s / 2, c = 0.29 * s;
  return [
    { x: -h + c, y: -h }, { x: h - c, y: -h }, { x: h, y: -h + c }, { x: h, y: h - c },
    { x: h - c, y: h }, { x: -h + c, y: h }, { x: -h, y: h - c }, { x: -h, y: -h + c },
  ];
}

const foot = (kind: string) => STARTER_PROPS[kind];

/** Where the buildings that don't fill their picture are painted: left, top, right and bottom in pixels, then the picture's size. */
const PAINTED: Record<string, [number, number, number, number, number, number]> = {
  cottage: [57, 6, 454, 762, 512, 768],
  house: [125, 5, 644, 1019, 768, 1024],
  tavern: [114, 4, 909, 1530, 1024, 1536],
  barn: [37, 4, 730, 1275, 768, 1280],
  gatehouse: [5, 105, 1020, 664, 1024, 768],
};

/** The painted part of a building, in squares from the middle of its picture, where the paint needn't be centred. */
function painted(kind: string) {
  const [left, top, right, bottom, pw, ph] = PAINTED[kind] ?? [0, 0, 1, 1, 1, 1], { w, h } = foot(kind);
  return { left: (left / pw - 0.5) * w, top: (top / ph - 0.5) * h, right: (right / pw - 0.5) * w, bottom: (bottom / ph - 0.5) * h };
}

const rect = (left: number, top: number, right: number, bottom: number): Vec2[] => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];

function box(kind: string): Vec2[][] {
  const { left, top, right, bottom } = painted(kind);
  return [rect(left, top, right, bottom)];
}

/**
 * Two towers with a 2-square passage between them. Their outer sides stay on the picture's edges, 0.04 beyond the
 * paint: walls snapped to the grid end there.
 */
function gatehouse(): Vec2[][] {
  const { top, bottom } = painted('gatehouse'), side = foot('gatehouse').w / 2;
  return [rect(-side, top, -1, bottom), rect(1, top, side, bottom)];
}

/**
 * Where each building, pillar and rock column blocks sight in Roll20: loops in squares, centred on the
 * piece as placed unturned at scale 1. Buildings block it where they are painted. Pillars and rock columns
 * are a little inside their paint, so players still see the stone itself.
 */
export const BUILDING_OUTLINES: Record<AssetId, Vec2[][]> = {
  'starter:cottage': box('cottage'),
  'starter:house': box('house'),
  'starter:tavern': box('tavern'),
  'starter:barn': box('barn'),
  'starter:square-tower': box('square-tower'),
  'starter:windmill': [octagon(foot('windmill').w)],
  'starter:round-tower': [octagon(foot('round-tower').w)],
  'starter:gatehouse': gatehouse(),
  'starter:pillar': [octagon(0.8)],
  'starter:rock-column': [octagon(1.5)],
};

const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

/**
 * The outlines of the buildings and pillars placed on visible layers, in map squares, as closed loops (the
 * first point repeated): scaled, mirrored by flipX, then turned by the rotation about the piece's centre.
 */
export function objectOutlines(doc: MapDoc): Vec2[][] {
  const out: Vec2[][] = [];
  for (const o of doc.objects) {
    const loops = BUILDING_OUTLINES[o.asset] ?? outlineOf(o.asset);
    const layer = itemLayer(doc, o);
    if (!loops || !layer || layer.hidden) continue;
    const a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    const sx = o.flipX ? -o.scale : o.scale;
    for (const loop of loops) {
      const pts = loop.map((p) => {
        const x = p.x * sx, y = p.y * o.scale;
        return { x: round(o.pos.x + x * cos - y * sin), y: round(o.pos.y + x * sin + y * cos) };
      });
      out.push([...pts, pts[0]]);
    }
  }
  return out;
}
