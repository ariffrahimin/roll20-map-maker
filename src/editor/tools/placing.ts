import { STARTER_COMPANIONS, STARTER_UNDER } from '../../assets/starterArt';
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

  hide(): void {
    if (!this.at) return;
    this.at = null;
    this.ctx.setPreviewObject(null);
  }

  /** Turns, mirrors or sizes what is in the hand; false for any other action, or with nothing there. A key held down (`repeat`) mirrors once. */
  act(action: ActionId, repeat = false): boolean {
    const h = this.held, way = TURNS[action];
    if (!h) return false;
    if (way) {
      if (way !== 'mirror' || !repeat) this.turn(h, way);
    } else if (action === 'bigger' || action === 'smaller') h.scale = resized(h.scale, action);
    else return false;
    this.show();
    return true;
  }

  private turn(h: NonNullable<Placing['held']>, way: TurnWay): void {
    // Two pieces mirror as a pair does on the map, which also turns their angle round.
    const pair = way === 'mirror' && STARTER_COMPANIONS[h.asset];
    const { rotation, flipX } = pair ? putObject({ mirror: true, quarters: 0, d: { x: 0, y: 0 } }, { ...h, pos: { x: 0, y: 0 } }) : { ...h, ...turnOne(h, way) };
    Object.assign(h, { rotation, flipX });
  }

  /** What a press at `at` adds: a piece with a companion (the windmill's sails) brings it along on top. */
  private pieces({ asset, ...how }: NonNullable<Placing['held']>, { grid, alt }: Spot): ObjectLook[] {
    const companion = STARTER_COMPANIONS[asset], pos = this.ctx.free(alt) ? grid : { x: snapHalf(grid.x), y: snapHalf(grid.y) };
    return (companion ? [asset, companion] : [asset]).map((a, i) => ({ id: this.ids[i], asset: a, pos: { ...pos }, ...how }));
  }

  private show(): void {
    if (this.held && this.at) this.ctx.setPreviewObject(this.pieces(this.held, this.at));
  }

  /** Adds what is in the hand to the map, in one step, and gives the new ids; null, after a notice, when its layer is hidden or locked. */
  place(at: Spot): string[] | null {
    const h = this.held;
    if (!h) return null;
    this.move(at);
    const { doc } = this.ctx, layer = this.ctx.useLayer('objects');
    if (!layer) return null;
    const z = STARTER_UNDER.has(h.asset) ? rugZ(doc, layer.id) : topZ(doc);
    const placed = this.pieces(h, at).map((o, i): PlacedObject => ({ ...o, z: z + i, layer: layer.id }));
    this.ctx.history.apply(placed.length > 1 ? batch('Place', placed.map(addObject)) : addObject(placed[0]));
    // Another one is in the hand now.
    this.renew();
    this.show();
    return placed.map((o) => o.id);
  }
}
