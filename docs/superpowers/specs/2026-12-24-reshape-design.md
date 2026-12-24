# Change your mind (0.7.0): design

Date: 2026-12-24. Status: approved by the owner on 2026-12-24.

## Intent

The app has plenty to put on a map, but a map that is already started is hard to change:

- **A map keeps the size it was made with.** A GM who picked 20×15 and needs 30×20 starts again. The finished maps
  that come with the app can't grow either.
- **A whole room can't be dragged.** Its walls and furniture move, the floor stays, and a notice says to cut and paste.
- **Nothing turns as a group.** Rotating a furnished room spins each chair on its own spot and leaves the walls.

Success: a GM opens The Crossing Inn, makes the map ten squares wider, drags the inn to the other bank and turns it
to face the road, in under a minute, and nothing they didn't touch looks different.

The owner picked this direction on 2026-12-24. It rests on gaps found in the app, not on tester requests. The
owner also reported that day that a Map Maker file loads into Roll20 with everything aligned.

## What the GM gets

### Map size…

In the **Edit** menu, and as a button beside the size in the Map panel. It opens a small window:

```
  Map size
                                    ┌───────────────────┐
  Width   [ 30 ]  squares           │ ┌─────────┐       │
  Height  [ 20 ]  squares           │ │ the map │  new  │
                                    │ └─────────┘       │
  Keep the map at   ■ □ □           │                   │
                    □ □ □           └───────────────────┘
                    □ □ □
  10 squares added on the right, 5 at the bottom.

                               [ Cancel ]  [ Change size ]
```

- **Width and height** take 1 to 100, as in the New map window. **Keep the map at** says which side the squares are
  added to or cut from: top left, middle, bottom right and so on. It starts at top left. An uneven number of
  squares puts the extra one on the right or at the bottom.
- **The picture** shows the map inside its new size. What would be cut off is dimmed, and a line counts it: "Cuts off
  14 objects and 2 lights." No second question is asked, because **Undo** brings everything back as one step.
- If the new size can't be exported at 140 or 175 pixels per square, or Roll20 would shrink it, a line says so.

**Growing.** New squares get the first texture of the Base ground, or solid rock where Rock around caves fills the
map. Roads and rivers end where they ended; dragging their last point takes them on.

**Cutting.** An object, building or light goes when its middle is off the new map. Walls, painted ground, caves and
Scatter areas are cut at the edge. A room cut in two keeps the part on the map and gets a wall along the cut. Roads
and rivers keep the part on the map and run off its edge. Hidden and locked layers are cut too, since they are part
of the map; the count includes them.

**Nothing else changes.** Forests, cave edges, river banks and the ground's pattern get their shape from where they
lie on the map, so adding squares on the left would redraw all of them. The map therefore remembers where its first
corner was, and they keep their look. One exception, accepted: a few trees of a Scatter area within about two
squares of the old or new edge may change places.

### Move a whole room or house

Drag a box around it with Select, then drag any part of it. **While dragging, its outline moves** in whole squares,
like the outline of a pasted room, always inside the map. Letting go puts everything there in one undo step: floor,
walls, doors, furniture, lights, roads that were selected, and the roof. Esc before letting go leaves all as it was.

- What is whole is decided as for copying: every room wall on its outline is selected, and there are at least two.
- **One wall alone still moves by itself**, and so do some of a room's walls, as the owner chose on 2026-12-19.
- Where it lands, the rules of pasting a room apply: rooms and caves there give way, things standing there stay.
  A layer that is locked, or a paint layer with no free place, stops the move and a notice says why.
- **The ground it leaves** must not be a floor with no house. If a paint layer below shows through, that is what
  appears. Otherwise the squares get the texture that touches the outside of the room the most, usually grass.
- A house moved by one square overlaps where it stood; its own old walls and floor are never "in the way".
- Everything keeps its id, so the selection stays and moving again works at once.
- The notice "The floor stays behind…" goes away.

