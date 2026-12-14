# Paths — design

Date: 2026-12-14. Status: written from the conversation; builder check done, waiting for the user's approval. This is the third gap against Canvas of Kings, after Rooms and Scatter areas; art comes next.

## Intent

In Canvas of Kings, a road or a river is one gesture: you lay down a curve and it becomes a textured road with natural edges, which you can still reshape later. In Map Maker today, the only way to make a road is to paint it square by square with the ground brush, which gives stair-stepped edges, uses up a ground texture slot, and can't be moved afterwards.

The audience is GMs building outdoor maps: a road through the forest they just scattered, a river across the map, a trail to a hut. Success means a GM can draw a winding road in a few clicks, widen it or switch it from dirt to cobblestone later, drag a bend to make room for a building, and see it in the Roll20 export.

## Goals

- Draw roads, trails, rivers and streams as smooth curves.
- A path stays one editable thing (the user's choice, matching Scatter areas): its bend points, width, texture and edge look can all be changed later.
- Natural, ragged edges rather than ruler-straight stripes.
- Paths work with what's already there: ground painting, scatter areas, rooms, walls, export, saving, undo.

## Non-goals

- Flowing-water animation. Rivers are a still water texture.
- Bridges (place a prop), fords, or any automatic terrain change.
- Closed loops, lakes or ponds (paint water with the ground brush).
- Width that changes along one path.
- Props that follow a path (fences, hedges along a road).
- Snapping path points to the grid.
- Adding points by clicking beyond the ends of a finished path. To lengthen a finished path, drag its end point or insert points.
- Paths blocking sight or movement in the Roll20 export. A river is just picture.

## Anti-goals

- Drawing or moving a path must never damage ground painting underneath it.
- Paths must not look like flat stripes with ruler-straight edges.
- Moving one bend point must not make the edges of the whole path jitter: only the part near the moved point changes.
- Paths must not use up the map's 8 ground texture slots.

## What the user sees and does

- **Toolbar:** a **Paths** tool after Scatter, shortcut **P**. Other shortcuts are unchanged.
- **Drawing a new path** (with no path selected):
  - Each click adds a point. The path is a smooth curve that passes through every point, previewed as you move the pointer.
  - **Double-click** or **Enter** finishes the path. **Backspace** removes the last point while drawing. **Esc** cancels the unfinished path.
  - A path needs at least 2 points; finishing with fewer is the same as cancelling.
  - The new path uses the settings shown in the panel, and becomes selected when finished.
  - Drawing a path is one undo step.
- **Selecting:**
  - With the Paths tool, clicking on a path selects it. Clicking empty ground deselects; the next click then starts a new path. Esc also deselects.
  - With the Select tool, clicking on a path selects it too. Hand-placed props, walls, lights and scatter props that lie on top of a path are picked before it; rooms are not picked by clicks, so a path inside a room is picked normally.
  - The selection already holds ids of any kind (props, walls, lights, scatter areas); path ids join it the same way, including Shift-click to add to the selection, and a selected path whose path is undone away drops out of the selection like other items.
  - A selected path shows a thin blue outline along its centre line, and with the Paths tool, round handles on its points.
- **Editing a selected path** (Paths tool):
  - Drag a handle to move that point.
  - Press on the path between two points and drag to insert a new point there and move it.
  - Alt-click a handle to remove that point. A path can't go below 2 points; to remove it, delete it.
  - **Delete** or **Backspace** (when not drawing) deletes the selected path.
  - Each drag, insert, removal or deletion is one undo step.
- **Moving a whole path:** with the Select tool, dragging a selected path moves it, together with any other selected items, like props. One undo step.
- **Panel when a path is selected:**
  ```
  Path
  Style    [Dirt road ▾]   (Dirt road · Cobblestone road · Trail · River · Stream · Custom)
  Texture  [dirt ▾]        (any ground texture, starter or imported)
  Width    ───●──── 2 squares
  Edges    ──●───── (smooth … ragged)
  Bank     ☐ darker edge
  [Delete path]
  ```
  - **Style** sets texture, width, edges and bank in one go:

    | Style | Texture | Width (squares) | Edges | Bank |
    |---|---|---|---|---|
    | Dirt road | dirt | 2 | 0.5 | off |
    | Cobblestone road | cobblestone | 2 | 0.3 | off |
    | Trail | dirt | 1 | 0.7 | off |
    | River | water | 3 | 0.5 | on |
    | Stream | water | 1 | 0.6 | on |

    Changing any of the four by hand shows **Custom**.
  - **Texture:** any ground texture in the library, starter or imported. It doesn't use a ground slot.
  - **Width:** 0.25 to 8 squares, in steps of 0.25.
  - **Edges:** from smooth (a clean soft edge) to ragged (an irregular edge that wanders in and out by up to about a quarter of the width).
  - **Bank:** a darker, damp-looking band just inside the edge, for rivers and streams.
  - Each panel change is one undo step; a slider counts as one step when it's released.
  - With no path selected, the panel shows the settings the next path will use (default: Dirt road), and a one-line hint: "Click to add points. Double-click or Enter to finish. Esc cancels."
- **What a path looks like** (the numbers are my calls, from the builder check, to be tuned by eye):
  - **Width** is the full width of the path as seen, from edge to edge, measured where the edge softening is half way. Ragged edges wander in and out around that line, so the path is on average as wide as set.
  - **Raggedness:** at Edges = 1, an edge wanders in and out by up to a quarter of the width; at 0 it doesn't wander.
  - **Soft edge:** the fade from ground to path takes 0.2 squares, or a quarter of the width if that's less, centred on the edge.
  - **Bank:** a band just inside the edge, min(0.35 squares, a quarter of the width) wide, darkened by about 35%, fading inwards.
  - The texture is laid out in map space, the same way ground painting lays it out, so a dirt road joins seamlessly with dirt painted by hand.
  - The edge is softened over a short distance, so the road sits in the ground rather than on it.
  - Ragged edges are driven by the map position of the edge, not by the distance along the path, so editing one part of a path doesn't change how its edges look elsewhere.
  - The ends of a path are rounded, with the same edge treatment.
  - Paths can run off the map edge; anything outside the map isn't drawn or exported.
- **Crossings and junctions:** where paths with the same texture overlap, they are drawn as one shape, so a crossing of two dirt roads doesn't look darker or show a seam. Where paths with different textures overlap, the later path draws on top, and its soft edge blends over the earlier path rather than cutting it hard. *(My call, from the builder check.)*
- **Layering:** ground, then paths, then scatter area props, then hand-placed props, then walls. A path drawn later draws above an earlier one.
- **Scatter areas:** a scatter prop whose centre lies on a path (within its half width) is hidden, so trees don't stand in the road. Like walls, paths only hide scatter props; they never move them, and moving the path away brings them back. Hand-placed props are never hidden.
- **Rooms and walls:** paths take no part. A path can run into a room or under a wall.
- **Export and saving:**
  - Paths appear in the exported image and the Roll20 export, exactly as on screen. The exporter already renders the map as one scene of layers (ground, scatter, props, walls) into one picture; paths are one more layer in that scene, between ground and scatter, flattened into the same picture. Scatter props hidden by a path are left out of the export too.
  - Paths save with the map. Imported textures used by a path are saved into the `.battlemap`, and reported as missing when they can't be found, like props. A path whose texture is missing is drawn in a plain neutral colour until the texture is back.
  - Undo and redo cover everything.

## Constraints

- Map format stays `version: 1`. `MapDoc.paths` is optional; missing means no paths. Old files open unchanged.
- A path stores its points (in squares), style, texture, width, edges and bank. Nothing random needs storing; ragged edges come from the map position.
- At most 500 points per path. A file with more, or with damaged path data, is reported as damaged in plain words, like other damaged parts of a file. Validation is strict, like scatter areas: ids must be unique strings; points must be finite numbers within 1000 squares of the map (points off the map are allowed); fewer than 2 points is damage. Settings out of range are clamped and an unknown style becomes Custom, as scatter area settings are. *(My call, from the builder check.)*
- Saving must collect imported textures used by paths into the `.battlemap`, and load must report them missing, in the same place that already does this for ground slots, props and scatter areas.
- Hiding scatter props under paths must not re-check every scatter prop on every pointer move: only props near the changed path's bounds need re-checking, so that the performance limits below hold with a full-map forest.
- Performance, measured like the existing performance tests (the added time per frame over the same map without the new content, with the existing limit ADDED_MS = 16):
  - 30 paths of 50 points each on a 100×100 map: an idle frame adds less than ADDED_MS.
  - Dragging a point of a 50-point path on that map: each pointer move adds less than ADDED_MS.
  - With a full-map scatter forest and 30 paths, editing a path doesn't make the frame go over ADDED_MS.
- Undo memory: a step stores only the path that changed.

## Approaches

1. **Each path as its own textured strip** (chosen; the user said "proceed" with my pick). The path is stored as points and settings and drawn as a ribbon mesh above the ground, with the edge softening, raggedness and bank done when drawing. Paths stay sharp at any zoom, don't use ground slots, and editing one path redraws only that path. Same-texture crossings need care so they look like one shape.
2. **Paths blended into the ground.** The curve is kept but painted into an extra low-resolution layer that the ground shader mixes in. Crossings and soft edges blend for free and match the ground's ragged borders, but edges are only as fine as ground painting (16 dots per square), and only about 4 path textures could exist per map.
3. **Paths painted into the ground on every edit.** Reuses all the ground code, but each path texture takes one of the 8 ground slots, and moving a path can wipe out hand-painting under it: the least "living" option, and it breaks an anti-goal.

## Decided in the conversation

- Paths stay editable, one thing each (the user handed me this call after I raised it; it matches their choice for Scatter areas).
- Approach 1 (the user: "Sure, proceed").

## My calls (the user can overturn any)

- Click-to-add-points drawing with a smooth curve through the points, like the Walls tool's clicks, rather than freehand dragging: it gives clean curves and few points to edit later.
- Key **P**, toolbar position after Scatter.
- The five styles and their values in the table above; Dirt road as the default.
- Scatter props hidden when their centre is on the path; hand-placed props never hidden.
- Same-texture paths merge at crossings; different textures stack in drawing order.
- Select tool can drag a whole path.
- The limits: width 0.25–8, 500 points per path.

## Left to the builder

- The curve type through the points (a centripetal Catmull-Rom spline is a good default), and how finely it's cut into segments.
- How the ribbon, edge softening, raggedness and bank are drawn (a shader with map-position noise is expected), and how same-texture paths are merged at crossings.
- How hit-testing on a path works, as long as clicking anywhere on the drawn path selects it.
