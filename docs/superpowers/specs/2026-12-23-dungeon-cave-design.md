# Dungeon and cave pack: design

Date: 2026-12-23. Status: approved by the owner 2026-12-23 ("approved, paint the cave").

## Intent

The owner's GMs run dungeons more than any other kind of place. Dungeons are also where Roll20's walls, doors
and lights matter most, which is what Map Maker exports best. Today a GM can build plain stone rooms, but there
is almost nothing to put in a dungeon, and a cave can only be made of square rooms.

Success: a GM makes a crypt with stairs, pillars, coffins and traps, joins it to a winding cave, and exports it.
In Roll20 the cave's uneven walls block sight where the picture shows rock, and no walls were drawn by hand.

## Two releases

1. **0.2.3, the dungeon release:** dungeon and cave props, two textures, two Scatter presets, the crypt template.
   Mostly art, so it is quick, and it is also the first real test of the in-app updater.
2. **0.3.0, the cave release:** the Cave shape, openings in walls, and the cave template.

Each gets its own plan, tester note and change log page. All the art is made in the first.

## Release 1: dungeon

### Props

A new **Dungeon** chip in the Library, beside Starter and Buildings. Sizes are in squares.

| Prop | Size | Versions | Blocks sight in Roll20 |
|---|---|---|---|
| Stairs down | 2×2 | 1 | no |
| Stairs up | 2×2 | 1 | no |
| Spiral stairs | 2×2 | 1 | no |
| Pillar | 1×1 | 2 (round, square) | yes |
| Broken pillar | 1×2 | 1 | no |
| Sarcophagus | 1×2 | 2 (closed, open) | no |
| Altar | 2×1 | 1 | no |
| Brazier | 1×1 | 1 | no |
| Rubble | 1×1 | 3 | no |
| Bones | 1×1 | 3 | no |
| Spiked pit | 2×2 | 1 | no |
| Pressure plate | 1×1 | 1 | no |
| Trapdoor | 1×1 | 1 | no |
| Floor grate | 1×1 | 1 | no |
| Cobweb (for corners) | 1×1 | 1 | no |
| Stalagmites | 1×1 | 3 | no |
| Rock column | 2×2 | 1 | yes |
| Crystals | 1×1 | 2 | no |
| Mushrooms | 1×1 | 3 | no |

- They place, move, turn, resize, flip and change version like every other prop.
- A pillar or rock column blocks sight with an outline that moves, turns and scales with it, as the placed
  buildings do. Its outline is a little inside the painted edge, so players see the pillar itself.
- Traps are in the exported picture, so players see them. The panel for a selected trap says so: "Players will
  see this. To keep it secret, put it on its own layer and hide that layer before you export."

### Textures

- **Crypt floor:** old, worn, cracked stone slabs, darker and dirtier than Flagstone.
- **Solid rock:** very dark rock that reads as "not a place you can stand". Release 2 also uses it for the rock
  around caves.

### Scatter presets

- **Rubble:** mostly rubble, some bones and rocks.
- **Cave growth:** mostly mushrooms, some stalagmites and crystals.

### Template: The Sunken Crypt

About 28×20 squares. Stairs down into an entry hall with pillars, a trapped corridor (spiked pit, pressure
plate), side tombs with sarcophagi, and a burial chamber with an altar and braziers. It has doors, lights, and
at least one loop, so there are two ways round.

## Release 2: caves

### Drawing a cave

- The **Rooms** tool gets a third shape beside Box and Shape: **Cave**. There is no new tool to find.
- **Drag to paint a cave** with a round brush, 1 to 6 squares wide (default 3; `[` and `]` change it). Painting
  onto a cave extends it. **Alt-drag** fills rock back in. One drag is one undo step.
- When the drag ends, the cave gets its edge: smoothed, then roughened, so it looks natural however it was
  painted. While dragging, the brush shows a plain outline.
- **Reworking one end never changes the other end.** The roughness depends on the place on the map, not on the
  order things were painted. The same cave looks the same after saving, reopening and exporting.
- **Floor:** painted on the paint layer in use, as rooms do, using the Rooms panel's floor choice (Cave rock by
  default for caves). GMs can then paint mud or water over it.

### How it looks

