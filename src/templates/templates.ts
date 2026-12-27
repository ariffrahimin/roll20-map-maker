import { createMap } from '../model/mapDoc';
import type { MapDoc } from '../model/types';
import { millbrook } from './maps/millbrook';
import { greywatchKeep } from './maps/greywatchKeep';
import { crossingInn } from './maps/crossingInn';
import { underHollow } from './maps/underHollow';
import { forestCrossroads } from './maps/forestCrossroads';
import { snowboundWatchtower } from './maps/snowboundWatchtower';
import { oasisRuins } from './maps/oasisRuins';
import { bogHut } from './maps/bogHut';
import { sunkenCrypt } from './maps/sunkenCrypt';
import { glimmerCave } from './maps/glimmerCave';
import { ashdownManor } from './maps/ashdownManor';
import { alderBridge } from './maps/alderBridge';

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
  sunkenCrypt, glimmerCave, ashdownManor, alderBridge,
];

export function templateById(id: string): MapTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

/** What the New map window asks for: a name, and a template's id or a blank map's size. */
export type NewMapChoice = { name: string; width: number; height: number; template?: string };

/** The new map for a New map window choice: the template or a pack's map built and given the chosen name, or a blank map. */
export function mapFromChoice(c: NewMapChoice, packMaps: readonly MapTemplate[] = []): MapDoc {
  const t = c.template ? templateById(c.template) ?? packMaps.find((m) => m.id === c.template) : undefined;
  if (!t) return createMap({ name: c.name, width: c.width, height: c.height });
  const doc = t.build();
  doc.name = c.name;
  return doc;
}
