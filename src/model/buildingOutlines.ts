import { STARTER_PROPS } from '../assets/starterArt';
import { itemLayer } from './layers';
import type { AssetId, MapDoc, Vec2 } from './types';

const rect = (w: number, h: number): Vec2[] => [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];

/** A square of side `s` with its corners cut by 0.29 × the side. */
function octagon(s: number): Vec2[] {
  const h = s / 2, c = 0.29 * s;
  return [
    { x: -h + c, y: -h }, { x: h - c, y: -h }, { x: h, y: -h + c }, { x: h, y: h - c },
    { x: h - c, y: h }, { x: -h + c, y: h }, { x: -h, y: h - c }, { x: -h, y: -h + c },
  ];
}

const foot = (kind: string) => STARTER_PROPS[kind];
const box = (kind: string) => [rect(foot(kind).w, foot(kind).h)];

/**
 * Where each building, pillar and rock column blocks sight in Roll20: loops in squares, centred on the
 * piece as placed unturned at scale 1. The gatehouse is two towers with a 2-square passage between them.
 * Pillars and rock columns are a little inside their paint, so players still see the stone itself.
 */
export const BUILDING_OUTLINES: Record<AssetId, Vec2[][]> = {
  'starter:cottage': box('cottage'),
  'starter:house': box('house'),
  'starter:tavern': box('tavern'),
  'starter:barn': box('barn'),
  'starter:square-tower': box('square-tower'),
  'starter:windmill': [octagon(foot('windmill').w)],
  'starter:round-tower': [octagon(foot('round-tower').w)],
  'starter:gatehouse': [
    [{ x: -4, y: -3 }, { x: -1, y: -3 }, { x: -1, y: 3 }, { x: -4, y: 3 }],
    [{ x: 1, y: -3 }, { x: 4, y: -3 }, { x: 4, y: 3 }, { x: 1, y: 3 }],
  ],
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
    const loops = BUILDING_OUTLINES[o.asset];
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
