# Roads and wilds (0.5.0): design

Date: 2026-12-23. Status: approved by the owner 2026-12-23.

## Intent

Two gaps, both found in the app after 0.4.0:

- **Outdoor maps are thin.** A GM can draw a river, but there is no bridge to cross it. There are no tents,
  carts or fences, and nature is a tree, a bush and a rock. Travel and wilderness fights are everyday maps.
- **A copied room arrives without its floor.** 0.4.0 copies a room's walls and furniture and leaves the floor and
  roof behind. The tester note for 0.4.0 asks people to do just that.

Success: a GM draws a road over a river, sets down a bridge, a camp and a broken cart, and has an ambush map in
ten minutes. Another builds one inn bedroom, pastes it four times, and gets five finished rooms.

The owner picked this direction on 2026-12-23. It rests on gaps found in the app, not on tester requests, so
feedback on 0.4.0 may still change the order of work.

## What the GM gets

### Copying whole rooms

**When a room is whole.** A room comes along when **all the room walls that stand on its outline are selected**,
and there are at least two (settled while planning, so that deleting a room's last wall by hand removes only that
wall). A box drawn around the house does this. A box drawn inside the room picks only the furniture, as today.
Selecting some of a room's walls copies just those walls, as today.

**What comes along:** the floor as it looks, the roof, the walls with their doors, windows and openings, and the
room itself, so the copy can be extended with the Rooms tool. Furniture and lights come if they are selected.

**Setting it down.** A copy that holds a whole room is not dropped at once, because it replaces the floor where it
lands. Instead Paste and Duplicate show its outline under the pointer, in whole squares and always inside the map.

- **Click** sets it down and selects it. **Esc**, or picking another tool, drops it.
- Paste switches to Select for this. If the pointer is off the map, the outline waits in the middle of the view.
- A copy without a whole room lands at once, as in 0.4.0.

**Where it lands:**

- The copied squares get the copy's floor, room and roof. Rooms and caves already on those squares give way; a
  room that is only partly covered keeps the rest and gets a wall along the cut.
- Where the copy's wall falls on another room's wall, there is one wall afterwards, with the copy's doors and
  windows. Hand-drawn walls stay as they are, as with the Rooms tool.
- Objects, lights, paths and Scatter areas already there stay.
- The floor goes on the paint layer the Rooms tool would use. If that layer has no free places for the floor's
  textures, or a layer it needs is hidden or locked, nothing is pasted and a notice says why. A hidden Roofs
  layer is fine (settled while planning): GMs hide it to see inside. The roof is copied and pasted, and a
  notice says that the layer is hidden, as with the Rooms tool.
- It is one undo step, and works between maps of the project like any other copy.

**Cut and Delete** take a whole room away: its walls, the room and its roof. Today Delete leaves the roof hanging.
The painted floor stays, as when a room is erased. A wall shared with a room that stays is kept. If the room
has a roof and the Roofs layer is locked, nothing is removed and a notice says so.

**Dragging** a whole room still moves only its walls and furniture, as the owner chose on 2026-12-19. The first
time in a session, a notice adds: "The floor stays behind. To move a whole room, cut and paste it."

### Outdoor pieces

A new **Outdoors** chip in the Library. Tree, Bush, Rock, Well and Campfire move there from Starter; maps that use
them don't change. Sizes are in squares.

| Roads and water | Size | Camp and farm | Size | Nature and old places | Size |
|---|---|---|---|---|---|
| Wooden bridge | 5×2 | Tent | 2×2 | Pine (2 versions) | 2×2 |
| Stone bridge | 5×3 | Large tent | 4×3 | Dead tree | 2×2 |
| Jetty | 3×1 | Bedroll | 1×2 | Fallen log | 3×1 |
| Rowboat | 1×3 | Cart | 2×3 | Stump | 1×1 |
| Fence | 2×1 | Covered wagon | 2×4 | Reeds | 1×1 |
| Gate | 2×1 | Hay bale | 1×1 | Standing stone | 1×1 |
| Signpost | 1×1 | Woodpile | 2×1 | Gravestone | 1×1 |

- That is 21 pieces and 22 pictures.
- **Bridges reach over a normal River (3 squares) with an end on each bank**, and are as wide as a normal road.
- **Bridges and jetties go under other objects**, like rugs, so a cart can stand on a bridge added after it.
- Fence pieces join end to end in a straight line and at right angles, with no gap or doubled post that shows.
- None of them block sight in Roll20, like the trees today.
- Two new Scatter choices: **Pine woods** (pines, bushes, rocks) and **Dead wood** (dead trees, stumps, rocks).

### Template: Alder Bridge

About 28×20 squares: a road crossing a river by the stone bridge, a camp with tents, a wagon and a fire on one bank,
a jetty with a rowboat, pines and reeds, and a fenced field with hay. It has lights at the camp.

## Goals

- A wilderness or road encounter a GM would run, using only built-in art.
- A copied room looks the same as the original, floor and roof included.
- The new pieces look like one set with the existing art.
- Existing maps, the Rooms tool, and copies without a whole room behave as in 0.4.0, except where listed above.

## Non-goals

- Saving rooms in the Library, or using them in another project. A likely follow-up, which needs this first.
- Turning or mirroring a room, and moving a whole room by dragging it.
- Copying caves, Scatter areas, a roof by itself, or painted ground outside a room.
- Bridges that find rivers by themselves, fences drawn as a line, and pieces that block sight.
- Boats bigger than a rowboat, snow or autumn versions, new ground textures, changes to existing templates.

## Anti-goals (failure even if it works)

- A paste that wipes out part of a map before the GM saw where it would land.
- A pasted room with a hole in its floor, a missing door, or two walls on top of each other.
- A box inside a room that starts copying floors the GM didn't mean to copy.
- Bridges that look like side views, or tents that look tilted next to the existing art.

## Constraints

- **Art budget:** OpenArt, Nano Banana Pro, 40 credits a picture at 1K and at 2K (checked 2026-12-23); 2,520
  credits left. 22 pictures are 880; the furniture took 1.5 tries a picture, so expect about **1,300**.
  Stop and ask the owner at **1,600**.
- **Three test pieces first** (Stone bridge, Tent, Pine), shown to the owner beside the existing art before the
  rest are made.
- Pictures are saved in "Personal Project", as for 0.4.0, unless the owner says otherwise.
- Art uses the starter set's style prompt and cleaning, and is recorded in the manifest with its source.
- The map format does not change. In 0.4.0 and older the new pieces show as pink squares, so the release notes
  say to update first.
- Copying and setting down a 40×40 house on a 100×100 map feels immediate, and moving the outline stays smooth.
- The download grows by about 3 MB at most. Same stack and tests as today; no new dependencies.

## Approaches for copying rooms

- **A. Part of Copy and Paste, with an outline to set down (recommended; described above).** Nothing new to learn,
  and the GM sees where it lands. Pasting a room takes one more click than other pastes.
- **B. The same, but it lands at once.** One step fewer. But it replaces floor sight unseen, Duplicate's one-square
  step would land on the original room, and dragging it into place would leave the new floor behind.
- **C. A separate "Copy room" button on a room.** Clear, but a second kind of copy to learn, and it can't take
  several rooms and their furniture in one go.

## Order of work

Copying rooms comes first, then the art, then the template. If the art is held up, or testers trip over the
missing floor, the first part can go out alone as 0.4.1.

## Left to the builder

- The look of the outline, within the current light and dark themes.
- Exact prompts and colours, which pictures to keep, and a piece's size where a square more or less looks better.
- The template's exact layout within the description above.
