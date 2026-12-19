# Layers (update 2 of 2) — design

## Why

The GM tester uses Inkarnate and asked for an "object and layer" structure like it: see a busy
map as a stack of layers, put things on the layer you choose, and hide, lock or reorder a whole
layer at once. Today the map is drawn in a fixed order (ground, paths, scatter, objects, lights,
walls), objects only carry a hidden stacking number, and nothing can be hidden or locked.

Success: a GM can build a map in layers the way they do in Inkarnate (several painted ground
layers, several object layers), keep a GM-only layer out of the export, and find any object
through the layers list.

Update 1 (`2026-12-19-new-look-design.md`) ships first; this design assumes its layout and
themes.

## Decided with the owner

- **Everything is a layer** (option C), including several painted ground layers.
- **A paint layer holds several textures** (up to 8, blended with ragged borders, as the ground
  does today) and is see-through wherever nothing is painted on it.
- **At most 8 paint layers per map** (memory: a 100×100 map's paint layer is about 20 MB).
- **Hidden layers are left out of the exported image**, so a GM can keep a "Secret loot" layer.
- Layout and behaviour as in the mockup's layers panel (canvas "Map Maker new look and layers").

## Goals

- A layers panel at the top of the right panel; the selection/tool panel below it.
- Four kinds of layer: **paint**, **objects**, **walls**, **lights**.
- Add, rename, delete, reorder, hide and lock layers; every change is one undo step.
- Object layers open into a list of what they hold; clicking a row selects it on the map.
- Old maps open looking exactly as before; nothing is lost.

## Non-goals

- More than one walls layer or lights layer.
- Layer opacity, blend modes, layer groups/folders, merging or flattening layers.
- Reordering objects by dragging inside a layer's list (To front / To back stay).
- Per-layer export (one image per layer).

## Anti-goals

- A map that looks different after opening in update 2 than it did in update 1.
- Tools that silently do nothing: if a tool can't act on a hidden or locked layer, it says why.
- Walls or lights going missing from Roll20's dynamic lighting because a layer was hidden.

## The model

`MapDoc` gets `version: 2` and `layers: Layer[]`, ordered bottom to top.

```ts
type LayerKind = 'paint' | 'objects' | 'walls' | 'lights';
interface LayerBase { id: string; kind: LayerKind; name: string; hidden?: boolean; locked?: boolean }
interface PaintLayer extends LayerBase { kind: 'paint'; ground: GroundState }
interface ObjectLayer extends LayerBase { kind: 'objects' }
interface WallsLayer extends LayerBase { kind: 'walls' }
interface LightsLayer extends LayerBase { kind: 'lights' }
```

- `doc.ground` moves into the bottom paint layer (the **base layer**).
- `doc.objects`, `doc.scatter` and `doc.paths` stay where they are, and each item gains
  `layer: string`, the id of an object layer. (Keeping the arrays keeps today's commands and
  tools working; the renderer groups by layer.)
- `doc.walls` and `doc.lights` are drawn where the walls and lights layers sit.
- Inside one object layer, draw order is as today: paths, then scatter areas, then objects by
  `z`.

**Paint layers.** The base layer behaves exactly as the ground does today (weights sum to 255;
fully covered). Every other paint layer starts empty: its weights sum to 0..255 per mask pixel,
and the sum is that pixel's coverage (0 = see-through). Its 8 slots start empty; using a
texture on it puts the texture in a free slot of that layer, as in update 1's Textures tab.

**Rules for special layers.**
- The base layer is always the bottom layer: it can't be moved, deleted or hidden; it can be
  renamed and locked.
- The walls layer and the lights layer each exist exactly once: they can be moved, renamed,
  hidden and locked, not deleted or duplicated.
- Paint and object layers can be added, moved, renamed, hidden, locked and deleted. Deleting a
  layer that holds anything asks first and deletes its contents (one undo step).
- Adding a paint layer when there are already 8 is refused with a message.

**Opening old maps (version 1).** Converted on load to: Base ground (the old ground), Objects
(all objects, scatter areas and paths), Lights, Walls, in that order, which is today's draw
order. Saving writes version 2. The app before update 2 refuses version-2 files with its
existing "made by a newer version" message, so testers must update.

## Behaviour

**Selected layer.** One layer is selected at a time (highlighted in the panel). New things go
on it:
- Choosing the Paint tool, or a texture, while the selected layer is not a paint layer selects
  the paint layer used last (at first, the base layer).
- Placing an object, drawing a scatter area or a path while the selected layer is not an object
  layer selects the object layer used last (at first, the bottom-most object layer; if there is
  none, one named "Objects" is added).
- The Walls tool selects the walls layer and the Lights tool the lights layer.
- The Rooms tool doesn't change the selected layer: its walls go on the walls layer and its
  floor is painted on the paint layer used last. If either of those is locked, it shows the
  notice and does nothing.
- The library footer shows "Painting on <layer>" or "Placing on <layer>".

**Hidden layers** are not drawn in the editor and their contents can't be selected. In the
exported image they are left out. For Roll20's dynamic lighting, walls, doors, windows and
lights are written to the .uvtt file whether or not their layer is hidden (hiding them only
leaves their drawing out of the picture).

**Locked layers** are drawn but their contents can't be selected, moved, painted, erased or
deleted. A tool used on a locked layer shows a short notice ("House floor is locked") and does
nothing.

**Selecting on the map** works as today: the topmost visible, unlocked thing under the pointer,
from any layer. Selecting something makes its layer the selected layer and opens it in the
panel with that row highlighted.

**Erasing paint.** The Paint tool gets an Erase mode for paint layers other than the base (it
lowers coverage). On the base layer, painting works as today (one texture replaces another).

**Moving things between layers.** The selection panel gets a "Layer" dropdown listing object
layers; changing it moves the selected objects/areas/paths (one undo step). Dropping a list
row onto another object layer in the panel does the same.

**The panel** (see the mockup):
- Header "Layers" and an **Add layer** button: menu with Paint layer / Object layer. A new
  layer goes directly above the selected one and is selected; its name is "Paint layer N" /
  "Object layer N", renamed by double-clicking (or ⋯ → Rename).
- One row per layer, top of the list = top of the map: expand chevron (object layers), a badge
  (paint: the swatch of its first texture; others: the kind's icon), name, a summary line
  ("10 objects", "Paint · 3 textures", "1 door · 2 windows", "2 lights"; for a hidden layer
  "Hidden · left out of export"), eye button, lock button, and ⋯ (Rename, Move up, Move down,
  Delete) for keyboard users.
- Drag rows to reorder (base layer excluded).
- An open object layer lists its contents: objects by name with a thumbnail, scatter areas as
  "Scatter: <preset>", paths as "Path: <style>"; first 5, then "Show N more".
- Below the list: the selection or tool panel from update 1.

All layer operations (add, delete, rename, move, hide, lock, move-to-layer) are commands and
undo like everything else.

## Constraints

- Map look unchanged for converted maps (pixel-identical export of a converted v1 map, checked
  by a test).
- Memory: at most 8 paint layers; slots and weight maps for a new paint layer are created when
  first painted on.
- Rendering speed: the existing speed checks keep passing locally with a map of 4 paint layers.
- Existing tests keep passing, adapted only where the model moved (`doc.ground` →
  base layer).

## Approaches considered

For storing objects:
1. **Keep the arrays, add a `layer` id to each item** (chosen). Smallest change to commands,
   tools, tests and the file format; layer order lives in `doc.layers`.
2. **Move items into their layer** (`layer.objects[]`). Cleaner on paper, but every command,
   tool, selection and test that touches `doc.objects` changes.

For paint layers (decided with the owner): one texture per layer; **several textures per layer
(chosen)**; four textures per layer.

## Left to the builder

- How the renderer stacks layer containers and how the ground shader outputs coverage.
- The panel's drag-and-drop mechanics, as long as Move up / Move down give the same result by
  keyboard.
- Wording of notices, within the rules above.
