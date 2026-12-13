# Rooms tool — design

Date: 2026-12-13. Status: approved in conversation ("Yep start with the rooms"), as the first of the gaps against Canvas of Kings. The others, in order, are scatter areas, paths, and art.

## Intent

Canvas of Kings lets you draw a room outline and get the room. Map Maker makes you paint the floor and then draw every wall by hand. The Rooms tool closes that gap and plays to Map Maker's edge, Roll20. Every room comes with real walls, so the .uvtt export carries them into Roll20 with no extra work. Canvas of Kings can't do that: its Roll20 users set up walls by hand.

The audience is GMs building dungeons and buildings fast. Success means a GM can sketch a five-room dungeon in a minute or two and see the walls work in Roll20.

## What the user sees and does

- **Toolbar:** a **Rooms** tool, between Walls and Lights, with shortcut **O**. The Paint, Select and Walls shortcuts and Select's R/F keys are unchanged.
- **Panel (Rooms section):**
  - **Shape:** Box | Shape.
  - **Floor:** a dropdown of every ground texture (starter and imported) plus "No floor". The default is Flagstone.
  - A one-line hint for the current shape.
- **Box:** drag a box. It snaps to whole squares, like the paint Rectangle, with the same blue preview. Letting go makes the room. Esc while dragging cancels.
- **Shape:** click corners. They snap to grid points, and each edge runs straight across or straight down: the next corner takes whichever direction the mouse moved further, so there are no diagonal walls. A preview shows the walls so far.
  - Enter, a double-click, or a click on the first corner finishes the room.
  - If the last corner doesn't line up with the first, the shape closes with one extra corner (across, then down).
  - Esc cancels.
  - Fewer than 3 distinct corners, or an outline that encloses no square, makes nothing.
- **What making a room does,** as one undo step:
  - The squares inside the outline get the floor texture, painted solid like the Squares paint mode.
  - With "No floor", the ground is left alone.
  - The room's walls appear on its outline.
- **Rooms that touch** share a single wall along the touching edge, with no doubled wall.
- **A room drawn overlapping existing rooms merges with all of them** into one room: the walls that were inside the merged area disappear.
- **Alt-drag a box** (in either shape mode) to erase room squares. Those squares stop being part of any room and the walls follow: walls appear where a room now ends and disappear where nothing borders anymore. The floor painting stays. This is how you remove or trim a room, along with undo.
- **Room walls are ordinary walls.**
  - The Walls tool turns a piece into a door or window, exactly as today.
  - Select can pick them and Delete removes them.
  - They draw and export to Roll20 like any wall.
- **Your edits are kept.** A door, a window or a deleted wall piece stays as you left it. It only changes when a later room change makes that exact edge start or stop being a room edge.
- **Hand-drawn walls are never removed or changed by rooms.** A room edge that a hand-drawn wall already covers is not doubled. Hand-drawn walls inside a room stay where they are.
- **Floors end crisply at walls.** Texture borders, the ragged edges from the last feature, never cross a wall that runs along a grid line, whether it's a room wall or a hand-drawn one.
  - Today a 0.24-square wall can't hide a border that reaches up to 0.34 squares, so a flagstone floor would visibly spill past its walls.
  - Borders still work everywhere else, including inside rooms, for example a mud patch on a flagstone floor.
- **Floor slots:** the floor uses the ground slot that already holds the chosen texture, or else the first empty slot, which it fills with that texture.
  - If all 8 slots hold other textures, the panel says "All 8 ground slots are in use, so this floor can't be added. Pick a texture already on the map, or No floor."
  - Rooms are then made with walls only until the user picks a texture already in use or "No floor".
- **Saving:** rooms are saved with the map, and undo/redo cover everything. Maps saved before this feature open with no rooms. The map format stays version 1.

## Goals

- One gesture gives floor and walls, with Roll20-ready walls in the export.
- Touching rooms share walls, overlapping rooms merge, and Alt-drag trims.
- User edits to room walls (doors, windows, deleted pieces) survive later room edits elsewhere.
- No floor spill past walls.

## Non-goals

- Diagonal or curved room walls; the Walls tool still draws those.
- Selecting, moving or resizing a room as one object.
- Room labels or names.
- Doors placed automatically.
- Wall styles or thickness.
- Furnishing rooms.
- A "room" layer in the UI.

## Anti-goals (failure even if it "works")

- A wall the user deleted or turned into a door comes back, or changes, after they draw an unrelated room somewhere else.
- Doubled walls on a shared edge, which would export as two walls in Roll20.
- Hand-drawn walls disappearing.
- Floor texture visibly poking out past walls.
- Undo needing more than one step to remove a room.

## Constraints

- PixiJS 8 / TypeScript / Vitest / Playwright, as the rest of the app.
- Maps go up to 100 × 100 squares. Making a 100 × 100 room or erasing one should take well under a second.
- **Map file:** stays `version: 1`. New data is optional, and missing means no rooms. Older app versions opening a newer file may ignore rooms; that's acceptable.
- **Undo memory** goes through the existing byte budget: commands report `bytes` when they hold large copies.
- **Speed:** the speed checks in `tests/e2e/perf.spec.ts` keep passing. The ground shader's extra cost for the wall check must stay small: borders on versus off, on a map with no edges, under 1.25×.

## Approaches considered

1. **Remember which room each square belongs to; derive walls from changes (picked).**
   - Keep a per-square room id (0 = no room).
   - A room's edges are grid edges between squares with different ids, where at least one side is a room; the map's outer edge counts when a room touches it.
   - Making, merging or erasing rooms changes ids. The walls change only on edges whose room-edge status changed: added where an edge became a room edge, removed where it stopped being one, and untouched everywhere else, which keeps user edits.
   - Room walls are stored as ordinary `Wall`s marked as room walls, so doors, select, delete, render and export all work unchanged.
2. **Don't remember rooms; each room just adds its outline as walls.**
   - The simplest, but merging is impossible.
   - An overlapping room draws walls straight through the existing room, and erasing can't work.
3. **Rooms as shapes, with walls generated at draw and export time.**
   - Clean data, but every wall feature (doors, select, delete, export, wall rendering) would have to learn about generated walls, and doors would need their own storage.
   - It is the most invasive and duplicates what ordinary walls already do.

## Decided (my calls, stated in the conversation or here)

- Approach 1.
- Box and Shape modes, with Shape edges straight across or down only.
- Shortcut O.
- Floor picker over all ground textures, with automatic slot assignment and Flagstone as the default.
- Alt-drag erase.
- Borders never cross grid-line walls.

## Left to the builder

- **Room ids:**
  - How they are stored in memory and in the file. A per-square `Uint16Array` in the doc is suggested, saved as a binary file in the project zip next to the ground weights.
  - How ids are allocated and how merging renumbers them.
- **Room walls:**
  - Turning room walls into unit grid edges and back into polylines, for example merging straight runs of the same kind into one segment.
  - The marker on room walls, for example `room?: true` on `Wall`.
- **How "borders don't cross walls" reaches the shader.** One option is per-square bits for a wall on the left, top, right or bottom edge, kept up to date like the solid-square flags. Another is a check on the CPU folded into the existing neighbour flag.
  - A diagonal neighbour is ignored when any of the four grid edges meeting at the corner the two squares share has a wall.
  - Walls that aren't on grid lines don't block borders.
- **Names:** test ids and data attributes.
