# 0.15.0 "Whole houses": design

Since 0.13.0 a house can have floors, but a GM who wants it three squares to the left moves it once on every floor and matches the
stairs again. A saved room holds one floor, lives on one computer, and leaves a scattered wood behind. With this update a house is one
thing: it is moved, turned, copied, saved and sent to a friend with everything that belongs to it.

![The inn picked with "All its floors" ticked in the panel; the Saved tab with "Save as file…" and "Add from file…"; the window that asks which floors to save.](img/2026-12-31-whole-houses.webp)

*A mock-up in the app itself. The switch, the menu entry, the button and the row "Which floors" are only sketched.*

**Goals:** a house with floors is handled like one without; what fitted before fits after, stairs included; nothing on a floor out of
sight changes without the app saying so, and one Undo takes all of it back.

**Not in it:** new art; packs with rooms of several floors; dragging a wall on all floors at once; caves that move with a house (no
cave moves today); sending things without a file, over the internet.

**It would have failed if** a floor was left behind without a word, Undo put back half a house, or a GM who wants to change only the
bedrooms upstairs had to fight the ground floor for it.

## 1. All its floors

When every room of a house is picked, and the map has other floors with a part of that house, the panel shows a tick box, **All its floors**, and
under it which ones: "Upper floor and Cellar go along." It is ticked at first and the app remembers it. It counts for moving, turning, mirroring,
copying, cutting and duplicating. With only some of a house's rooms picked it isn't there, and everything works as today.

**What goes along.** On each floor, squares that touch each other and have a floor are one piece: rooms, and above the ground
painted boards as well, for a gallery or a roof terrace has no rooms. First the app looks
for the ground floor of the house: floor by floor towards it, a piece goes along if at least half of it lies over or under what goes
already, or at least half of what goes already lies over or under it. From there it goes outward both ways, also over the floors it has
passed, and now a piece goes along only if at least half of it lies over or under what goes already. So it is the same house from its
cellar, its ground floor or its top floor. On the open floor only those rooms go that are picked; if others there belong to the house, the
panel says so: "The rest of this floor stays: pick it too to take it along." Painted boards without a room can't be picked, so there they go by the
same rule as on the other floors. Everything on a piece goes: walls, doors, furniture, lights, names, notes, roofs.

This was tried on the two buildings there are. The inn's upper floor and cellar lie wholly over and under its house. Of the temple's
tomb, 80% does. The temple's roof has no rooms at all: with rooms alone it would have stayed behind.

**What stays:** a piece that lies mostly elsewhere, such as a dungeon that runs on under the whole village, and all caves. Then the panel says so before
anything is moved: "Upper floor goes along. Cellar stays: most of it lies elsewhere." What is beyond a floor that stays, stays too.
A floor that can't be opened stays, and is named.

**Moving.** The other floors move by the same squares, and turn about the same point. Stairs that matched still match.

- If the house doesn't fit on one of the floors, or a layer it needs there is hidden or locked, nothing moves, and the message names layer and
  floor: "Walls is locked on Upper floor".
- Where the house lands, rooms give way, as today. If that happens on a floor out of sight, the message says so: "On Cellar it took the place of
  other rooms."
- Things on hidden or locked layers stay behind and are named, as today, with their floor.

**Delete** removes only what is on the open floor, for a GM who draws the upper floor anew must not lose the house beneath it. The message says
"Its other floors are still there" and has a button, **Delete them too**.

## 2. One Undo

A change on several floors is one step. Undo and Redo do it on all of them, whichever of the floors is open.

If something was done on one of the other floors since, that has to be undone first, or it would be lost: "First undo what you did
since on Upper floor", with a button that goes there. When a step gets too old to be kept on one floor, it goes on all of them, with those before it.
So no order of steps can put back half a house.

## 3. Copying and setting down

What is in the hand is the floor the GM copied from; of a saved house, its ground floor. It lands on the open floor, and the others above and
below it.

- **Floors that aren't there yet are added,** as "Floor above" and "Floor below" do, with the same names. A map without floors becomes the ground floor. The message
  says it: "Added Upper floor and Cellar." This is part of the step: Undo takes the added floors away again, too.
- On floors that are there, the house takes the place of what lies there, by the rules of section 1.
- What only the GM sees stays secret on every floor, and notes get the next free numbers on theirs.
- **Cut** takes the house off all its floors, so cutting and pasting is a move, also to another map of the project.

## 4. Saving a house

"Save to Library…" asks **Which floors: All 3 floors / Only this one** when the house has more than one that go along. The tick box says which is chosen
at first. A saved house is one tile with its ground floor as the picture and "12 × 6, 3 floors" under it.

**One comes ready-made:** the house of The Crossing Inn, with its upper floor and cellar, under Ready-made. It shows a new GM that this exists, and gives testers
something to try at once.

