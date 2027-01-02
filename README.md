# Cartogrim

An editor for painting battle maps for tabletop games, made to drop straight into Roll20. It runs in the browser, on
[the website](https://map-maker-site.pages.dev) for whoever logs in there, and as a desktop app.

Paint ground textures, place objects, draw walls, doors and windows, add lights, then export one
file that Roll20 can load with the image, grid size, walls and lights already set up.
The desktop app runs on Mac (macOS 11 or later) and Windows. Android is planned for later.

It ships with a hand-painted starter set: 12 ground textures, 5 everyday objects, 30 pieces of furniture, 26
outdoor props (bridges, tents, wagons, fences, trees and more), nine buildings and 19 dungeon and cave props, with a
few versions of some props (trees, rocks, rubble, mushrooms and more) so a scattered forest or cave doesn't repeat
itself. A new rug, bridge or jetty goes under everything else. Buildings, pillars
and rock columns block sight in Roll20.
You can add your own art packs too (see [Adding your own art](#adding-your-own-art)).
The starter art is AI-generated with Google Gemini and OpenArt and painted to one style; your own art packs work alongside it.

## Installing

The installers are built by GitHub Actions. They are not signed yet, so your computer will warn
you the first time you open the app.

1. On GitHub, open the **Actions** tab, then **Build installers** in the list on the left.
2. To make a fresh build, press **Run workflow** (pick the branch, then **Run workflow** again).
   It takes about 15–25 minutes.
3. Open the finished run. Under **Artifacts** at the bottom, download:
   - **map-maker-mac**: a `.dmg` that works on both Apple silicon and Intel Macs.
   - **map-maker-windows**: a setup `.exe`.
4. Unzip the download and install.

The installed app is still called **Map Maker**, the old name of Cartogrim: on Windows, an installer with a new name
would put a second app beside the old one. The `productName` in `tauri.conf.json` changes with the next desktop
version, together with a step that takes the old one away. The `identifier` never changes: maps, rooms and settings
are kept under it.

**First launch on a Mac:** double-clicking shows "can't be opened because Apple cannot check it".
Instead, right-click (or Control-click) **Map Maker** in Applications, choose **Open**, then
**Open** again. You only need to do this once. On newer macOS versions, if there's no Open
button, go to **System Settings → Privacy & Security**, scroll down, and press **Open Anyway**.

**First launch on Windows:** if SmartScreen says "Windows protected your PC", click
**More info**, then **Run anyway**.

To publish a version: first bump the version in `tauri.conf.json` and `package.json` and merge it to
`main`. Then on GitHub go to Releases, then Draft a new release, create a new tag
such as `vX.Y.Z`, and click Publish. The Mac and Windows installers are attached to the
release about 20 minutes later; the tester site serves them once both are there.
Apps from 0.2.2 on find the new version by themselves and offer to update: see [docs/updates.md](docs/updates.md).

## Making a map

Every shortcut named here is the first one: you can change it, and see the whole list, in
[Settings](#settings-and-shortcuts).

| Tool | Key | What it does |
|---|---|---|
| Select | V | Pick, move, turn (R / Shift+R), resize (`]` / `[`), mirror (F) and delete objects, walls, lights, doors, windows and openings; an outline shows what a click will take. Click a piece in the Library and then the map to place it, or drag it there; it shows under the pointer first, and can be turned and resized there. Double-click a floor, wall or roof to pick the whole room: the panel on the right changes its floor, roof and walls. Drag a room's wall to make the room larger or smaller (Alt moves only the wall). Alt-click takes what lies beneath. Drag a box over empty ground to pick everything inside it (Shift adds to what is picked, Esc drops the box). A box drawn inside a room picks the furniture and leaves the walls. A picked group moves, turns and mirrors together and keeps its arrangement. With a box around a whole house, drag any part of it to move it with its floor, furniture, lights and roof; an outline shows where it will land. R turns it a quarter, and F mirrors it |
| Paint | B | Paint the ground. Pick a texture on the left; a layer holds up to eight. **Squares** (the default) paints whole grid squares like RPG Maker: **Pencil** (size 1–3, Shift-click for a straight line), **Rectangle** (drag a box) or **Fill** (click an area of one texture). **Soft brush** paints with soft, blended edges. **Borders between textures** (on by default) gives a ragged edge with a soft shadow where squares of different textures meet; the texture lower in the list goes on top. It shows in the Roll20 export too. As in RPG Maker, squares that touch only at a corner don't join up: a one-square diagonal path of the texture underneath shows as a chain of blobs, so paint diagonal roads and rivers with a texture lower in the list |
| Walls | W | Click to add points on the grid's corners (Alt places them freely), Enter, double-click or a click on the first point to finish, Undo or Delete to take back the last point, Esc to cancel. To make a door, window, opening (a plain gap, for archways) or [secret door](#secrets), pick it on the right, then click a wall: it shows where it will go. Click any of them with **Wall** picked to close it |
| Rooms | O | Drag a box, or click the corners of a shape, to make a room: the floor is painted and walls go up around it. Rooms that touch share a wall: start beside another room or at its wall for that. A room started inside another one makes that one larger. Alt-drag erases room area. With a **Roof** chosen, a box drawn wholly inside finished rooms only roofs them. Room walls are normal walls: add doors with the Walls tool, and they export to Roll20. **Cave** digs natural caves instead: drag to dig, Alt-drag to fill rock back in, `[` and `]` change the brush. A stone edge is drawn around the cave, and it blocks sight in Roll20. **Rock around caves** covers the rest of the map with solid rock if you choose **Fill the map**. Caves stop at room walls: join them with a door or an opening. |
| Scatter | T | Paint an area and it fills with objects (Forest, Pine woods, Dead wood, Rocky ground, Scrub, Rubble, Cave growth, or your own pick of objects, built-in or added). Click an area to select it, then change its density, sizes or objects, or Reshuffle. Drag to grow it; Alt-drag cuts clearings and roads. With Select an area is picked, dragged, turned and copied like anything else. Moved or copied, its trees stay the same ones; turned or mirrored, they are spread anew. **Break apart** turns it into ordinary objects you can move one by one. They keep clear of walls and show in the Roll20 export. |
| Paths | P | Click to add bend points, then Enter or double-click to finish: you get a smooth, textured road, trail, river or stream with natural edges. Pick a style (Dirt road, Cobblestone road, Trail, River, Stream) or set the texture, width, edges and darker banks yourself; any added ground texture works. Drag a point to move it, drag from the line to add one, Alt-click a point to remove it. With Select you can click a path and move it whole. Scattered objects keep off paths, and paths show in the Roll20 export. |
| Lights | L | Click to add a Torch, Candle, Campfire or Moonlight, or set the radius, colour and strength yourself; drag to move it |
| Text | N | Click the map and type a [name](#names-and-notes) for a room or a place, or choose **Note** and write down what only you should know. Click one to change it, drag it to move it |

Other keys: G toggles the grid (the **Grid** button). Undo is Cmd+Z on Mac (Ctrl+Z on Windows); redo is
Cmd+Shift+Z or Cmd+Y. Cmd+C, Cmd+X and Cmd+V copy, cut and paste objects, walls, paths, lights, scatter areas, names and notes, also from one
map of a project to another; Cmd+D duplicates them. Cmd+A picks what a box around the whole map would. They are in the **Edit** menu too. Delete and the keys that turn, mirror and
resize act on what is picked in every tool, except that `[` and `]` change the brush in Paint, Scatter and Cave.
Drag a box around a whole room or house and the copy brings its floor and roof as well: an outline shows where it
will go, R or F turns or mirrors it, a click sets it down, and Esc cancels. Export is Cmd+E. Scroll to zoom, or use
Cmd+= and Cmd+−, Cmd+0 for the whole map and Cmd+1 for its actual size; the zoom number at the bottom has them too. Middle-drag or Space-drag to pan.

## Projects and maps

The app opens on a start screen: press **New project**, **Open project…**, or pick a project from
the **Recent** list. A project holds several maps (say, every map for one adventure) and saves as
one `.mapproject` file. The file keeps any of your own art its maps use, each image once, so it
opens on another computer even without your art folders.

The **Maps** list at the top left shows the project's maps. Click a map to open it; each map keeps
its own undo history and view while the project is open. **New map** and **Import map…** add a map
at the end. Click the project's name above the list to rename the project. The **⋯** button on a
map (or right-clicking it) offers Rename, Duplicate, Move up, Move down, Export as .battlemap… and
Delete. A project always keeps at least one map.

`.battlemap` is the single-map file older versions of the app made. **Open** still opens one, as a
new project with that one map. **Import map…** adds a `.battlemap` to the open project, and
**Export as .battlemap…** saves one map as a `.battlemap` for anyone still on an older version.

**Projects** in the toolbar closes the project and goes back to the start screen. Before a project
with unsaved changes closes, the app offers to save it. It also saves a recovery copy every minute (or
every 5 or 10, see [Settings](#settings-and-shortcuts)), and offers to restore your work if it closed unexpectedly.

| Keys (Ctrl on Windows) | What they do |
|---|---|
| Cmd+Shift+N | New project |
| Cmd+N | New map in this project |
| Cmd+O | Open a project (or a `.battlemap`) |
| Cmd+S | Save |
| Cmd+Shift+S | Save as… |

Maps can be from 1 × 1 up to 100 × 100 squares. **Edit → Map size…** changes the size of a map you already have:
pick which side or corner stays where it is, and the window shows what would be cut off before anything changes.

### In the browser

On the website the app opens on **My maps** in place of the start screen. Projects are in the GM's account and save
themselves about ten seconds after a change. What the account hasn't got yet is kept in the browser, and a save never
replaces a newer one from another window: it asks, and can keep both. Pictures go up once each, and those of art packs not
at all. Saved rooms and settings are in the account too.

Everything for this is in `src/account/`; the desktop app uses none of it. `npx vite build --base /editor/<version>/` makes
that version, and the website's repository does it with the commits named in its `content/editor.json`: see The editor in
its README for putting a new one online. The website's own tests go through the real editor with real accounts.

## Settings and shortcuts

**File → Settings…** (Cmd+, / Ctrl+,) opens the Settings window. The start screen has a link to it too. Every change
applies at once and is remembered on your computer; nothing of it goes into your projects.

- **General:** theme, bigger text, whether the map uses all your screen's detail, how often a recovery copy is
  saved, and whether to look for updates at start.
- **Editing:** whether the grid shows at start, whether things snap to it (Alt always does the opposite), and the
  speed and direction of the zoom wheel.
- **Export:** what the export window starts with.
- **Shortcuts** (also under **File → Keyboard shortcuts…**, or press `?`): every shortcut, with a search box. Press
  **Change** beside one, then the keys you want. If another action has them, the app offers to swap the two. **Reset**
  brings back the first keys. Copy, cut, paste, Esc and Enter always stay the same.

## Help

The **Help** menu opens the website in your browser: the guide, what each version added, and a page to report something.
The report page gets the app's version and your system filled in; you can change both, and nothing else is sent along.

## Putting a map into Roll20

Press **Export for Roll20** (Cmd+E / Ctrl+E) and choose one of these:

- **Roll20 map file (.uvtt)**: the image plus the grid size, walls, doors, windows and lights.
  In your Roll20 game, open the **Page Menu** and upload the file as a **Universal VTT** file.
- **Image only**: just the picture, as PNG or WebP. Upload it to Roll20, put it on the map
  layer, and set the page size to the number of squares the app tells you.

**Pixels per square:** 70 is Roll20's own grid size and keeps files small. Pick 140 or 175 for
sharper maps. The export window shows the image size, and warns you before you make a file
bigger than a free Roll20 account can upload (20 MB). If that happens it offers to switch to
WebP or 70 pixels per square. Very large maps at high detail are blocked, and the window offers a
size that fits.

A map loaded into Roll20 this way lines up with its grid (checked by the owner on 2026-12-24). If your account
doesn't offer the Universal VTT upload, the image-only export works on any account. `samples/README.md` has two small
test files and what to look for.

## Secrets

One map can hold what the players see and what only the GM knows.

- **Secret doors:** with the Walls tool, pick **Secret door** and click a wall. You see it with a violet frame and an
  **S**; the players' map shows plain wall there.
- **Things only the GM sees:** pick a trap, or anything else that lies on an object layer, and press **Only for the
  GM**. It moves to a layer called "GM only". **Show to players** brings it back. Any object layer can be made one
  like that in its **⋯** menu.

A copy of something secret stays secret, also on another map and in a room you save to the Library.

With secrets on the map, the export window says what it keeps from the players. The Roll20 map file leaves all of it out:

- Secret doors come in as **Solid wall**, each a piece of its own: when the players find one, delete that piece on the
  Dynamic Lighting layer. Or choose **Roll20 door**: then turn on Secret for each one in Roll20 before players come to
  the page, or they can see it.
- [Notes](#names-and-notes) are left out whole: number, title and text.
- **Also save the GM's picture** makes a second file, "<map> (GM only)": the secrets and the notes' numbers alone on a see-through
  background. Put it on Roll20's GM Info Overlay layer and size it to fill the page.

**Image only** asks who the picture is for: **Players** leaves the secrets out, **GM** shows everything.

Versions before 0.11.0 open such a map too, with plain wall at a secret door and the GM's layer hidden. If they save
it, the secret doors are gone. A room saved with a trap in it shows the trap there.

## Names and notes

- **Names** are letters on the map for everyone, such as "The Miller's Rest". Five kinds of letters, any size, colour
  and angle; the next name looks like the last one. Players see them in the Roll20 picture.
- **Notes** are for the GM alone: a number on the map with a title and a text. The panel lists the map's notes, and a
  click on one goes there. A new or copied note gets the next number; the others keep theirs.

Both are picked, dragged, copied and deleted like objects, and go along with a house that is moved or turned: their
letters stay upright. **Names** and **Notes** have a row each on top of the Layers panel, to hide or lock them all.

**Copy notes**, under the list and after an export, copies all of them as headings with their text. Make a handout in
Roll20 and paste them into its GM Notes: only the GM sees them there.

A project you give to someone has your notes in it. Versions before 0.12.0 open such a map and keep its names
and notes, but don't show them, and leave them where they were when a house is moved.

## Upstairs and cellars

A house can have floors: maps of the project that lie exactly over one another.

- **Edit → Floor above** or **Floor below** adds one beside the open floor. Above, it has the outer walls and windows of the houses and
  floorboards, or only those of the house whose rooms are picked. Below, it is solid rock to draw rooms and caves into.
- The **Floors** list in the map's corner, Page Up and Page Down go from one to the other; the view stays where it is.
- Around an upper floor, and in a gap erased in its boards, the floor beneath shows, darker, as it is now. It is part of the picture for
  Roll20, but secrets, notes and names of that floor never are. **Around it → Own ground** in the panel gives a floor its own ground instead.
- Thin dashed lines show the next floor's walls, doors and stairs while you draw. **View** turns them off, and no file has them.
- Pick stairs or a trapdoor, and the panel says where they lead. **Put stairs there** sets down the other end on the next floor.

**Export for Roll20** asks **Which floors** and for one folder, and writes a file for each floor. Make a page for each in Roll20; squares lie
the same on all of them, so a token copied to another page stands where it should. **Map size** changes all floors together unless
**Only this floor** is ticked.

**Moving a house with its floors.** Pick all its rooms, and the panel says which floors go along. With **All its floors** ticked they move, turn,
copy and paste together, and one Undo brings all of them back. Where a floor is missing on the other map, it is added. What lies mostly
elsewhere, such as a cellar under a whole village, stays, and the panel says so. **Delete** takes the open floor only, and offers the others.

Versions before 0.13.0 open the floors as separate maps, with dark stone where the floor beneath would show, and keep them together.

## Saved rooms

**Save to Library** in the panel keeps the picked rooms, with floor, roof and furniture, in the Library's **Saved** tab on this computer. For
a house with floors it asks whether to save all of them or only this one. The ready-made rooms stand below your own; The Crossing Inn has
three floors.

**Save as file…** in a saved room's **⋯** menu writes one `.maproom` file for a friend, with every picture the room needs. **Add from file…**
at the bottom of the tab takes one or more of them. The file has the room's notes and secrets in it too.

Versions before 0.15.0 show a saved house with several floors as "Made by a newer version" and leave it alone.

## Adding your own art

1. In the panel on the left, press **Add art folder…** and pick a folder of images
   (PNG, WebP or JPEG). Folders inside it are included too.
2. Say whether the images are **Objects** (props, furniture, trees) or **Ground textures**
   (tileable images to paint with).
3. Enter the art's **pixels per square**. Most battle-map art packs use 256 or 300; check the
   pack's readme. This is what makes a 1-square crate come out 1 square big.

Images that can't be read, or that are larger than 8192 pixels on a side, are skipped, and the
app tells you how many. The app remembers your art folders and loads them again each time it
starts; if one was moved or renamed, it tells you so you can add it again.

## For developers

Needs Node.js 22. For the desktop app you also need Rust and
[Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```bash
npm install
npm run dev          # the editor in a browser, at http://localhost:5173
npm run tauri dev    # the desktop app
npm run tauri build  # build an installer for this computer
```

In the browser there's no Recent list, and Save and Save as… both download the `.mapproject`.

Checks:

```bash
npm run typecheck
npm test             # unit tests (Vitest)
npm run test:e2e     # browser tests (Playwright, headless Chromium)
```

On GitHub, every push gets the quick check (types, unit tests, a build). The browser tests run on
`main`, for a pull request, and when you ask for them: **Actions → CI → Run workflow**, then choose
the branch. Do that before you merge it.

The speed checks in `tests/e2e/perf.spec.ts` run with software WebGL in headless Chromium. To
check the real target of 16 ms per brush move on a machine with a GPU, run
`PERF_BUDGET_MS=16 npm run test:e2e -- perf`.

Project layout:

- `src/model`: the map document, undoable commands and history
- `src/render`: PixiJS (WebGL) layers for the ground, objects, walls, lights and grid
- `src/editor`: tools and keyboard shortcuts (`keymap.ts` lists every action and its first keys)
- `src/settings`: what the app remembers for the person using it
- `src/export`: the Universal VTT and image exports, and Roll20 size limits
- `src/project`: `.mapproject` and `.battlemap` files, the open project, recent projects and autosave
- `src/assets`: the starter art (`src/assets/starter`, with its manifest) and the art library
- `src/platform`: file access, both in the browser and in the desktop app
- `src-tauri`: the desktop shell
- `docs/specs` and `docs/superpowers/plans`: the design and the implementation plan
