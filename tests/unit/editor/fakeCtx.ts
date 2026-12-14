import { AssetLibrary } from '../../../src/assets/library';
import type { ToolContext } from '../../../src/editor/tools/tool';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { placeArea } from '../../../src/model/scatterPlace';
import type { MapDoc, MapPath, Vec2, WallKind } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';

const noPlatform = {} as Platform;

export async function fakeCtx(doc: MapDoc = createMap({ width: 10, height: 10 })) {
  const lib = new AssetLibrary(noPlatform, async () => null);
  await lib.loadStarter();
  const calls = { groundDirty: 0, refresh: 0, preview: null as Vec2[] | null, selected: [] as string[], previewRect: null as { x: number; y: number; w: number; h: number } | null, previewCircle: null as { x: number; y: number; r: number } | null, previewPath: null as MapPath | null, pathHandles: null as Vec2[] | null };
  const ctx: ToolContext & { calls: typeof calls } = {
    doc,
    history: new History(doc),
    lib,
    calls,
    markGroundDirty: () => void calls.groundDirty++,
    refresh: () => void calls.refresh++,
    setPreviewWall: (pts: Vec2[] | null, _k: WallKind) => void (calls.preview = pts),
    setPreviewRect: (r) => void (calls.previewRect = r),
    setPreviewCircle: (c) => void (calls.previewCircle = c),
    setPreviewPath: (p) => void (calls.previewPath = p),
    setPathHandles: (pts) => void (calls.pathHandles = pts),
    pxPerSquare: () => 70,
    select: (ids: string[]) => void (calls.selected = ids),
    selected: () => calls.selected,
    instancesOf: (id: string) => {
      const a = doc.scatter?.find((x) => x.id === id);
      return a ? placeArea(doc, a, lib) : [];
    },
  };
  return ctx;
}

export const ptr = (x: number, y: number, mods: Partial<{ shift: boolean; alt: boolean; mod: boolean; button: number }> = {}) => ({
  grid: { x, y }, screen: { x: x * 70, y: y * 70 }, button: 0, shift: false, alt: false, mod: false, ...mods,
});
export const key = (k: string, mods: Partial<KeyboardEventInit> = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods }) as KeyboardEvent;
