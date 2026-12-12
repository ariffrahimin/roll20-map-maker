/** Built-in props, drawn top-down with canvas 2D at 256 px per square. */
export const PROP_PX_PER_SQUARE = 256;

export const STARTER_PROPS = {
  crate: { w: 1, h: 1, label: 'Crate' },
  barrel: { w: 1, h: 1, label: 'Barrel' },
  table: { w: 2, h: 1, label: 'Table' },
  chair: { w: 1, h: 1, label: 'Chair' },
  bed: { w: 1, h: 2, label: 'Bed' },
  rock: { w: 1, h: 1, label: 'Rock' },
  tree: { w: 2, h: 2, label: 'Tree' },
  bush: { w: 1, h: 1, label: 'Bush' },
  chest: { w: 1, h: 1, label: 'Chest' },
  'door-frame': { w: 1, h: 1, label: 'Door frame' },
  bookshelf: { w: 2, h: 1, label: 'Bookshelf' },
  'torch-stand': { w: 1, h: 1, label: 'Torch stand' },
  well: { w: 1, h: 1, label: 'Well' },
  campfire: { w: 1, h: 1, label: 'Campfire' },
  statue: { w: 1, h: 1, label: 'Statue' },
} as const;
export type StarterProp = keyof typeof STARTER_PROPS;

type Ctx = CanvasRenderingContext2D;
const S = PROP_PX_PER_SQUARE;

