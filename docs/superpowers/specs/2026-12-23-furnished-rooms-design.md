# Furnished rooms (0.4.0): design

Date: 2026-12-23. Status: approved by the owner 2026-12-23.

## Intent

A GM can draw a house in seconds but not fill it. The built-in furniture is a table, a chair, a bed, a bookshelf
and a chest; there is nothing for a kitchen, a tavern bar, a throne room or a smithy. What there is has to be
placed one piece at a time, because the app has no copy and paste and no way to pick several things at once
except Shift-clicking each.

Success: a GM furnishes a tavern (bar, kitchen, ten tables with chairs) in a few minutes, using only built-in
art. They lay out one table with its chairs, copy it nine times, and never line up a chair twice.

The owner picked this direction on 2026-12-23. It rests on gaps found in the app, not on tester requests, so
tester feedback on 0.3.0 may still change the order of work.

## What the GM gets

### Box select

- With **Select**, press on empty ground and drag: a box appears, and on release everything inside is selected.
  **Shift** adds to what is already selected. **Esc** while dragging drops the box.
- An object or a light is picked when its **centre** is inside; a wall or a path only when **all of it** is.
  So a box drawn inside a room picks the furniture and leaves the room's walls alone.
- Roofs and Scatter areas are never picked by a box. They don't move, and they cover large areas.
- Things on hidden or locked layers are never picked, as with clicking.
- Pressing on a thing still selects or drags that thing. A plain click on empty ground still clears the selection.
- **Dragging a selection moves its lights too.** Today Select can't move lights, so a room's lights would be left
  behind. Clicking a single light is still the Lights tool's job.
- **A dragged group keeps its arrangement** (added while planning). Today each object snaps to the grid by itself,
  so chairs set close to a table shift out of line. With two or more things, all move by the same snapped step.
- **The panel covers the whole selection** (added while planning). With several kinds selected it says how many of
  each, and its Delete removes all of them; today it removes the objects and leaves the lights and walls.

### Copy, cut, paste, duplicate

| Action | Keys (Cmd on Mac) | What it does |
|---|---|---|
| Copy | Ctrl+C | Remembers the selected objects, walls, paths and lights |
| Cut | Ctrl+X | Copies them, then deletes them |
| Paste | Ctrl+V | Puts them under the pointer, or in the middle of the view if the pointer is off the map |
| Duplicate | Ctrl+D | Puts a copy one square right and down, without changing what was copied |

- All four are in the **Edit** menu too, greyed out when there is nothing to act on.
- They work whichever tool is in use. Paste and Duplicate switch to Select afterwards, so the copy can be dragged at once.
- The copy is selected, keeps its arrangement, and is one undo step.
- Every setting comes along: turn, size, flip, picture version, wall style and thickness, doors, windows and
  openings, light colour and radius, path style.
- Copies snap as dragging does: half squares, or whole squares when walls are included. A group that would
  hang over the edge of the map is shifted back in; one larger than the map is refused with a notice.
- **Layers:** on the same map each object goes back to the layer it came from. On another map, or if that layer
  is gone, it goes to the selected object layer. If a layer it needs is hidden or locked, nothing is pasted and
  the usual notice says why.
- **Between maps:** copy, switch map, paste. This works for every map in the open project. Closing the
  project forgets the copy.
- Copied room walls become ordinary walls. **The floor, roof and room itself are not copied.**
- Copying text in a text box, such as a map's name, works as normal and doesn't touch the map's copy.

### Furniture

A new **Furniture** chip in the Library. Table, Chair, Bed, Bookshelf and Chest move there from Starter; maps
that use them don't change. Sizes are in squares, one picture each.

