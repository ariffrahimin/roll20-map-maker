# Easier controls (0.8.0): design

Date: 2026-12-25. Status: approved by the owner on 2026-12-25. The rule about the Roofs layer was corrected the same
day, while planning.

## Intent

A new GM opens a blank map and wants a house. Four designers tried that in 0.7.0 and agreed on where people would stop:
nothing shows what a click will do, doors and lights can't be picked, two rooms side by side melt into one, and keys work
in one tool but not in the next.

Success: a GM who has never seen the app builds a two-room house with a roof, two doors, a bed and a torch on a blank
map, without reading help and without a wrong turn they can't explain.

The owner chose on 2026-12-25 that **a room grows when its side is dragged**. That takes the place of the choice of
19 December, when only the wall moved.

## What the GM gets

### 1. See it before you click

- **The object in your hand** shows half see-through where it will land. Turn right, Turn left, Bigger, Smaller and
  Mirror change it there, not the object placed before. With Shift held, the next one keeps that turn and size.
  Picking another object starts afresh.
- **Dragging a picture from the Library onto the map** places it where it is let go. Letting go anywhere else does nothing.
- **Doors, windows and openings** show on the wall under the pointer, in the place they will take.
- **Walls** show a dot where the next point will land, also before the first click.
- **Paint** shows its brush: the squares for Pencil, a circle for Soft brush.
- **Size by the pointer:** "8 × 6" while a room, a filled rectangle or a room's side is dragged.
- **Select** draws a thin outline round what a click would take. The pointer is a cross in the drawing tools, and shows
  in Select whether something can be picked or moved.
- The panel says "Click the map to place the object" while there is one in hand. The text exists today but never shows.

### 2. Click what you mean

- **A door, window or opening is its own thing.** A click picks it, not its wall. The panel is headed Door, Window or
  Opening, can change it into one of the others, and has Delete. Deleting it leaves plain wall without leftover corners.
  Dragging still slides it, also after the walls around it changed. Copy leaves it out, and says so when nothing else is picked.
- **Lights** can be picked, dragged and deleted with Select, by their dot. A light on top of an object is taken first; the
  object is taken anywhere else on it.
- **What lies underneath:** Alt-click takes the next thing down. Alt-drag still places freely, except on a
  room's wall (see 3).
- **Double-click a floor, a roof or a room's wall** to pick the whole room: its walls, and the objects, lights, roads and
  rivers inside it. On a roof it picks every room under that roof. From there the house can be dragged, turned and copied
  as today.
- **The panel for a room** is headed Room (or "2 rooms") with its size. It offers **Floor**, **Roof** (with None), the
  walls' style and thickness, turning, and Delete. Floor and Roof show "Mixed" when they differ. This also shows when a
  box has picked the room.
- **Roads, rivers and scatter areas** no longer get in the way: a click picks one, but a drag that starts on one that isn't
  picked draws a selection box. A picked road or river moves as before.

### 3. Forgiving building

**Dragging a room's side.**

```
 ┌──────┬────┐          ┌─────────┬─┐
 │ hall → bed│    →     │ hall    │b│      the wall between two rooms:
 └──────┴────┘          └─────────┴─┘      one grows, the other shrinks
```

- The whole straight side moves, by whole squares. On release the room has its new shape, as one undo step; until then an
  outline and the size show it.
- **Walls** always close. Doors, windows and gaps on that side move with it. The walls beside it get longer with their own
  look, or shorter; a door in a stretch that disappears goes with it.
- **Floor:** squares the room gains get the floor beside them. Squares it gives up get the ground, or the other room's
  floor, from the far side of the wall.
- **Roof:** goes along with the room in the same way.
- **It stops** at the next room, at the edge of the map, and when either room would be less than one square deep. It never
  swallows or splits a room.
- Furniture and lights stay where they are. A cave gives way, as when a room is drawn over it.
- **Alt-drag moves the wall alone**, still by whole squares. So does dragging a wall as part of a larger selection.
- Hand-drawn walls, and room walls that were moved off the grid, move alone as today.

**Rooms next to each other.** A box that starts or ends within 0.4 of a square of another room's wall counts as starting or
ending *on* that wall, so the new room becomes a neighbour with a shared wall. To join two rooms, start clearly inside one.

**Walls.**
- Points land on the nearest grid corner, always. Alt places them freely, as today.
- Clicking the first point again closes the wall and finishes it.
- Backspace, Delete and Undo take back the last point while drawing a wall, a road or a room outline. With one point left,
  they drop the drawing. Starting a drawing clears what was picked, so one Backspace too many deletes nothing.

**Doors.** A click within 10 screen pixels of a wall, and at least within 0.2 of a square, finds it. Further away, Door and
Window say "Click a wall to put a door in it", as Opening does. They no longer draw a wall made of door. With Wall chosen, a
click on a door or window closes it, as it does an opening today.