function withShadow(ctx: Ctx, draw: () => void): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = S * 0.06;
  ctx.shadowOffsetX = S * 0.03;
  ctx.shadowOffsetY = S * 0.04;
  draw();
  ctx.restore();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, lw = S * 0.02): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = S * 0.02): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function blob(ctx: Ctx, cx: number, cy: number, r: number, lobes: number, fill: string, seed: number): void {
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const k = 1 + 0.12 * Math.sin(a * lobes + seed) + 0.06 * Math.sin(a * (lobes + 3) + seed * 2);
    const x = cx + Math.cos(a) * r * k, y = cy + Math.sin(a) * r * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

const WOOD = '#8a5a32', WOOD_DARK = '#5c3a1e', WOOD_LIGHT = '#a8743f', IRON = '#4a4a50', STONE = '#8f8c86', STONE_DARK = '#5e5b56';

const drawers: Record<StarterProp, (ctx: Ctx) => void> = {
  crate: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.14, S * 0.14, S * 0.72, S * 0.72, S * 0.03, WOOD, WOOD_DARK, S * 0.04));
    ctx.strokeStyle = WOOD_DARK;
    ctx.lineWidth = S * 0.05;
    ctx.beginPath();
    ctx.moveTo(S * 0.18, S * 0.18); ctx.lineTo(S * 0.82, S * 0.82);
    ctx.moveTo(S * 0.82, S * 0.18); ctx.lineTo(S * 0.18, S * 0.82);
    ctx.stroke();
  },
  barrel: (ctx) => {
    withShadow(ctx, () => circle(ctx, S / 2, S / 2, S * 0.34, WOOD_LIGHT, IRON, S * 0.05));
    circle(ctx, S / 2, S / 2, S * 0.22, WOOD, IRON, S * 0.025);
    circle(ctx, S / 2, S / 2, S * 0.04, WOOD_DARK);
  },
  table: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.1, S * 0.18, S * 1.8, S * 0.64, S * 0.06, WOOD_LIGHT, WOOD_DARK, S * 0.035));
    ctx.strokeStyle = 'rgba(92,58,30,0.5)';
    ctx.lineWidth = S * 0.012;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(S * 0.14, S * (0.18 + 0.16 * i)); ctx.lineTo(S * 1.86, S * (0.18 + 0.16 * i)); ctx.stroke();
    }
  },
  chair: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.26, S * 0.3, S * 0.48, S * 0.46, S * 0.05, WOOD_LIGHT, WOOD_DARK, S * 0.03));
    roundRect(ctx, S * 0.24, S * 0.2, S * 0.52, S * 0.12, S * 0.03, WOOD, WOOD_DARK, S * 0.03);
  },
  bed: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.12, S * 0.08, S * 0.76, S * 1.84, S * 0.05, WOOD, WOOD_DARK, S * 0.035));
    roundRect(ctx, S * 0.17, S * 0.42, S * 0.66, S * 1.44, S * 0.04, '#7b3b3b');
    roundRect(ctx, S * 0.22, S * 0.16, S * 0.56, S * 0.24, S * 0.08, '#efe8da', '#b8ae9c');
    roundRect(ctx, S * 0.17, S * 0.42, S * 0.66, S * 0.18, S * 0.02, '#e6dcc6');
  },
  rock: (ctx) => {
    withShadow(ctx, () => blob(ctx, S / 2, S / 2, S * 0.34, 5, STONE, 1.3));
    blob(ctx, S * 0.44, S * 0.43, S * 0.18, 4, '#a9a59d', 2.1);
  },
  tree: (ctx) => {
    withShadow(ctx, () => blob(ctx, S, S, S * 0.82, 7, '#2f5a26', 0.7));
    blob(ctx, S * 0.85, S * 0.82, S * 0.5, 6, '#3d7330', 1.9);
    blob(ctx, S * 0.75, S * 0.7, S * 0.24, 5, '#4f8a3c', 3.2);
  },
  bush: (ctx) => {
    withShadow(ctx, () => blob(ctx, S / 2, S / 2, S * 0.36, 6, '#355f2a', 4.1));
    blob(ctx, S * 0.44, S * 0.42, S * 0.2, 5, '#4a7f38', 0.4);
  },
  chest: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.16, S * 0.26, S * 0.68, S * 0.48, S * 0.04, WOOD, WOOD_DARK, S * 0.035));
    ctx.fillStyle = IRON;
    ctx.fillRect(S * 0.3, S * 0.26, S * 0.06, S * 0.48);
    ctx.fillRect(S * 0.64, S * 0.26, S * 0.06, S * 0.48);
    roundRect(ctx, S * 0.45, S * 0.44, S * 0.1, S * 0.12, S * 0.02, '#c9a23a', IRON, S * 0.015);
  },
  'door-frame': (ctx) => {
    withShadow(ctx, () => {
      roundRect(ctx, 0, S * 0.38, S * 0.14, S * 0.24, S * 0.02, STONE, STONE_DARK);
      roundRect(ctx, S * 0.86, S * 0.38, S * 0.14, S * 0.24, S * 0.02, STONE, STONE_DARK);
    });
    roundRect(ctx, S * 0.14, S * 0.44, S * 0.72, S * 0.12, S * 0.01, WOOD, WOOD_DARK, S * 0.02);
  },
  bookshelf: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.06, S * 0.2, S * 1.88, S * 0.6, S * 0.03, WOOD_DARK));
    const colours = ['#7b2f2f', '#2f4f7b', '#3f6b35', '#8a6d2a', '#5a3a6b'];
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = colours[(i * 7) % colours.length];
      ctx.fillRect(S * (0.12 + i * 0.08), S * 0.3, S * 0.065, S * 0.4);
    }
  },
  'torch-stand': (ctx) => {
    withShadow(ctx, () => circle(ctx, S / 2, S / 2, S * 0.16, IRON, '#2a2a2e'));
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.14);
    g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#ffb030'); g.addColorStop(1, 'rgba(255,80,0,0)');
    circle(ctx, S / 2, S / 2, S * 0.14, g);
  },
  well: (ctx) => {
    withShadow(ctx, () => circle(ctx, S / 2, S / 2, S * 0.4, STONE, STONE_DARK, S * 0.04));
    circle(ctx, S / 2, S / 2, S * 0.26, '#1d2a33', STONE_DARK, S * 0.03);
    circle(ctx, S * 0.46, S * 0.46, S * 0.08, '#2e4656');
  },
  campfire: (ctx) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      circle(ctx, S / 2 + Math.cos(a) * S * 0.3, S / 2 + Math.sin(a) * S * 0.3, S * 0.08, STONE, STONE_DARK);
    }
    ctx.strokeStyle = WOOD_DARK;
    ctx.lineWidth = S * 0.06;
    ctx.beginPath();
    ctx.moveTo(S * 0.32, S * 0.36); ctx.lineTo(S * 0.68, S * 0.64);
    ctx.moveTo(S * 0.68, S * 0.36); ctx.lineTo(S * 0.32, S * 0.64);
    ctx.stroke();
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.2);
    g.addColorStop(0, '#fff6c0'); g.addColorStop(0.45, '#ff9a20'); g.addColorStop(1, 'rgba(220,40,0,0)');
    circle(ctx, S / 2, S / 2, S * 0.2, g);
  },
  statue: (ctx) => {
    withShadow(ctx, () => roundRect(ctx, S * 0.16, S * 0.16, S * 0.68, S * 0.68, S * 0.04, STONE_DARK, '#46443f'));
    circle(ctx, S / 2, S / 2, S * 0.24, '#b4b0a6', STONE_DARK);
    circle(ctx, S / 2, S * 0.4, S * 0.1, '#c8c4ba', STONE_DARK, S * 0.015);
  },
};

/** Draw a prop onto a transparent canvas sized w*256 x h*256. */
export function drawProp(ctx: Ctx, kind: StarterProp): void {
  drawers[kind](ctx);
}
