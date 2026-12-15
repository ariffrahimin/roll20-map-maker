# Projects: a start screen and several maps per file

Status: for the owner's review, 2026-12-15 (owner's questions answered).

## Intent

Today Map Maker opens straight into one map, and New / Open / Save work on one `.battlemap` file
per map. The owner wants it to behave like a desktop editor (Photoshop, Godot): the app opens on a
**start screen**, you create or open a **project**, a project holds **several maps**, and the project
is saved as **one file** you can come back to or hand to someone else.

Why (the owner's words, and my reading): "u can save the project in a format to continue or share
with others." My reading, which the owner did not correct: this is for campaign prep — a tavern, a
forest road and two dungeon levels kept together as one adventure, and passed whole to a co-GM.

## Goals

- A start screen on launch: New project, Open project…, and a list of recent projects.
- A project holds one or more maps. The owner can add, rename, duplicate, delete and switch maps.
- The whole project saves to **one file** (owner's choice) that carries every map and every
  imported image any map uses, so a friend who opens it sees exactly what the owner sees.
- Old `.battlemap` files still open, a single map can still be shared as a `.battlemap`, and a
  shared `.battlemap` can be brought into an open project with **Import map…** (owner's choice).
- Nothing the app does today gets worse: autosave, crash restore, "unsaved changes" prompts, export.

## Non-goals

- Several projects open at once (one window, one project).
- Sharing art folders as such: only images a map uses travel in the file (as today).
- Cloud sync, collaboration, versioning, merging two people's edits.
- Exporting all maps to Roll20 in one go (export stays per map).
- Map folders, tags or thumbnails inside the Maps list.

## Anti-goals (would make it a failure even if it works)

- Losing work: switching maps, closing the project, or a crash must never drop unsaved changes
  without the same warning the app gives today.
- A friend opening a shared project and getting magenta squares because art was left out.
- Breaking existing `.battlemap` files the owner and testers already have.

## Approaches considered

1. **One project file** (chosen by the owner): a zip like today's `.battlemap`, holding several
   maps and one shared image store. Easy to send (one attachment); the whole file is rewritten on
   each save; a big project can pass Discord's 10 MB free upload limit.
2. **A project folder** (like Godot): one file per map plus an art folder. Faster saves, but to share
   it the owner zips it by hand, and a half-copied folder is easy to make.
3. **Keep one map per file and add a start screen only**: least work, but does not give "several
   maps in a project", which is the point.

## What the owner sees

### Start screen

Shown when the app opens, and after **Close project**.

```
 MAP MAKER
 [ New project ]  [ Open project… ]

 Recent
  Curse of the Crossing   · 4 maps · edited today
  One-shot: Goblin Cave   · 1 map  · edited 3 days ago
```

- **New project** asks for a project name, then for the first map (the existing New map dialog:
  name, width, height), and opens the editor. The project is not on disk until the first Save.
- **Open project…** opens a `.mapproject` or an old `.battlemap` (see Old files).
- **Recent** lists up to 10 projects the app opened or saved, newest first, with map count and
  last-edited date. Clicking one opens it. A recent file that has been moved or deleted shows as
  unavailable with a way to remove it from the list. Recent projects need a file path, so the
  browser test build shows no recent list.
- If the app closed with unsaved changes last time, the start screen offers **Restore** for that
  project (replacing today's "Restore unsaved map?" prompt) before anything else.

### Inside a project

- A **Maps** list sits at the top of the left panel, above the art panel, showing each map's name;
  the open map is highlighted. Click a map to switch to it.
- Map actions (buttons and a right-click menu): **New map** (existing dialog), **Import map…**
  (see Old files), **Rename**,
  **Duplicate**, **Delete** (asks to confirm; the last map cannot be deleted), and **Move up/down**
  to reorder.
- **Undo history is per map**: switching maps keeps each map's undo steps, and undo never crosses
  maps. Renaming, adding, duplicating, deleting and reordering maps are project changes, not undo
  steps; Delete asks first because it cannot be undone.
- The window title shows `Project name — Map name` and a dot when anything in the project is
  unsaved.
- **Export to Roll20** exports the open map, as today.

### Menus and shortcuts

| Action | Shortcut | What it does |
|---|---|---|
| New project | Ctrl/Cmd+Shift+N | Back to a new project (asks about unsaved changes first) |
| Open project… | Ctrl/Cmd+O | As today, but opens a project |
| Save | Ctrl/Cmd+S | Saves the whole project; to its file if it has one, otherwise asks where |
| Save as… | Ctrl/Cmd+Shift+S | Asks where, then saves the project there |
| Close project | — | Back to the start screen (asks about unsaved changes first) |
| New map | Ctrl/Cmd+N | Adds a map to this project |
| Import map… | — | Adds a `.battlemap` to this project as a new map |
| Export map as .battlemap… | — | Saves the open map alone, for sharing one map |

Today Save always asks where to save. With projects, Save writes to the project's own file once it
has one; Save as… is how to pick a new place.

## The project file

- Extension **`.mapproject`**, a zip, made by the same code style as today's `.battlemap`.
- `project.json`: format version, project name, and the ordered list of maps (each with an id and
  name).
- One folder per map holding exactly what a `.battlemap` holds today for that map (its `map.json`,
  ground weights, rooms, scatter masks), so loading a map reuses today's checks.
- One shared `assets/` store for imported images used by any map, each stored once even if several
  maps use it, with today's `assets/index.json` metadata.
- The project's name is stored inside the file and is separate from the file name. It can be
  changed with **Rename project** (on the project name above the Maps list). The title bar shows
  the project name; the Recent list shows the project name with the file name under it.
- Opening a file that is damaged, or made by a newer version, gives the same kind of clear message
  as today and opens nothing. One damaged map inside an otherwise good project: the owner is told
  which map could not be read, and the rest opens. The damaged map stays in the Maps list, marked
  "can't be opened", keeps its original data untouched and is written back unchanged on every
  save, so nothing is lost; it can be deleted (with a confirm) but not opened, edited or
  duplicated (my call).
- Missing images get today's "Some images are missing" message, listing them once for the project
  when it opens, and for a map brought in by Import map….
- Only images that some map in the project uses are written on save, so deleting the last map
  that used an image drops it from the file.

## Old files

- Opening a `.battlemap` makes a new, unsaved project named after that map with that one map in it.
  The first Save asks where to save it as a `.mapproject`; the `.battlemap` is not changed.
- **Export map as .battlemap…** writes the open map in today's format, unchanged, so older copies of
  the app and testers who have not updated can still open a shared map.
- **Import map…** (owner's choice) picks a `.battlemap` and adds it to the open project as a new map
  at the end of the Maps list, named after the map inside the file, and switches to it. Its images
  join the project's image store (an image already in the project is kept once). Importing is a
  project change (marks the project unsaved), not an undo step. A damaged or too-new file gives
  today's message and changes nothing; missing images give today's message for that map.

## Autosave and closing

- Autosave keeps the **whole project** (all maps), once a minute while anything is unsaved, as today.
  After a crash, the start screen offers to restore it. Only the most recent project is kept, as
  today. A restored project keeps its file path but comes back marked unsaved, so the owner sees it
  needs saving; declining Restore discards the snapshot, as today (my calls).
- "Unsaved changes" covers the whole project: any map edited, or a map added, renamed, duplicated,
  deleted or reordered since the last save. Closing the window, Close project, New project and Open
  project all ask first, as today.

## Constraints

- Same stack and boundaries as the rest of the app: Tauri 2, TypeScript, PixiJS 8; only
  `src/platform` touches the operating system. Save-to-the-same-file, recent files and "open this
  path" need small additions to the platform interface on desktop.
- The browser build is a test harness, not a product: there, Save and Save as… both download a
  `.mapproject`, and there is no recent list (my call).
- Memory: each open map keeps its own textures and undo steps. Undo memory is capped for the whole
  project at today's single-map cap (256 MB), dropping the oldest steps of the maps not in use first
  (my call). Maps not on screen may release their render caches and rebuild on switch.
- The 377 unit and 118 browser tests stay green; new behaviour gets tests the same way.

## Left to the builder

- Exact look of the start screen and Maps list, within the app's existing style.
- Where the recent list and the restore snapshot are stored in app data, and their exact format.
- How the project-level dirty state is combined with each map's undo history.
- Whether duplicate map names are allowed (my suggestion: allowed, "Copy of …" for duplicates).

## Owner's decisions

- One project file (not a folder).
- The start screen, Maps list and file behaviour as described above.
- **Import map…** brings a `.battlemap` into an open project.

## Calls I made (for the owner to check)

- Extension `.mapproject`; one window, one project.
- Recent list of 10; no recent list in the browser build.
- Map add/rename/delete/reorder are not undo steps; Delete asks first.
- Undo memory shared across the project at today's cap.
- A damaged map inside a project is kept and written back unchanged, never silently dropped.
- The project name lives in the file and can be renamed; it is separate from the file name.
- A restored autosave keeps its file path but opens marked unsaved.
- The browser build only downloads on save.
- `Ctrl/Cmd+N` becomes New map; New project moves to `Ctrl/Cmd+Shift+N`.
