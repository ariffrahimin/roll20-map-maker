import type { App } from '../app';
import { setLayerHidden, setLayerLocked } from '../model/layerCommands';
import type { Layer } from '../model/types';

/** Hides, shows, locks or unlocks a layer as one step, and shows it on the map. */
export function switchLayer(app: App, layer: Layer, what: 'hidden' | 'locked', on: boolean): void {
  app.history.apply((what === 'hidden' ? setLayerHidden : setLayerLocked)(layer.id, on));
  app.refresh();
  if (what === 'hidden' && layer.kind === 'paint') app.markGroundDirty();
}
