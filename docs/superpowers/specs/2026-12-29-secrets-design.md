# 0.11.0 "Secrets": design

A GM draws one map with its secrets on it. Map Maker makes two things of it: the map the players see, without a trace of
the secrets, and a picture for the GM that shows where they are.

**Goals:** secret doors; things only the GM sees; both files from one export; everything lines up in Roll20.

**Not in it:** new art; text or numbers written on the map (there is no text tool yet); secret floors or whole secret rooms
(players see those only once they get in, as long as Dynamic Lighting is on); fog of war; other tabletops.

**It would have failed if** a player could find a secret by looking at their map, or a secret reached the players because
the GM forgot a step.

## What Roll20 can do

From Roll20's help pages on [UVTT](https://help.roll20.net/hc/en-us/articles/41643201127831-Universal-Virtual-Tabletop-UVTT-Support),
[doors and windows](https://help.roll20.net/hc/en-us/articles/11462645998999-Placing-Doors-Windows),
[barriers](https://help.roll20.net/hc/en-us/articles/360051768974-Creating-Light-Windows-and-Barriers) and
[layers](https://help.roll20.net/hc/articles/360039675053), as a web search quotes them. The pages themselves can't be opened
from the build machine.

- A map file says of a door only whether it is closed. A closed one becomes a door, an open one a window. No sign of a
  "secret" mark in the file was found.
- In Roll20 itself a door can be **Secret**: it is hidden from players until it is discovered. The GM sets it by
  right-clicking the door, after the upload.
- Uploaded walls can be selected, changed and deleted like drawn ones, also a single piece of one.
- The **GM Info Overlay** layer is seen by the GM alone.

Not known from this: how Roll20 cuts up an uploaded wall. The user tries it once, before the release (see Checks).

## 1. Secret doors

The Walls tool gets a fifth choice, **Secret door**, beside Wall, Door, Window and Opening. It is placed, dragged along its
wall, copied, turned and deleted like a door. The panel of a picked door can change it to a secret one and back.

While editing, it looks like the wall it is in, with a violet frame and an **S** on it, so that the GM never takes it for a plain
door or misses it.

In the players' picture it is simply wall. The door is closed up first and the map drawn afterwards, so no post, plank or
stone lies differently where it is. Tried with today's code: in wood, battlement, masonry and plain walls, a map whose
doors were closed up has the same walls as one that never had them.

## 2. Things only the GM sees

An object layer can be marked **Only for the GM**, in the Layers panel's menu. Everything on it, objects, scatter areas and
paths, stays out of what the players get. The row shows a violet mark and says "Only for the GM".

The quick way: pick a trap, or anything else that lies on an object layer, and press **Only for the GM** in the panel. It moves
to the map's GM layer, which is made on top of the object layers the first time. **Show to players** moves it back to
the nearest ordinary object layer below.

The note on traps today ("Players will see this. To keep it secret, put it on its own layer…") becomes "Players will see
this", with that button.

- A copy of something secret stays secret, also on another map and in a room saved to the Library.
- Things on a GM layer block no sight in the players' map: a pillar only the GM sees must not cast a shadow there.
- Walls, lights, roofs and painted ground have no such mark. A layer that is hidden stays out of both files, as now.

## 3. Export

With secrets on the map, the export window has more to say. Without any, it stays as it is.

```
Export for Roll20
 (•) Roll20 map file (.uvtt)
 ( ) Image only                For  [ Players | GM ]
 Resolution      70 px per square
 Image format    PNG

 Hidden from players: 2 secret doors, 4 things on "GM only"
 Secret doors    [ Solid wall | Roll20 door ]
 [x] Also save the GM's picture
                                      Cancel   Export
```

**The players' map** is the .uvtt, as today, without the secrets.

**Secret doors in it**, the GM's choice:

- **Solid wall** (the usual): it blocks sight and movement like the wall around it. Nothing can slip out. When the players
  find it, the GM deletes that piece of wall on the Dynamic Lighting layer. It is written as a piece of its own, so
  that it can be picked.
- **Roll20 door**: it comes in as a door, and the GM sets it to Secret in Roll20. Then it opens with a click. Until that is
  done, players on that page can see it. The message after the export says so, and how many doors there are.

**The GM's picture** holds the secrets alone, on a see-through background: the things from the GM layers, and each secret door
with its violet frame and S. It has the map's full size. In Roll20 the GM puts it on the GM Info Overlay layer and sizes it
to fill the page; the secrets then lie exactly where they belong, over the players' map. It is saved right after the map,
in a second Save window, as "<map> (GM only)". If that one is cancelled, the message says that the map was saved and
the GM's picture wasn't.

**Image only** asks who it is for: **Players** leaves the secrets out, **GM** shows the whole map with them, to print or to keep
beside the screen. That file is called "<map> (GM only)" too.

The message at the end gives the steps in Roll20 for what was saved. Resolution, size limits and the warning for large files
hold for each file.

## 4. Files and older versions

A map with secrets opens in older versions too, and there it errs on the safe side:

- A secret door is read as plain wall. That is what every version since 0.7.1 does with a kind of wall it doesn't know.
- A GM layer is written as a hidden layer with a mark beside it, which says whether it was really hidden. An older version
  sees a hidden layer and leaves it out of its export. 0.11.0 reads the mark.

If the older version then saves the map, the marks are gone: the doors are walls and the layer is just hidden. A saved room
is different: an older version puts everything in it on the map, traps too, as it always has. The guide says both.

## 5. Finding it

- Searching the Library for "secret door" or "hidden door" offers the Walls tool with Secret door chosen, as "door" does.
- The website's guide gets a section "Secrets", with the steps in Roll20; the testers' checklist and the change log too.

## Approaches

**For things only the GM sees**

1. **A mark on a layer (picked).** Works like Roll20's own GM layer and like the way the app already tells GMs to do it.
   New things put on that layer are secret by themselves. Things that move there can lie above others they lay under.
2. A mark on each thing. Keeps the order, but every new trap has to be marked again, and the one that is forgotten is shown.
3. Hidden layers count as secret. Nothing new to learn, but GMs also hide layers for other reasons, and couldn't see the
   secrets while drawing.

**For the GM's file**

1. **The secrets alone, see-through (picked).** Lies over the players' map in Roll20, so the GM works on one page and sees
   what the players see, with the secrets on top. The file is small.
2. A second full map as its own page. The GM would have to go back and forth between two pages, and tokens are only
   on one. The full picture is still there under Image only.

**For drawing the players' map**

1. **Make a copy of the map without the secrets, and export that (picked).** The picture, the walls and the sight lines come from
   the same copy, so none can tell more than the others, and a new kind of export can't forget it.
2. Tell each part of the drawing to skip secrets. Less copying, but one forgotten place is a leak.

## Checks

- The players' picture of a map with secrets is the same, pixel by pixel, as the picture of that map without them, for
  every wall style, next to a cave, and where a drawn wall lies over a room's.
- The players' .uvtt with Solid wall blocks the same lines as the map without the door; nothing in the file, its name
  included, speaks of a secret.
- The GM's picture has the map's size, and is empty where there are no secrets.
- Files: 0.10.1's own reader opens a map with secrets, and leaves them out.
- Copy, saved rooms, map size, turning, undo and the Layers panel with secret doors and GM layers.
- **By the user, once, in Roll20, before the release:** upload a small map I make, delete the secret piece of wall, set a door to
  Secret, and lay the GM's picture over it. Whether a free account can do all of it is part of that check.

## Left to the builder

The exact violet in both looks, the wording of the messages, how five choices fit in the Walls panel, and whether the
frame and S are drawn by the wall drawing or above it, as long as the players' picture never goes through that code.
