# 0.13.0 "Upstairs and cellars": design

An inn has bedrooms above and a cellar beneath. In Map Maker each is a map of its own today, and nothing ties them together: the
GM duplicates the map, clears it out, and matches the stairs by eye. With this update the maps of one building know each other.
They lie exactly over one another, the GM steps up and down between them, and they go to Roll20 together.

![An inn's upper floor with the yard darkened around it, and below it the ground floor and the cellar.](img/2026-12-30-floors.webp)

*A mock-up. The maps are drawn by the app itself; the panels are only sketched.*

**Goals:** a new floor that fits the house in one click; stairs that match; every floor in Roll20 with one export, so that a token
that changes floor stands on the same square.

**Not in it:** new art; making floors out of maps that are in the project already (what is on them can be copied over); moving a house on
all its floors at once; several floors on one Roll20 page; tokens that change floor by themselves.

**It would have failed if** the floors didn't line up in Roll20, a secret of one floor could be seen on another, or a GM who never
adds a floor noticed anything new in the way.

## 1. Floors

A **building** is two or more maps of a project, one above the other. A floor is an ordinary map: it has its own layers, notes,
Undo and place in the project. All tools work on it as they do today.

**The Floors list** lies in the map's top left corner, highest floor first, and only on a map that has floors. A click opens a floor.
**Page Up** and **Page Down** go up and down; both are in the Shortcuts list. The view stays where it was, and so does the tool.

**Adding one:** "Floor above" and "Floor below" are in the Floors list, in the Edit menu and in a map's ⋯ menu. The first time, they turn
a map into a building's ground floor. The new one comes directly above or below the open floor, also between two.

**In the list of maps** a building's floors stand together, highest first. They can be renamed, moved up and down within the building
and deleted; those left close up. When one is left, it is an ordinary map again. A duplicate of a floor is a map of its own.

New floors are called "Upper floor", "Second upper floor", "Cellar" and "Lower cellar", after the building: *The Crossing Inn, upper floor*.
The Floors list shows only the last part.

## 2. What a new floor has

**A floor above** has the size of the open one, and:

- the **outer walls of its houses**, in the same style. Rooms that touch become one large room, because upstairs is divided
  differently. Windows stay; doors to the outside become wall;
- floorboards inside;
- nothing around them: there, the floor beneath shows.

If one or more rooms are selected, only their house goes up. On a map without rooms the new floor is empty, and any room or ground
painted on it is floor. Walls drawn by hand and the Library's finished buildings have no inside the app knows, so they aren't copied.

**A floor below** is solid rock. The GM draws rooms and caves into it, as in a dungeon.

Adding a floor isn't a step for Undo, like adding a map. Deleting it is the way back.

## 3. Seeing the others

**The floor beneath** shows wherever a floor has none of its own: around the house, and in a gap erased in the boards of a gallery.
It is darker, so nobody takes it for the place they stand in. This is part of the map: players see it too.

- It is always as that floor is now, and what *its* gaps show lies beneath it, darker still.
- **It is drawn as players may see it:** no secret door, no layer only for the GM, no note. Its names are left out too.
- **Its roofs are shown even if its Roofs layer is hidden**, because the GM often hides them to work inside. Only where the
  upper floor has rooms is the roof left out. So a low back room keeps its roof, seen from upstairs.
- The panel has a choice for the floor: **Around it: Floor beneath / Own ground**. Own ground starts dark, and can be painted like any other.

**The guide** helps with drawing and is in no file: the walls, doors and stairs of the next floor towards the ground, as thin dashed
lines over the map. In a cellar it is the house above. "Show the next floor's walls" in the View menu turns it off.

## 4. Stairs

When stairs are picked, or just set down, the panel says where they lead, with a button:

- there are matching ones: "They lead to Ground floor." **Go there**;
- there are none: "Nothing matches them on Upper floor yet." **Put stairs there**.

| Here | There |
|---|---|
| Stairs up | Stairs down on the floor above, turned half round, so that both run the same way |
| Stairs down | Stairs up on the floor below, turned half round |
| Spiral stairs | Spiral stairs, above, below or both |
| Trapdoor | Narrow steps up on the floor below |

They get the same place and size (steps under a trapdoor fill its one square). They match if they lie in the same place, within a square.
If the stairs are on a layer only the GM sees, the new ones go on one too, so that a hidden trapdoor isn't given away from below.
Putting them there is a step for Undo on *that* floor.

On a map without floors nothing of this shows, except one button under picked stairs: **Add a floor above** (or below).

## 5. Export

On a building, the export window asks **Which floors: All 3 floors / Only this one**. All is the usual choice.

- The app asks for a folder once and writes one file for each floor, named after its map, and the GM's pictures beside them. If
  files with these names are there, it asks once before replacing them.
- Resolution, format and everything about secrets are asked once for all.
- A file that is too large for a free Roll20 account is told of before anything is saved, with its floor's name.
- The message at the end says what to do: make a page for each floor and upload its file there. Squares lie the same on every page.
- **Copy notes** there has all floors' notes, each floor under its name.
- Each file has only its own floor's walls, doors and lights. The floor beneath is only a picture.

**Map size** changes all floors of a building together, with a checkbox to change only the open one. Each floor gets its own step for
Undo. If floors have different sizes after that, they still lie right over one another in the app, and the export window says that
their squares won't match in Roll20.

## 6. A finished building

The template **The Crossing Inn** comes with an upper floor and a cellar, as in the mock-up, made from art the app has. Its ground floor stays as it
is, but for the stairs, the trapdoor and the few things that stood in their place. Its card says "3 floors". It is what a new GM sees first of all this, and the website can show it.

## 7. Files and older versions

- Each map's own part of the project file says which building it belongs to and which floor it is. The maps' files stay as they are.
- An older version opens the project with every floor as an ordinary map, with dark stone where the floor beneath would show. It keeps
  what it doesn't know when it saves, so the building is whole again in 0.13.0.
- A map imported from a .battlemap file is never a floor, also if it was one.
- Damaged floor data makes a map ordinary. It never keeps one from opening. Two maps that claim the same floor, as after a
  duplicate in an older version, stand one above the other. A floor that can't be opened stays in the list, and the others work.

## 8. Finding it

Searching the Library for "floor", "upstairs", "cellar" or "basement" offers "Floor above" and "Floor below". The website's guide gets a section
"Upstairs and cellars"; the testers' checklist, the features page and the change log too.

## Approaches

**What a floor is**

1. **A map of the project that knows its building (picked).** Everything that works on a map works on it, older versions can open it, and
   Roll20 wants one page for each anyway.
2. One map with several floors inside. Moving a house could take all floors along, but every tool, file and export would have to
   learn about floors, and older versions couldn't open the project.
3. Groups of layers, one shown at a time. The least new code, but there is one Walls layer and one Roofs layer, so walls of all floors
   would block sight at once.

**What lies around an upper floor**

1. **The floor beneath, live and darker (picked).** Right without any work, also after the yard is changed.
2. A picture of it, taken once when the floor is added. Simpler, and wrong after the first change below.
3. Nothing. Players at the window would look into black. It is there as "Own ground".

**Saving several files**

1. **One folder (picked).**
2. A Save window for each file: up to eight for a building with secrets.
3. One zip file. Roll20 doesn't take it, so the GM would have to unpack it first.

## Checks

- **Lined up:** a corner on the ground floor and the one above it are at the same pixel in both files, at every resolution, also after
  a change of size on the left and top.
- **No leak:** an upper floor's files are the same, pixel by pixel, with and without secrets, notes and names on the floors beneath.
- The floor beneath looks the same on the screen and in the export: ground, paths, scatter, objects, walls, roofs.
- Files: 0.12.0's own reader and writer keep a building. Autosave, the recovery copy, duplicate, delete, import and a floor that
  can't be read.
- A new floor of houses with courtyards, of several houses, of one selected house, and of all twelve templates.
- Stairs both ways, turned, mirrored and on a GM's layer.
- Several files into one folder: names that are the same, files that are there already, a folder that can't be written to. Nothing may be
  half saved without the app saying so.
- Speed: a building of four floors at 100 × 100 squares. Changing floor takes no longer than changing map does today, plus one
  drawing of the floor beneath; moving and zooming stay as smooth as without floors.
- A map without floors: same picture, same file and same windows as in 0.12.0.
- **By a tester, in Roll20:** a building with three floors on three pages. Copy a token from one to the other: is it on the same square?

## Left to the builder

How dark the floor beneath is, whether the upper house throws a shadow on it, the guide's colour, the list's look on small windows, the wording
of the messages, and how the screen keeps the floor beneath without drawing it anew each time.