### Turn and mirror

The keys are the ones there are: **R** and **Shift+R** turn, **F** mirrors left to right. New buttons in the panel do
the same: Turn left, Turn right, Mirror.

- **One object** turns as today, 15 degrees at a time.
- **Several things without walls** turn as one block around their middle, 15 degrees at a time. Today each spins on its
  own spot.
- **With walls or a whole room**, they turn a quarter at a time, so walls stay on the grid. Floor, roof, doors and
  furniture turn along. Four turns bring it back exactly.
- **While an outline is being set down** (a paste, a duplicate or a drag), R, Shift+R and F turn and mirror the outline.
- A turned house that would stick out over the edge is moved back onto the map. If it can't fit, nothing happens
  and a notice says so.
- The floor's shape turns but its texture runs the way it does everywhere on the map: planks don't change direction.
- Resizing several things (`]` and `[`) stays as it is.

## Goals

- Every map, old or new, finished or blank, can change size without anything else changing.
- Moving and turning a house leaves no trace where it stood and no gap where it lands.
- After each of these, the Roll20 export still has its walls, doors and lights exactly on the picture.
- Undo and Redo work through all of it, also when a size change lies between other steps.

## Non-goals

- Saving rooms in the Library or using them in another project. The next update, which needs turning first.
- Turning or mirroring caves, Scatter areas and painted ground outside rooms, or moving them along with a house.
- Turning the whole map, rooms at 45 degrees, dragging the map's edge on the canvas, maps over 100 squares.
- Moving with the arrow keys, align and distribute, and saved groups.
- New art, and changes to the finished maps.

## Anti-goals (failure even if it works)

- A forest that reshuffles or a cave that changes its edge because squares were added elsewhere.
- Cutting something off without saying so first.
- A drag that wipes out another house without its outline having shown where it would land.
- A GM who nudges one wall and moves the house.
- A turned room whose doors, light or line of sight in Roll20 are a square away from the picture.

## Constraints

- No new art, so no OpenArt credits and no Gemini images.
- The map file gets one new, optional value: where the first corner was. Files without it open as before. 0.6.0 and
  older open the new files; there, forests and cave edges on a map that grew on the left or top may look different.
- Changing a 100×100 map with several paint layers takes under a second, and Undo's memory limit still holds.
- The outline follows the pointer smoothly, and letting go of a 40×40 house on a 100×100 map feels immediate.
- The size window works with the keyboard alone, in both themes and with Large text.
- Same stack and tests as today; no new dependencies.

## Approaches

**Map size**

- **A. Width, height and which side to keep (recommended; described above).** The GM thinks "it has to be 30×20", and
  the window asks for just that, like the New map window. Different amounts on two sides take two goes.
- **B. Four numbers, one for each side.** Any change in one go, but the GM has to work out the sums, and cutting
  means typing negative numbers.
- **C. Drag the map's edges on the canvas.** Nice to use, but easy to do by accident, hard on a large map that
  doesn't fit the screen, and the most work. It can be added later on top of A.

**Moving a house**

- **A. An outline while dragging, everything lands on release (recommended).** The same picture as pasting, quick on
  large houses, and nothing underneath changes until the GM lets go.
- **B. The house itself moves under the pointer.** Prettier, but the floor and walls would have to be redrawn at every
  step, and what lies beneath would vanish and return.
- **C. A separate Move tool.** Leaves dragging as it is, but adds a tool for what everyone tries by dragging.

## Order of work

Map size comes first, then moving, then turning. Each part is useful alone, so if turning is held up, the first two
can go out as 0.7.0 and turning as 0.7.1.

## Left to the builder

- The exact look of the window's picture and of the three buttons.
- How the map remembers its first corner, and how a size change is stored for Undo.
- Which way a room with one odd side shifts by half a square when it turns, as long as four turns bring it back.
