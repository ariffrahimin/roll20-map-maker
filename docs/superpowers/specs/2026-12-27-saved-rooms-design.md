# Saved rooms (0.9.0): design

Date: 2026-12-27. Status: approved by the owner on 2026-12-27. The owner chose on 2026-12-27 that the update comes with
about ten **ready-made rooms**, so that nobody starts with an empty tab.

## Intent

A GM furnishes the same tavern bar and the same guard post for every adventure. Copy takes a whole room, but the copy is
gone when another project is opened or the app is closed. A finished room should be kept, and be there on every map.

Success: a GM saves a furnished room in one project, closes Map Maker, opens another project, and has the room on that map
in two clicks, with its walls, doors, floor, furniture, lights, roof and own pictures. A new GM finds ten rooms to use on
the first day.

Not a goal: new art, new tools on the tool rail, sharing rooms with other GMs.

![A mock-up of the Saved tab, with a room picked on the map](img/2026-12-27-saved-rooms.webp)

## What the GM gets

### 1. Saving

- **"Save to Library…"** is a button on the right when a room or several things are picked, near the top under the size. It is also in the
  Edit menu, for everything that Copy can take, a single thing too.
- A small window asks for the name. It suggests "Room" or "Group", with a number when that name is taken. Enter saves.
- It saves what Copy takes: whole rooms with floor, walls, doors, windows and roof, and objects, walls, roads, rivers and
  lights. **Scatter areas and caves can't be saved**, as they can't be copied. When some were picked, the message says so.
- After saving, a message says "Tavern bar is saved in the Library", with a **Show** button that opens the Saved tab.
- Saving is not a change to the map: there is nothing to undo, and the project doesn't become unsaved.

### 2. The Saved tab

- The Library has three tabs: Objects, Textures, **Saved**. Saved has two parts: **Your rooms**, newest first, and
  **Ready-made**.
- Two pictures to a row. Each shows the room from above **without its roof**, its name and its size in squares.
- With none of their own yet, "Your rooms" says how to get one: "Pick a room on the map, then Save to Library."
- Search finds names, and for the ready-made rooms a few other words too, such as "inn" for the tavern bar and "jail" for the
  cells. The other tabs say "2 in Saved" when only this one has results, and the other way round.
- **Rename and Delete** are in a small menu on each of the GM's own rooms: the three dots, or a right-click. Delete asks first
  and says that maps which use the room keep it. Ready-made rooms have no menu.

### 3. Placing

- A click on a picture takes the room in the hand. A click on the map sets it down. Dragging the picture onto the map does both.
- In the hand it shows as a faint picture at its real size, with the outline of its walls. Paste shows the outline only.
- R, Shift+R and F turn and mirror it. Esc, or another click on the picture, puts it away.
- **Shift-click** sets it down and keeps it in the hand. Pasted rooms get this too.
- Everything else is as with Paste: the room takes the place of the floor and rooms under it, things go on the layers used
  last, what is set down is picked, and it is one undo step. A locked layer, a room larger than the map, or a floor
  layer without a free place for its textures gives the same message as today.
- What is on the map is a copy. Renaming or deleting the saved room changes no map, and changing the map changes no saved room.

### 4. Ready-made rooms

Built from art that is in the app already, in the way the finished maps are. All have at least one door and one light, and can be
changed like any other room. Sizes may move by a square while building.

| Room | Squares | In it |
|---|---|---|
| Tavern bar | 8 × 6 | bar counter, kegs, tables, stools, hearth |
| Bedroom | 6 × 5 | double bed, wardrobe, desk, rug |
| Kitchen | 6 × 5 | stove, counters, cauldron, larder shelf |
| Study | 5 × 5 | desk, armchair, bookshelves, round rug |
| Guard post | 6 × 5 | weapon racks, bunks, table, chest |
| Chapel | 7 × 10 | altar, benches, carpet, pillars, banners |
| Cells | 9 × 6 | three cells with doors, bedrolls, bones, a table and stool for the guard |
| Crypt | 7 × 7 | sarcophagi, pillars, braziers, cobwebs |
| Stable | 8 × 6 | stalls made of fences, hay, cart |
| Campsite | about 8 × 7 | tents, bedrolls, campfire, logs; no walls and no floor |

The owner sees pictures of all ten before the release.

### 5. The GM's own art

Pictures from the GM's own art folders are saved inside the room. Setting the room down brings them into the project, also when the art
folder has been moved or belongs to another project. A picture that can't be read is left out, with a message.

## When things go wrong

- **Saving fails** (disk full, no permission): a message says why, and nothing shows in the tab.
- **A damaged file** shows as "Can't be read" with its name if there is one, and can only be deleted. The others work as usual. A
  room from a newer version says so and is left alone.
- **Updating** Map Maker keeps the rooms. They live on this computer only: the change log says so, as uninstalling can remove them.
- 0.8.1 ignores them. Map and project files stay as they are, and go both ways between 0.8.1 and 0.9.0.

## Not in this update

- Sending a room to another GM as a file, or a shared folder of rooms. A good next step if testers ask.
- Folders or groups for saved rooms, and changing a saved room in place: set it down, change it, save it again.
- Saving scatter areas and caves.
- Whole ready-made houses with several rooms.

## Approaches

- **What a saved room is.** (a) A very small map in the file format that is there already; (b) a format of its own; (c) one file with
  all rooms. With (a) the checks for damaged files, the GM's own pictures and later versions of the format all work without new code, and
  the ready-made rooms can be made with the same builder as the finished maps. (b) does the same work twice. With (c) one fault
  loses everything. **(a), one file per room.**
- **Where they show.** (a) A third tab in the Library; (b) a group among the objects; (c) a window of its own. In (b) rooms get
  lost between 89 objects and their pictures are too small; (c) is a click further and covers the map. **(a).**
- **The pictures.** (a) Drawn once when saving, and kept in the room's file; (b) drawn each time the tab opens. (b) gets slower with every
  room. **(a).** Those of the ready-made rooms ship with the app, like those of the finished maps.
- **Where the files are.** (a) The app's own folder; (b) a folder the GM chooses. (b) makes a backup easier but asks a question before the
  first save. **(a).**

## Rules

- No new art, no credits, and no new dependencies.
- With 100 saved rooms the Saved tab opens within 100 ms, and starting the app takes no longer than today.
- What is set down is the same as what was saved: walls, doors, floor, roof, lights, order and sizes, turned four ways and mirrored.
- Every ready-made room is checked by a test: it fits its size, has a door and a light where it has walls, uses only art in the app, and can be
  set down on an empty map.
- Nothing is cut off at 1024 × 700, in both looks and with Large text. The three tabs fit in one row.
- Every action works with the keyboard as the other tabs do, and screen readers hear a room's name and size.
