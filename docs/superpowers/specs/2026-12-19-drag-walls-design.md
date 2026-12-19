# Drag walls, doors and windows (design)

**Why:** a GM tester could not move walls, doors or windows after placing them. Only objects and
paths could be dragged with the Select tool; a wall click only selected it.

## Approaches

- **Room walls drag like any wall (picked).** A wall made by the Rooms tool moves on its own, like a
  hand-drawn wall, and stops being tied to its room. Small, and the same everywhere.
- **Dragging a room wall moves the whole room.** Rejected: a room is a painted floor plus walls;
  moving it means lifting and re-laying floor paint, a much bigger change.
- Doors and windows **slide along their wall** (agreed with the user); moving one to another wall is
  delete and re-place.

## Behaviour (Select tool)

- **Move a wall:** press on a wall line and drag. The whole wall moves by whole squares (Alt: free).
  If the wall is part of the selection, the whole selection moves together (objects, paths, walls).
- **Reshape:** press on a corner dot and drag it. Corners of other walls at the same spot move too.
  It snaps like wall drawing (grid point, else grid line; Alt: free). Dots at the ends of a door or
  window are not corners: pressing there slides the opening.
- **Slide a door or window:** press on it and drag. It moves along its straight stretch of wall by
  whole squares (Alt: free), keeps its width, and stops at the stretch's corners and at other doors
  or windows.
- Everything stays on the map. Each drag is one undo step; a drag that ends where it began records
  nothing. A moved room wall loses its room link (redrawing rooms will not snap it back).
- Objects are still hit before walls (unchanged priority).

## My calls (builder)

- Corner grab radius: 8 screen pixels (at least 0.12 squares).
- Slide snapping moves by whole-square steps from where the opening was, so its alignment is kept.
- Collinear joins inside the stretch are kept, except the old ends of the moved opening.