| Kitchen and hall | Size | Rooms | Size | Work and trade | Size |
|---|---|---|---|---|---|
| Hearth | 2×1 | Double bed | 2×2 | Anvil | 1×1 |
| Cooking stove | 1×1 | Wardrobe | 2×1 | Forge | 2×2 |
| Kitchen counter | 2×1 | Desk | 2×1 | Workbench | 2×1 |
| Cauldron | 1×1 | Armchair | 1×1 | Weapon rack | 2×1 |
| Larder shelf | 2×1 | Throne | 1×1 | Market stall | 3×2 |
| Bar counter | 3×1 | Banner on a stand | 1×1 | | |
| Keg rack | 2×1 | Large rug | 3×2 | | |
| Long table | 4×1 | Round rug | 2×2 | | |
| Round table | 2×2 | Carpet runner | 1×3 | | |
| Bench | 2×1 | | | | |
| Stool | 1×1 | | | | |

- None of them block sight in Roll20.
- **Rugs lie flat:** no shadow, and a newly placed rug goes under the other objects on its layer, so it can be
  added after the furniture.
- A hearth, stove or forge does not give light by itself; the GM adds a light, as with the brazier.

### Template: Ashdown Manor

About 30×22 squares: a great hall with a long table and a throne, a kitchen with a larder, a study, two bedrooms,
a servants' room and a small forge in the yard. It has doors, windows and lights, and no roof, so the
furniture shows at once.

## Goals

- A furnished building a GM would run, using only built-in art.
- Repeating a group of things costs two key presses.
- The new pieces look like one set with the existing art.
- Selecting, dragging, rooms, layers and existing maps behave as they do now, except where listed above.

## Non-goals

- Copying a whole room with its floor and roof, or stamping ready-made rooms. A likely follow-up.
- Copying Scatter areas, roofs, caves or painted ground.
- Pasting into another project or another program, or pasting pictures into the map.
- Saved groups, turning a group as one piece, align and distribute, Select all.
- Furniture that blocks sight, new floor textures, and changes to the existing templates.

## Anti-goals (failure even if it works)

- A box that grabs a room's walls when the GM wanted the furniture.
- Copy and paste that works on Windows but not on a Mac, or that breaks copying text.
- A paste that lands somewhere the GM can't see, or silently leaves something out.
- Furniture that looks tilted, or pasted in from another game.

## Constraints

- **Art budget:** OpenArt, Nano Banana Pro, the model behind the existing art. 40 credits a picture at 1K
  (checked 2026-12-23), 4,000 credits available. 25 pictures are 1,000 credits; the dungeon pack needed about
  1.6 tries a picture, so expect about **1,600**. Stop and ask the owner at **2,000**.
- **Three test pieces first** (Bar counter, Large rug, Armchair), shown to the owner beside the existing art
  before the rest are made. They also prove that pictures can be downloaded into this environment, which is not
  yet known. If they can't, ask the owner to allow the host or to use the Gemini budget instead.
- Before the first picture, ask the owner where in OpenArt to save them. The account has one project,
  "Personal Project".
- Art uses the starter set's style prompt and cleaning, and is recorded in the manifest with its source.
- The map format does not change. The 25 new pieces will be missing for anyone who opens the map in 0.3.0 or
  older, so the release notes say to update first.
- A Mac app has its own Edit menu, which can take Cmd+C, X and V before the page sees the keys. The design must
  work with it, and a tester with a Mac must confirm it.
- Selecting, dragging and pasting 500 objects on a 100×100 map stays within the app's existing speed checks.
- The download grows by about 3 MB at most. Same stack and tests as today; no new dependencies.

## Approaches for copying

- **A. The app keeps the copy itself (recommended; this is what is described above).** Works the same on Mac and
  Windows, needs no permissions, and carries every setting. It can't reach another project or program.
- **B. Use the computer's clipboard.** Could paste into another project. But other programs overwrite it, the art
  a copy needs may be missing in the other project, and Windows and Mac differ in what they allow.
- **C. Saved groups ("prefabs") in the Library.** Best for reusing the same inn table across campaigns, but it
  needs its own storage, names and pictures, and doesn't replace plain copy and paste. It can be added later.

## Order of work

Selecting and copying come first, then the art, then the template. If the art is held up, the first part can go
out alone as 0.3.1.

## Left to the builder

- The look of the selection box, within the current light and dark themes.
- Exact prompts, wood and cloth colours, and which pictures to keep.
- The manor's exact layout within the description above.
