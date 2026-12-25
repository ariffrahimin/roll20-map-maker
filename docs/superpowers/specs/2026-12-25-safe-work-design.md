# Safe work (0.7.1) design

## Why

A thorough check of 0.7.0 found ways to lose work and three ways a map comes out wrong in Roll20. Testers use the app for real games now, so these go before anything new. 0.7.1 adds no features.

## What a GM gets

### Work is not lost

1. **Undo never damages a map.** Reshaping a wall, putting a door in it and undoing twice gives the first wall back. A file already damaged this way opens again: its wall comes back as plain wall where the door's place is unknown.
2. **Ctrl+S (Cmd+S) saves wherever the cursor is:** after a slider, a list or a tick box, and while typing in a box. What was typed is taken first. The other File keys do the same. Plain letters still type in a text box, and Ctrl+Z, C, X, V and A there still belong to the text.
3. **Drawing is kept.** Save, Export, changing tool, changing map and Map size finish the wall being drawn, as they already do for roads. A room outline is not a room yet, so Save and Export leave it on the screen to go on with. Esc still throws both away.
4. **Delete or Ctrl+X during a drag** ends the drag first, so Undo brings the thing back and one more Undo takes it home.
5. **Closing asks properly.** Close project, New project, Open and closing the window offer Save, Don't save and Cancel. If the save fails or is cancelled, nothing closes.
6. **A save that fails half-way leaves the old file whole.** The new file is written beside it and takes its place only when complete. The recovery copy and exports are written the same way.
7. **Cmd+Q on a Mac asks**, as the close button does.
8. **Right-click never offers Refresh.** The browser's own menu shows only in text boxes. A file dropped on the window does nothing, instead of possibly opening in place of the app.
9. **A file that can't be used changes nothing.** The open map stays, and Import map adds nothing.
10. **Map Maker opens once.** Starting it again brings the open window to the front.

### Right in Roll20

11. **Buildings block sight where they are painted**, not up to a square outside.
12. **A door or window works where walls lie on top of each other:** the file cuts every wall under it. Maps made earlier are right on their next export.
13. **Big maps export with their picture**, whatever its size, and the size warning tells the truth. A picture that can't be made is an error, never "Export complete".

### Quick fixes

14. **Paint asks for a texture** when none is chosen, and shows the Textures list. It never paints white.
15. **A roof goes on a finished house.** With a roof chosen, a box drawn wholly over finished rooms gives them the roof and changes nothing else.
16. **A selected house stays whole** when a room is drawn elsewhere.

## Not in this update

- Everything about easier controls (0.8.0), including picking doors and lights, neighbouring rooms merging, fit map, and how dragging and hints look.
- Smaller findings: pictures changing size after an import, wrong pixels per square, failed recovery copies without a word, Discard on the start screen, files changed elsewhere, memory and speed. They stay in the audit's list.
- White squares already in a map stay until painted over.
- Quitting from the Mac Dock, or by logging out, still doesn't ask: it goes past the app. The recovery copy covers it.
- Mac and Windows behaviour can't be tried here. Points 6, 7, 8 and 10 need a tester on each system.

## Approaches

- **Safe saving.** (a) A small command of our own in the desktop part, which writes beside the file and renames; (b) the file plugin's own write and rename. The plugin only lets the app touch the file the GM picked, so it can't write a second one beside it. **(a).**
- **One open copy.** (a) Tauri's own single-instance plugin; (b) a recovery file for each window. (b) also needs a way to tell living windows from dead ones and to offer several copies. **(a)**, one new dependency. It lets go when the app restarts, so the update still works.
- **Doors on doubled walls.** (a) Cut at export; (b) change every wall when the door is placed. (a) also mends old maps, and moving the door later stays right. **(a).**
- **Roof on a finished house.** (a) Only when the whole box lies on rooms; (b) a separate roof tool. (b) belongs to 0.8.0. **(a).** Joining rooms by a box across their wall then needs Roof set to None; the panel's hint says so.
- **Quit on a Mac.** The menu's own Quit ends the app without asking anyone. It is replaced by an item that closes the window, which asks.

## Rules

- The file format stays version 2; files go both ways between 0.7.0 and 0.7.1.
- Every fix starts with a test that fails.