## 5. Sending a saved room

- **Save as file…** in the ⋯ menu of each of your rooms writes one file, *Crossing Inn.maproom*.
- **Add from file…**, at the bottom of the Saved tab, takes one or more of these files. Each room is then one of your own. Two with one name get numbers: "Crossing Inn 2".
- The file has every picture the room needs, the GM's own and those of packs, as a project file has. The friend needs no pack.
- A file that isn't a saved room, is damaged, or comes from a newer version is refused with the reason, and nothing is added. Of several files, the good ones are.
- When the file holds things only the GM sees, the message after saving it says so: "It holds your notes and secrets too."
- When someone picks a .maproom in "Open…" or "Import map…", the message says where it belongs.

## 6. Scatter areas

- **They are copied, cut, saved and moved** like everything else: click one to pick it, then drag it, as with a river. A box picks the areas that lie in it whole, and a room takes along those that lie in it whole.
- **The same trees stay in the same places** when an area is moved or copied, except for a few at the edge of the map.
- **Turned or mirrored,** the area keeps its shape and the trees are spread anew. A quarter turn of every tree would need a second way to spread them.
- What lands beyond the edge of the map is cut off, as with roads. An area alone stops at the edge.
- The message "Scatter areas can't be copied" goes. The one about roofs without their house stays.

## 7. Files and older versions

- **Projects:** nothing new, but for two fields of a scatter area: `at`, where a moved one's trees are counted from, and `look`, the id that a copied one's drawings are picked by. 0.14.0 opens them; there the trees of such an area stand in other places, and a copy shows other drawings of them. Saved there, both fields are gone, and the trees stay where 0.14.0 showed them.
- **A saved room with one floor** is the same file as today, and 0.14.0 reads it. With scatter areas in it, 0.14.0 leaves those out without a word (a saved wood alone "can't be read" there); the file stays whole.
- **A saved house with several floors** has the others in the same file. 0.14.0 shows it as "Made by a newer version" and leaves it alone.
- Rooms saved before this update work as they are, and can be sent.

## Approaches

**How floors move together**

1. **The app works out what goes along when it is needed (picked).** Nothing new is stored, it works for every house there is, and the panel
   says what will happen.
2. The GM ties rooms on different floors together by hand. Exact, but work for every house, and it is forgotten just when it matters.
3. A floor moves as a whole map. Simple, and wrong as soon as two houses stand on one map.

**Undo**

1. **One step shared by the floors (picked).** What the GM did as one thing comes back as one thing.
2. A step on each floor, as when the map's size is changed. Simpler to build, but after one Undo the house stands apart from its upper floor, and nothing says so.
3. One history for the whole project. Undo would jump between maps, for everyone, also for those who have no floors.

**The file to send**

1. **The room's own file with an ending of its own (picked).** It is complete already.
2. A project with one map in it. It would open in older versions, but as a map, and the friend would have to copy the house out of it.
3. A link through the website. No file to send, but it needs storage, rules against misuse and a way to delete, for something a chat does today.

## Checks

- **Fits after as before:** the inn and the temple moved, turned four times, mirrored twice, cut and pasted. Every floor is the same as at the start, and all stairs match at every step.
- **Undo:** random actions on all floors of a building, with Undo and Redo from any floor. At no point do its floors disagree about a shared step, and undoing everything gives the first state, also when old steps are dropped to save memory.
- **What goes along:** a village over one cellar, two houses that touch upstairs only, a tower with five floors, a terrace without rooms, floors of different sizes and with a moved corner, a floor that can't be opened.
- **Nothing half done:** a hidden or locked layer on each floor in turn, and no space on each in turn. The project is the same as before.
- **No leak:** secret doors, layers for the GM and notes stay out of the players' files after copying to added floors.
- **Setting down** on a map without floors, on an upper floor, in a cellar, on a map with other sizes; then Undo and Redo, save, open again.
- **Files:** a room with own art and pack art, added on a computer with neither; damaged files, a renamed zip, a file from a later version, very long and odd names.
- **Scatter:** the same trees after a move by whole and half squares; 100 × 100 squares with six areas move as smoothly as today's rivers.
- A map without floors or scatter behaves, looks and saves as in 0.14.0.
- **Speed:** a building of four floors at 100 × 100 squares moves within half a second of letting go.
- **By testers:** moving the inn and exporting its floors to Roll20; sending a house from Windows to a Mac and back.

The website's guide, features page and testers' checklist change with it, and three known limits go from the testers' page.

## Left to the builder

The exact wording, where the button for the other floor stands in the message, how a shared step is kept, whether a drag shows the other floors' outlines, and which of a floor's
open layers a house's things go on when it has several.
