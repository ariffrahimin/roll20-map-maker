import type { MapDoc } from '../model/types';
import { millbrook } from './maps/millbrook';
import { greywatchKeep } from './maps/greywatchKeep';
import { crossingInn } from './maps/crossingInn';
import { underHollow } from './maps/underHollow';
import { forestCrossroads } from './maps/forestCrossroads';
import { snowboundWatchtower } from './maps/snowboundWatchtower';
import { oasisRuins } from './maps/oasisRuins';
import { bogHut } from './maps/bogHut';

/** A finished map a GM can start from: built fresh, the same every time, from starter art only. */
export interface MapTemplate {
  id: string;
  name: string;
  /** One line about the map, shown on its card. */
  blurb: string;
  width: number;
  height: number;
  build(): MapDoc;
}

export const TEMPLATES: readonly MapTemplate[] = [
  millbrook, greywatchKeep, crossingInn, underHollow,
  forestCrossroads, snowboundWatchtower, oasisRuins, bogHut,
];

export function templateById(id: string): MapTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
