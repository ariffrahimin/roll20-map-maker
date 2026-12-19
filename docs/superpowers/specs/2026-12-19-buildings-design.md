# Buildings for battle maps: roofs, painted buildings, castle walls (design)

## Intent and why

The GM tester asked for "houses and castles". They have used Inkarnate, where a town is a set of
rooftops you can look down on. Map Maker can draw the inside of a building today (Rooms tool,
wall styles, doors and windows) but nothing seen from outside: no roofs, no house or castle art.

The user wants both views of one building: from outside, a roof; hide the roof and the rooms,
furniture and doors underneath show. They also want painted buildings to place as scenery
(houses, a windmill, castle towers). This update is **battle-map scale only**: one square is
5 ft, a house is several squares across. Area maps (a whole village in a few squares) are a
separate design that comes next.

Success: a GM draws a tavern with the Rooms tool, turns its roof on, places a few painted houses
and a windmill around it, and joins towers with battlement walls into a castle. In Roll20 the
painted buildings block sight and movement, and the GM can export the map once with roofs and
once without.

## What the user sees and does

### Roofs over rooms

- **Rooms panel:** a new **Roof** choice: **None**, **Thatch**, **Slate**, **Wood shingles**,
  **Flat stone**. Default: None, so drawing a dungeon works as today. Rooms drawn with a roof
  choice get that roof on every square they cover.
- **What a roof covers.** Each room square remembers its roof material (or none). A roof is drawn
  over each group of touching room squares (sharing a side) that have the same material. Inside
  walls between touching rooms don't split a roof. Squares with no roof are a gap, so an unroofed
  courtyard or corridor between two roofed houses stays open. Two roofs of different materials that
  touch are drawn as two roofs meeting along the line between them.
- **Shape (pitched roofs: thatch, slate, wood shingles).** A hip roof: every side of the outline
  slopes up at the same pitch. Ridges run along the middle, hips run from the corners, and valleys
  run in from inside corners of L, T and U shapes. A ring of rooms around an unroofed courtyard
  slopes both ways (outward and into the courtyard). This is the "straight skeleton" of the
  outline.
  - The roof texture is laid along each slope so its rows (shingles, thatch layers) run parallel
    to that slope's lower edge.
  - Each slope is shaded by the way it faces (light from the top left, as with the props), and
    ridges, hips and valleys get a thin line, so it reads as 3D from above.
- **Flat stone** is flat: the outline is filled with the flat stone texture, with a raised parapet
  and merlons (battlement teeth) drawn by the app around the edge. It's for castle keeps and
  towers built from rooms.
- **Edges.** Every roof hangs a quarter of a square past the room outline, so it covers the outer
  walls, and casts a soft shadow onto the ground below and to the right.
- **Roofs follow the rooms.** Drawing, extending, or Alt-erasing rooms reshapes the roofs at once,
  as part of the same undo step. Erased squares lose their roof material.
- **Changing a roof afterwards.** With Select, clicking a roof selects it (the whole group of
  squares). The properties panel shows its material and a **Remove roof** button. Changing the
  material changes the whole group, as one undo step. Delete removes the roof (not the rooms).
- **The Roofs layer.** Roofs live on a new layer, **Roofs**, which every map has exactly one of,
  at the top of the list by default. It can be hidden, locked, moved and renamed, not deleted
  (like Walls and Lights). Hiding it shows the inside. A hidden or locked Roofs layer means
  clicks go through to what's below; the Rooms tool still records roof materials on a hidden
  Roofs layer but says so in the status bar ("Roofs is hidden").
- **Export.** Hidden layers are already left out of the exported image, so a GM exports once
  with roofs and once with Roofs hidden. The export dialog shows a one-line hint when the map has
  roofs: "Roofs are shown. Hide the Roofs layer to export the inside." Roofs add nothing to the
  .uvtt walls: room walls are exported as today whether roofs show or not.

### Painted buildings to place

A new **Buildings** group in the Library, placed, moved, rotated, scaled and flipped like any
other object, on object layers.

| Piece | Footprint (squares) | Blocks in Roll20 |
|---|---|---|
| Cottage | 4×6 | yes, rectangle |
| House | 6×8 | yes, rectangle |
| Tavern | 8×12 | yes, rectangle |
| Barn | 6×10 | yes, rectangle |
| Windmill | 4×4 body | yes, octagon |
| Windmill sails | about 10×10 | no |
| Round tower | 6×6 | yes, octagon |
| Square tower | 6×6 | yes, rectangle |
| Gatehouse | 8×6 | yes, two rectangles with a 2-square passage between them, running through the 6-square depth |

- They are scenery seen from above: roofs and tower tops, painted in the same style as the
  starter props. They can't be entered; for a building the party enters, draw rooms and turn the
  roof on.
- **Windmill:** placing a Windmill places the body and its sails together as two objects, selected
  together, sails on top. The sails can then be selected and turned on their own.
- **Roll20 walls.** Each blocking piece has an outline (rectangle, octagon, or the gatehouse's two
  halves). On .uvtt export the outline is moved, turned, scaled and flipped with the object and
  written as closed wall loops in `line_of_sight` (the list Roll20 reads; whether Roll20 reads
  `objects_line_of_sight` is unverified). Objects on a hidden layer are not in the image, so their
  outlines are not exported either.

