import { liesUnder } from '../../assets/artRules';
import { STARTER_COMPANIONS } from '../../assets/starterArt';
import { addObject, batch } from '../../model/commands';
import { putObject, type TurnWay } from '../../model/placement';
import { rugZ, topZ } from '../../model/rugs';
import { resized, turnOne } from '../../model/turnItems';
import type { AssetId, PlacedObject } from '../../model/types';
import type { ActionId } from '../keymap';
import { newId, type ObjectLook, type ToolContext, type ToolPointer } from './tool';

/** The keys that turn and mirror. */
export const TURNS: Partial<Record<ActionId, TurnWay>> = { rotate: 'right', 'rotate-back': 'left', flip: 'mirror' };

/** A place under the pointer, and whether Alt was held there. */
type Spot = Pick<ToolPointer, 'grid' | 'alt'>;

const snapHalf = (v: number) => Math.round(v * 2) / 2;

/** The object in the GM's hand: how it is turned and sized, and its preview under the pointer. */
export class Placing {
  private held: Omit<ObjectLook, 'id' | 'pos'> | null = null;
  /** The ids its one or two pieces will be placed with, so that the preview shows the versions they will have. */
  private ids: string[] = [];
  /** Where the preview shows; null while the pointer isn't over the map. */
  private at: Spot | null = null;

  constructor(private ctx: ToolContext) {}

  get asset(): AssetId | null {
    return this.held?.asset ?? null;
  }

  /** Whether Alt was held when the pointer last moved over the map. */
  get alt(): boolean {
    return this.at?.alt ?? false;
  }

  /** Takes `asset` in the hand, upright and at its own size, or with null puts away what was there. */
  arm(asset: AssetId | null): void {
    this.hide();
    this.held = asset ? { asset, rotation: 0, scale: 1, flipX: false } : null;
    this.renew();
  }

  private renew(): void {
    this.ids = [newId(), newId()];
  }

  move({ grid, alt }: Spot): void {
    this.at = { grid, alt };
    this.show();
  }

  /** Alt pressed or let go: the preview shows the place that counts now, without waiting for the pointer to move. */
  setAlt(alt: boolean): void {
    if (this.at && this.at.alt !== alt) this.move({ grid: this.at.grid, alt });
  }

  hide(): void {
    if (!this.at) return;
    this.at = null;
    this.ctx.setPreviewObject(null);
  }

  /** Turns, mirrors or sizes what is in the hand; false for any other action, or with nothing there. A key held down (`repeat`) mirrors once. */
  act(action: ActionId, repeat = false): boolean {
    const h = this.held, way = TURNS[action];
    if (!h) return false;
    if (way) return (way === 'mirror' && repeat) || this.turn(way);
    if (action !== 'bigger' && action !== 'smaller') return false;
    h.scale = resized(h.scale, action);
    this.show();
    return true;
  }

  /** Turns or mirrors what is in the hand; false with nothing there. */
  turn(way: TurnWay): boolean {
    const h = this.held;
    if (!h) return false;
    // Two pieces mirror as a pair does on the map, which also turns their angle round.
    const pair = way === 'mirror' && STARTER_COMPANIONS[h.asset];
    const { rotation, flipX } = pair ? putObject({ mirror: true, quarters: 0, d: { x: 0, y: 0 } }, { ...h, pos: { x: 0, y: 0 } }) : { ...h, ...turnOne(h, way) };
    Object.assign(h, { rotation, flipX });
    this.show();
    return true;
  }

  /** What a press at `at` adds: a piece with a companion (the windmill's sails) brings it along on top. */
  private pieces({ asset, ...how }: NonNullable<Placing['held']>, { grid, alt }: Spot): ObjectLook[] {
    const companion = STARTER_COMPANIONS[asset], pos = this.ctx.free(alt) ? grid : { x: snapHalf(grid.x), y: snapHalf(grid.y) };
    return (companion ? [asset, companion] : [asset]).map((a, i) => ({ id: this.ids[i], asset: a, pos: { ...pos }, ...how }));
  }

  private show(): void {
    if (this.held && this.at) this.ctx.setPreviewObject(this.pieces(this.held, this.at));
  }

  /** Adds what is in the hand to the map, in one step, and selects it; false, after a notice, when its layer is hidden or locked. */
  place(press: Spot): boolean {
    const h = this.held;
    if (!h) return false;
    // It lands where it was seen: where the pointer stands still, Alt counts as the preview showed it.
    const { at: seen } = this, at = seen && seen.grid.x === press.grid.x && seen.grid.y === press.grid.y ? seen : press;
    this.move(at);
    const { doc } = this.ctx, layer = this.ctx.useLayer('objects');
    if (!layer) return false;
    const z = liesUnder(h.asset) ? rugZ(doc, layer.id) : topZ(doc);
    const placed = this.pieces(h, at).map((o, i): PlacedObject => ({ ...o, z: z + i, layer: layer.id }));
    this.ctx.applyPlaced({ command: placed.length > 1 ? batch('Place', placed.map(addObject)) : addObject(placed[0]), ids: placed.map((o) => o.id), ground: [] });
    // Another one is in the hand now.
    this.renew();
    this.show();
    return true;
  }
}
