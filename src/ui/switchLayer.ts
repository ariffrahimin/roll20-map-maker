import type { App } from '../app';
import { setLayerHidden, setLayerLocked } from '../model/layerCommands';
import { setTextFlag } from '../model/textCommands';
import type { TextRow } from '../model/texts';
import type { Layer } from '../model/types';

/** Hides, shows, locks or unlocks a layer, all names or all notes as one step, and shows it on the map. */
export function switchLayer(app: App, layer: Layer | TextRow, what: 'hidden' | 'locked', on: boolean): void {
  if (layer.id === 'text:names' || layer.id === 'text:notes') app.history.apply(setTextFlag(layer.id === 'text:names' ? 'names' : 'notes', what, on));
  else app.history.apply((what === 'hidden' ? setLayerHidden : setLayerLocked)(layer.id, on));
  app.refresh();
  if (what === 'hidden' && 'kind' in layer && layer.kind === 'paint') app.markGroundDirty();
}