### Battlement walls

- A new wall style, **Battlements**, in the Walls and Rooms tools and for selected walls, next to
  Masonry, Rough stone, Wood and Plain, in thin, standard and thick.
- Drawn by the app, like the other styles: a stone walkway (the masonry texture) with square
  merlons along both edges. Doors and windows in it look as in masonry. It exports to Roll20 like
  any wall.
- A castle is then towers and a gatehouse joined by battlement walls, with a keep made of rooms
  under a Flat stone or pitched roof.

## Goals

- Roofs over rooms that always match the rooms, in four materials, with convincing ridges.
- One switch (the Roofs layer) between outside and inside, in the editor and in exports.
- Nine painted building pieces (eight buildings and the windmill sails), consistent with the existing art.
- Placed buildings block sight and movement in Roll20 with no extra work.
- Castle walls of any length without new art.

## Non-goals

- Area maps (a village in a few squares); designed next.
- Placed buildings you can go into, and ready-made buildings that stamp rooms and furniture.
- Gable ends, dormers, chimneys, per-roof pitch, multi-storey buildings.
- Round or diagonal rooms and walls (round towers come only as placed pieces).
- Exporting both images (with and without roofs) in one go.
- New furniture (hearth, throne, banners) and new floor textures.

## Anti-goals (failure even if it works)

- A roof that no longer matches its rooms after an edit, or that needs redrawing by hand.
- Roll20 walls missing or doubled because of roofs or placed buildings.
- No way to export the inside of a roofed building.
- Existing maps changing look or failing to open.
- Using Gemini calls past 100 in total without asking the user.

## Constraints

- Stack stays Tauri 2, TypeScript, PixiJS 8, Vite; tests in Vitest and Playwright.
- Gemini budget: 65 of 100 calls used. This update plans about 20 (4 roof textures, 10 building
  images, retries). Ask the user before any call past 100.
- Art follows the starter art's prompt style (hand-painted, top-down, soft top-left light),
  magenta-keyed for pieces, seamless for textures, generated with `npm run art` and recorded in
  `src/assets/starter/manifest.json`. Roof textures need rows running across the image
  (horizontal) so the renderer can turn them per slope.
- Building images may be painted at less than the props' 256 px per square (a tavern at 256 would
  be 2048×3072); at least 128 px per square, since the Roll20 export is 70 px per square.
- Snap-to-grid and Scatter keep working as they do (the tester praised both).
- The file format stays version 2. Roof materials are an optional per-square array in the rooms
  data; a map with no Roofs layer gets one added at the top when opened. (An older app opening a
  new map will report damaged layers; testers update.)
- Speed: roofs are recomputed only when rooms change, not every frame; drawing a 50×50 map full of
  roofed rooms stays within the existing speed checks.

## Approaches

- **Roofs that reshape with the rooms (picked by the user).** Roof material per room square;
  roof shapes computed from each group's outline whenever rooms change; textured and shaded per
  slope. Hardest to build (the ridge geometry for L, T, U and courtyard shapes), but always
  matches the rooms and looks like the painted houses beside it.
- **Flat textured roofs.** Simple and always correct, but pitched roofs look like a flat carpet
  next to painted houses. Kept only for Flat stone.
- **A roof picture made once and placed as an object.** Doesn't follow later room edits, against
  the user's choice that roofs follow the rooms.

Also decided in conversation: battle-map scale first, area maps after (user); roofs on their own
Roofs layer and exporting twice for Roll20 (my proposal, accepted); the building list and sizes
above, the windmill's separate sails, Roll20 outlines for placed buildings, and battlement walls
drawn by the app (my proposal, accepted: "Looks good").

## My calls (not discussed; easy to change)

- Roof default **None** in the Rooms panel, so dungeons are unaffected.
- **Hip** roofs, not gables: one rule for every shape.
- A roof group is touching squares **of the same material**, so an unroofed corridor between two
  houses is a gap and different materials meet along a line.
- Overhang of a quarter square; roof shadow down and to the right.
- Merlons on **both** edges of a battlement wall (walls don't know which side is outside).
- Clicking a visible, unlocked roof selects the roof before anything beneath it.
- Outlines of objects on hidden layers aren't exported.
- Export hint about the Roofs layer.
- Roof textures are only for roofs: they aren't offered as ground textures in the Library.
- The gatehouse passage runs front to back through its 6-square depth.
- A selected roof is identified by any one of its squares (the whole same-material group goes with it).

## Left to the builder

- How to compute the hip roof (straight skeleton of a grid-aligned outline with holes; a
  grid-specific method is fine if it gives straight ridges, hips and valleys).
- How roofs are drawn (meshes per slope, a shader, or a cached texture per roof group), as long as
  they redraw only on room changes and export identically.
- The exact shading, line weights and shadow softness, matched to the props.
- Exact prompts for the new art, following the starter prompt style.
- Where the per-square roof array lives in `RoomState` and how it is saved.