- A lip of broken stone about half a square wide, lit from the top left, with a dark line where it meets the
  floor and a soft shadow falling onto the floor. See picture A in
  [the mockup](img/2026-12-23-cave-options.webp).
- **Rock around it** (one setting for the whole map): **Edge only** (default), or **Fill the map**, which
  covers everything outside caves and rooms with solid rock. Fill suits an underground map; Edge only suits a
  cave in a hillside.
- The lip and rock belong to the **Walls** layer, so they hide, lock and export with it.

### Caves and rooms together

- Where a cave meets a room, the room keeps its square walls and the cave stops against them, with no second
  wall. To join them, add a door or an opening to the room wall.
- **Opening** is new in the Walls tool, beside Door and Window: a gap in a wall, one square wide, with nothing
  in it. It is placed, slid along the wall and removed like a door, and blocks nothing in Roll20. It also makes
  archways between ordinary rooms. (Deleting the whole wall instead would leave gaps beside the cave mouth.)
- To put a door inside a cave passage, draw a short wall across it with the Walls tool and add a door or an opening to that.
- Drawing a room over a cave replaces that part of the cave.

### Roll20

- The cave edge is written to the `.uvtt` as sight-blocking lines that follow the visible line at the floor,
  never more than 0.1 of a square away from it.
- The lines are simplified, because many tiny lines slow Roll20 down: on average no more than two line
  segments per square of cave edge.
- Rock islands left inside a cave block sight all the way round.

### Template: The Glimmer Cave

About 28×20 squares. A cave mouth, a winding passage, a large chamber with an underground stream, a side cave
with crystals and mushrooms, rock columns, and a camp. No straight walls.

## Goals

- A crypt or a cave a GM would run, made in minutes with only the built-in art.
- What the picture shows as rock is what blocks sight in Roll20.
- The new art matches the existing set.
- Rooms, walls, doors, roofs and existing maps behave exactly as they do now.

## Non-goals

- Lava, sewers, temples and ships (possible later packs).
- Monsters or characters.
- Secret doors, portcullises, prison bars, or doors set directly into a cave edge.
- Dragging single points of a cave edge; it is reshaped by painting.
- Random dungeon generation, several floors in one map, or animated effects.
- Making lights appear with a brazier; the GM adds a light, as with the torch stand.

## Anti-goals (failure even if it works)

- Light or sight leaking through a gap where a cave meets a room, or through the cave edge.
- A cave edge that shifts somewhere the GM did not touch.
- Roll20 becoming slow because of a cave map.
- Painting a cave feeling slower than painting ground.

## Constraints

- **Gemini budget:** the owner raised the limit from 100 to **300** images in total on 2026-12-23; 81 are used.
  This pack needs 32 images (30 prop images and 2 textures), about 50 calls with retries. Stop and ask the
  owner if this pack reaches **70** calls. The art script's hard limit changes from 100 to 300.
- Art follows the starter set's style prompt and cleaning, at the same sizes, and is recorded in the manifest.
- Same stack and tests as today (Vitest, Playwright); no new dependencies.
- The map format stays version 2. The cave is an optional extra part of a map; maps without one save and open
  as before. A 0.2.x app may open a map without its caves, so the 0.3.0 notes tell testers to update first.
- The cave edge is worked out only when a cave or room changes, not on every frame. On a 100×100 map a stroke
  finishes within the app's existing speed checks.
- The download grows by about 3 MB at most (the art is 12 MB today).

## Approaches for caves

- **A. Paint the cave; the app makes the edge (picked by the owner).** Looks like a real cave, is the quickest to use,
  and the walls always match the picture. It is the most work: a new kind of map data, its own drawing, and care
  where caves meet rooms.
- **B. A "Cave" wall style.** Rooms stay on the grid with chipped-looking walls. It is far less work, and doors
  and dragging work already, but caves still look like boxes. See picture B in the mockup.
- **C. Paint a cave that turns into ordinary walls.** Reuses walls, doors and export. But a cave becomes hundreds
  of tiny wall pieces, and adding to one later means joining those pieces up again, which is where gaps and
  leaks would come from.

## Left to the builder

- Exact prompts, prop colours within the style, and which versions to keep.
- How much smoothing and roughness to use, judged by eye against the mockup.
- The exact layout of the two templates within the descriptions above.