**Rooms.** A click without a drag makes nothing, instead of a room of one square.

**Paths.** After a road is finished, the next click on empty ground starts the next road. Today that click is lost.

### 4. The same keys everywhere

- **Delete, the turns and Mirror** act on what is picked, in every tool.
- **[ and ]** change the brush in Paint, Scatter and Cave. In every other tool they change the size of what is picked.
- **Esc** ends what is going on; if nothing is, it clears the selection. In every tool.
- **Ctrl+A (Cmd+A)** picks all that a box round the whole map would pick, and goes to Select. In a text box it still picks
  the text. Like Copy, it can't be given other keys.
- **Fit map** Ctrl+0, **Actual size** Ctrl+1, **Zoom in** Ctrl+= , **Zoom out** Ctrl+−. They are in the View menu and the
  Shortcuts list, and can be changed there. Clicking the zoom number opens a menu: Fit map, 50%, 100%, 200%.
- **Space and Enter** press a button that was reached with the Tab key. After a mouse click on a button, Space still moves the
  map and Enter still finishes a wall.
- Send back on the lowest object, and Bring forward on the highest, no longer make an empty undo step.

### 5. Easier to see

- **The map is as sharp as the screen**, up to twice today's detail in each direction. Exports don't change. A switch in
  Settings, "Sharp map" (on), turns it off for slow computers.
- **It rests when nothing changes:** two pictures a second instead of sixty, so the extra detail costs nothing while the GM
  thinks. Any change shows at once.
- **What is picked** has a coloured line with an edge in the opposite tone, the same width at every zoom. One of the two
  stands out at least 3:1 from every ground texture in the app, in both themes.
- The map keeps its right size when the panels or the text size change, not only when the window does.

### 6. Paint opens on textures

Picking Paint shows the Textures list with the current texture marked. Going back to Select shows Objects. After a first room
Paint still paints with that room's floor, but now the GM sees it.

## Not in this update

- **0.8.1, the panels:** search words, Layers, order and wording on the right, light presets, notices by the pointer, piece
  sizes in the Library.
- Arrow keys, a right-click menu, handles for turning and sizing, scrolling to move the map, text on the map.
- Where objects snap. The first tester praised it, so it stays.
- Dragging a room's corner stays as it is: it reshapes the walls and leaves the floor.
- Saved rooms (0.9.0).

## Approaches

- **Dragging a side.** (a) Work out which squares change hands and rebuild the walls from that; (b) move the wall's points and
  stretch its neighbours. (b) has a special case for every shape of neighbour, and that is how gaps came about. **(a)**: squares
  that belong to rooms always have closed walls.
- **Doors as things.** (a) Name them by their wall and place, as roofs are named by their square; (b) store them as items of their
  own. (b) changes the file format, and older versions couldn't read it. **(a).**
- **Dragging from the Library.** (a) Follow the pointer ourselves; (b) the browser's own drag and drop. (b) behaves differently on
  Windows and Mac inside the app, and dropped files are blocked since 0.7.1. **(a).**
- **Resting.** (a) Draw on every change, and twice a second whatever happens; (b) draw on changes only. With (b), one forgotten
  change leaves a stale picture. **(a).**

## Rules

- The file format stays version 2. Files go both ways between 0.7.1 and 0.8.0.
- Each act is one undo step, and Undo brings back the selection that went with it.
- Locked and hidden layers stay as they are; an act that needs one says which. Dragging a side needs the walls layer and the
  floor's layer open. A visible roof takes the press, so a roofed room's side is dragged with the Roofs layer hidden: the
  roof still goes along, and a notice says that the layer is hidden. A locked Roofs layer stops the drag when a roof would change.
- What shows under the pointer keeps up with it on the largest finished map: at most 8 ms a move, measured with the speed tests.
- Keys a GM changed stay. If one of them is now a first key of a new action, the GM's choice wins.
- Nothing drawn under the pointer ever reaches an export or a saved file.
- Every new behaviour starts with a test that fails.

## What can't be checked here

A real high-resolution screen, a real trackpad, and how smooth the sharper map is on a graphics card. Before release, one tester
on Windows and one on a Mac try a test version, the Mac one on a Retina screen.

## Risk

The largest is dragging a side: it changes rooms, walls, floor, roof and cave in one step. It gets its own rules, tested
without the screen on random maps: every room stays in one piece, every outline is closed except where it was open before, only
the rooms on either side of the wall change, and one Undo brings back exactly the map there was.

## Left to the builder

The exact look of outlines and pointers, within the two themes. How the code is divided. The order of the steps, as long as
doors and lights can be picked before their panels are built.
