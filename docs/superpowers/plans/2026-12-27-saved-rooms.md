# Saved rooms (0.9.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GM saves a furnished room under a name and sets it down on any map in any project in two clicks, and finds ten ready-made rooms on the first day, as version 0.9.0.

**Architecture:** A saved room is a very small map in the `.battlemap` format that is there already, with two extra files in it (`room.json`, `room.webp`), one file per room in the app's own folder. Copy's `Clip` is the bridge both ways: saving pastes a clip into an empty map, and placing copies everything in that map and hands it to the way Paste already works. Ready-made rooms are built in code with `MapBuilder` and take the same road.

**Tech Stack:** TypeScript, PixiJS 8, Vite, Vitest, Playwright 1.63, Tauri 2 (Rust for two small file commands).

**Spec:** `docs/superpowers/specs/2026-12-27-saved-rooms-design.md`

**Tried out on 2026-12-27:** all 28 rooms of the finished maps, put into a small map with `pasteAt`, saved, loaded and copied again, came back the same (positions to a millionth of a square), at about 2 KB each.

## Global Constraints

- Work on branch `saved-rooms` (app) and `changelog-0.9.0` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No session model names anywhere else.
- No new dependency, no new art, no OpenArt or Gemini calls. No `structuredClone` in `src/`.
- Map and project files stay as they are (format 2) and go both ways between 0.8.1 and 0.9.0. 0.8.1 ignores the room files.
- Only `src/platform` touches Tauri or the browser's storage.
- Saving a room is no undo step and leaves the project saved. Setting one down is one undo step.
- Words are the spec's: "Save to Library…", "Saved", "Your rooms", "Ready-made", "Pick a room on the map, then Save to Library.", "Can't be read". Sizes read "8 × 6".
- Every key named in a tip or a help line comes from `app.keys`.
- With 100 saved rooms the Saved tab opens within 100 ms. Starting the app takes no longer than in 0.8.1: rooms are read after the start, never before it. Timing limits are enforced locally only, as today.
- At 1024 × 700, in both looks and with Large text, nothing is cut off, and the three tabs fit in one row.
- Each test is seen failing for the right reason before its fix. An old test that states what the spec changes is changed to the spec, and the commit says so. Playwright: `--trace off`, one run at a time, perf alone.

## Review Focus

1. A room is picked in the tab, then another room, another tool, Esc or another map before its file has been read: only the last wish counts, and nothing lands on the wrong map. (Task 5)
2. The room in the hand is deleted or renamed in the tab: deleting puts it away, renaming doesn't. (Task 6)
3. Names with only spaces, 200 letters, `<b>`, slashes or emoji, and two rooms of one name: each is kept as typed (cut at 60 letters, blank keeps the suggestion), shown as plain text, and both rooms stay. (Tasks 3 and 7)
4. A room whose floor has eight textures, a room with only two walls left, a road that runs off the map with a house on it, and a selection as large as a 100 × 100 map: all are saved whole. (Task 2)
5. Save pressed while a stroke or a drag is still going on, or twice in a row: the room is what the map shows, and there is one window. (Task 7)

**Order.** Tasks 1, 2 and 4 don't touch each other's files and can go first in any order. Task 3 needs 1 and 2. Task 5 needs 2, 3 and 4. Task 6 needs 3 and 5, Task 7 needs 3, 4 and 6. Task 8 needs 2 and 4, and 6 for the tab. Task 9 comes last.

---

### Task 1: List and delete the app's own files

**Files:**
- Modify: `src/platform/types.ts`, `src/platform/tauri.ts`, `src/platform/web.ts`, `src-tauri/src/lib.rs`, `src-tauri/src/safe_write.rs`, and the fake platforms in `tests/unit/` that are typed as a whole `Platform`
- Test: `tests/unit/platform/tauri.test.ts`, Rust tests in `safe_write.rs`, `tests/e2e/savedRooms.spec.ts` (new; the browser's storage)

**Interfaces:**
- Produces, on `Platform`:

```ts
/** Names of the app's own files that start with `prefix`, in no order. */
appDataList(prefix: string): Promise<string[]>;
/** Deletes one of the app's own files. One that is gone already is no error. */
appDataDelete(key: string): Promise<void>;
```

- Produces, in Rust: commands `list_app_data(prefix: String) -> Result<Vec<String>, String>` and `delete_app_data(key: String) -> Result<(), String>`, on `safe_write::list_files(dir: &Path, prefix: &str) -> io::Result<Vec<String>>` and `safe_write::remove(path: &Path) -> io::Result<()>`.

- [ ] **Step 1: Write the failing Rust tests:** `lists_plain_files_with_the_prefix` (a folder with `room-a.battlemap`, `settings.json`, `.room-b.battlemap` and a folder `room-c` gives only the first; a missing folder gives an empty list) and `removing_a_file_that_is_gone_is_fine`.
- [ ] **Step 2: Write the failing TypeScript tests** in `tauri.test.ts`: the list comes from `list_app_data` with `{ prefix: 'room-' }`, the delete calls `delete_app_data` with `{ key }`, and a refusal reaches the caller.
- [ ] **Step 3: Run both.** `cargo test --manifest-path src-tauri/Cargo.toml --locked` and `npx vitest run tests/unit/platform` — Expected: FAIL, functions not found.
- [ ] **Step 4: Implement.** Both commands are `(async)` like the others, and `delete_app_data` refuses what `is_plain_name` refuses, with the words `save_app_data` uses. `message()` puts a failure in words. Register them in the handler list. In the browser: `getAllKeys` and `delete` on the store `kv`.
- [ ] **Step 5: Write the browser test** `the browser keeps, lists and deletes the app's own files`: write `room-1` and `other`, list `room-` gives `['room-1']`, delete, the list is empty, `other` is still there.
- [ ] **Step 6: Run all three** — Expected: PASS. Commit: "The app can list and delete its own files".

### Task 2: A room as a small map, and back

**Files:**
- Create: `src/rooms/roomMap.ts`
- Modify: `src/model/clipboard.ts`
- Test: `tests/unit/rooms/roomMap.test.ts`, `tests/unit/model/clipboard.test.ts`

**Interfaces:**
- Produces, in `clipboard.ts`:

```ts
/** On `Clip`: how it lies now against how it was taken, once it has been turned. */
turned?: Placement;
/** Like `pasteAt`, but moved by exactly `d`. */
export function pasteBy(doc: MapDoc, clip: Clip, d: Vec2, to: Targets, newId: () => string): Paste;
/** The clip without the objects and roads that use these pictures; floor painted with them becomes flagstone, so it has no holes. Null when nothing is left. */
export function withoutArt(clip: Clip, gone: ReadonlySet<AssetId>): Clip | null;
```

- Produces, in `roomMap.ts`:

```ts
/** How large a picture is on the map, in squares; undefined when it isn't known. */
export type SizeOf = (asset: AssetId) => { w: number; h: number } | undefined;
/** The squares a clip covers: its rooms when it has any, else its things with their full size, at least 1 × 1. */
export function clipSize(clip: Clip, sizeOf: SizeOf): { w: number; h: number };
/** The clip as a small map with a margin of one square, as far as 100 squares allow. */
export function mapOfClip(clip: Clip, name: string, sizeOf: SizeOf): MapDoc;
/** Everything on a saved room's map, ready to set down; null for an empty map. */
export function clipOfMap(doc: MapDoc): Clip | null;
```

- [ ] **Step 1: Write the failing tests** in `roomMap.test.ts`. `sameClip(a, b)` compares walls and their looks edge by edge, doors, windows, roof, floor weights per texture, and objects (order, size, angle, mirror, version), lights and roads from the clip's corner, to 1e-6.
  - `every room of the finished maps comes back the same`: for each template and room, `clipOfMap(loadProject(saveProject(mapOfClip(clip, …), art)).doc)` is `sameClip`; at least 28 rooms are tried.
  - `turned four ways and mirrored it is still what was saved`: `turnClip` on the clip and on the one that came back, for right × 1 to 3 and mirror, are `sameClip`.
  - `a floor of eight textures is saved whole`, `a room with two walls left is saved with its floor`, `two rooms with a shared wall are saved as two`, `a road off the map's edge keeps its points`, `a 100 × 100 map is saved whole`.
  - `a group without rooms`: two objects, a lone wall and a light come back at the same distances.
  - `clipSize`: a room of 8 × 6 with a table poking out is 8 × 6; one picture of 2 × 1 squares turned by 90° is 1 × 2.
- [ ] **Step 2: Write the failing tests** in `clipboard.test.ts`: after `turnClip` right, left and mirror in several orders, `putPoint(turned.turned!, p)` is where each point `p` of the first clip lies now; `withoutArt` drops the objects and roads of the art named and keeps the rest; its floor textures give their weights to `starter:flagstone`, so that every pixel still sums to 255 and no texture is in the list twice; a clip with nothing but such objects gives null, one with a room never does.
- [ ] **Step 3: Run** `npx vitest run tests/unit/rooms tests/unit/model/clipboard.test.ts` — Expected: FAIL, functions not found.
- [ ] **Step 4: Implement.** `mapOfClip` moves by whole squares so that everything keeps its place within a square. The floor goes on a second paint layer named "Floor", which is empty at first, so that eight textures fit beside the base's own; `copyFloor` then finds only the floor, as it covers the base. The map is as large as its points and pictures need plus the margin; where that is more than 100, the margin goes first, and roads may run off it as they may on any map. `clipOfMap` takes a room by its number on the map, not by its picked walls: `wholeRooms` wants two walls.
- [ ] **Step 5: Run** — Expected: PASS. Commit: "A room can be kept as a small map and comes back the same".

### Task 3: Keep the rooms on this computer

**Files:**
- Create: `src/rooms/roomFile.ts`, `src/rooms/savedRooms.ts`
- Modify: `src/project/projectFile.ts` (`NewerFormatError extends ProjectFormatError` for the "newer version" refusal; its words stay), `src/app.ts` (`readonly saved: SavedRooms`), `src/ui/shell.ts` (reads them after the start)
- Test: `tests/unit/rooms/roomFile.test.ts`, `tests/unit/rooms/savedRooms.test.ts`

**Interfaces:**
- Consumes: `appDataList`, `appDataDelete` (Task 1).
- Produces, in `roomFile.ts`:

```ts
export interface RoomInfo { format: 1; name: string; w: number; h: number; saved: number }
export function writeRoom(doc: MapDoc, art: Map<AssetId, StoredAsset>, info: RoomInfo, picture: Uint8Array): Uint8Array;
/** The room's label only: its map isn't read. Null when there is no label that can be read. */
export function readRoomInfo(file: Uint8Array): { info: RoomInfo; picture: Uint8Array | null } | null;
export function renameRoom(file: Uint8Array, name: string): Uint8Array;
/** The name as it is kept: trimmed, at most 60 letters; '' when nothing is left. */
export function roomName(typed: string): string;
```

- Produces, in `savedRooms.ts`:

```ts
export interface SavedRoom { key: string; name: string; w: number; h: number; saved: number; picture: string | null; state: 'ok' | 'damaged' | 'newer' }
export class SavedRooms {
  constructor(platform: Pick<Platform, 'appDataList' | 'appDataRead' | 'appDataWrite' | 'appDataDelete'>);
  /** Reads what is on the computer. Never rejects: what can't be read is listed as damaged. */
  load(): Promise<void>;
  readonly loaded: boolean;
  /** Newest first. */
  list(): readonly SavedRoom[];
  add(doc: MapDoc, art: Map<AssetId, StoredAsset>, info: Omit<RoomInfo, 'format' | 'saved'>, picture: Uint8Array): Promise<SavedRoom>;
  rename(key: string, name: string): Promise<void>;
  remove(key: string): Promise<void>;
  open(key: string): Promise<LoadedProject>;
  /** "Room", or "Room 2" and so on when that is taken, without regard to capitals. */
  freeName(base: string): string;
  onChange(cb: () => void): () => void;
}
```

- [ ] **Step 1: Write the failing tests** in `roomFile.test.ts`: a room written and read has the same label and picture; `loadProject` reads the same file as a map (0.8.1 can open it by hand); `renameRoom` changes `room.json` and no other byte of any file inside; `roomName('  Tavern  ')` is `'Tavern'`, `roomName('   ')` is `''`, 200 letters become 60 and no emoji is cut in half.
- [ ] **Step 2: Write the failing tests** in `savedRooms.test.ts`, on a fake platform in memory:
  - `a room is there after the app was closed`: add, a new `SavedRooms` on the same platform, `load()`, the same list; newest first.
  - `one that can't be written isn't listed`: `appDataWrite` rejects; `add` rejects and the list is as before. The same for `rename` and `remove`.
  - `a damaged file doesn't hide the others`: cut in half, zero bytes, a good label with a broken `map.json` (listed with its name, state `damaged`), a missing picture (state `ok`, picture `null`).
  - `one from a newer version is left alone`: format 3 in `map.json`, or format 2 in `room.json`, is `newer`; `rename` and `remove` refuse it and the bytes stay.
  - `a room added while the others are read stays`, `two rooms of one name are both kept`, `freeName` with "Room", "room 2" there gives "Room 3".
- [ ] **Step 3: Run** `npx vitest run tests/unit/rooms` — Expected: FAIL, modules not found.
- [ ] **Step 4: Implement.** Files are named `room-<newId()>.battlemap`. `load` reads them one after another, checks each map with `loadProject`, and keeps labels and pictures (as object URLs, released on `remove`) but not the maps. The shell calls it without waiting, once the start screen shows.
- [ ] **Step 5: Run** the whole unit suite — Expected: PASS. Commit: "Saved rooms are kept on this computer, one file each".

### Task 4: A room's picture, on its own and in the hand

**Files:**
- Create: `src/rooms/roomPicture.ts`
- Modify: `src/render/mapRenderer.ts`, `src/editor/tools/tool.ts`, `src/app.ts`, `tests/unit/editor/fakeCtx.ts`
- Test: `tests/e2e/savedRooms.spec.ts`

**Interfaces:**
- Produces, in `roomPicture.ts`: `drawRoom(r: MapRenderer, doc: MapDoc, lib: AssetLibrary): Promise<Uint8Array>`, a WebP (PNG where the browser can't) of the whole small map without its base layer and roofs, see-through beside the room, 64 pixels a square and at most 640 a side.
- Produces, on `ToolContext`, `App` and `MapRenderer`:

```ts
/** A saved room's picture as it lies in the hand: it shows its whole small map, `w` × `h` squares from 0, 0, put as `turned` says. */
export interface HandPicture { url: string; w: number; h: number; turned?: Placement }
/** Shows it faintly under the outline of `setPreviewCopy`, moving with it; null clears it. */
setPreviewPicture(p: HandPicture | null): void;
```

- [ ] **Step 1: Write the failing tests:** `a room's picture shows it without its roof, and nothing beside it` (a room with a red floor and a thatch roof: red in the middle, alpha 0 in the corner; the map on the screen, its layers and its undo are the same after), and `the picture in the hand lies on its outline`: a floor red on the left and blue on the right, with `setPreviewCopy` and `setPreviewPicture` at three places, turned right and mirrored: the screen's pixels show each colour on the side the turned clip says, and nothing after `null`.
- [ ] **Step 2: Run** the new spec — Expected: FAIL.
- [ ] **Step 3: Implement.** The picture is drawn from a shallow copy of the map whose base and roofs are hidden, with `renderMapImage`. The one in the hand is a sprite at 60% beneath `previewCopy`'s lines in one container, so that one move takes both; a texture that arrives after it was put away isn't shown, and textures made for it are destroyed.
- [ ] **Step 4: Run** — Expected: PASS. Commit: "A saved room has a picture, and shows it in the hand".

### Task 5: Take a saved room in the hand and set it down

**Files:**
- Create: `src/rooms/takeRoom.ts`
- Modify: `src/editor/tools/selectTool.ts`, `src/app.ts`, `src/assets/library.ts` (`readable(bytes: Uint8Array): Promise<boolean>`), `src/ui/panel/toolSection.ts`
- Test: `tests/unit/editor/placing.test.ts`, `tests/unit/rooms/takeRoom.test.ts`, `tests/e2e/savedRooms.spec.ts`, `tests/e2e/roomCopy.spec.ts`

**Interfaces:**
- Consumes: `clipOfMap`, `withoutArt` (Task 2), `SavedRooms.open` (Task 3), `setPreviewPicture` (Task 4).
- Produces:

```ts
/** takeRoom.ts: a room ready for the hand. `art` is what the project doesn't have yet; `lost` counts pictures that can't be read. */
export interface RoomInHand { id: string; clip: Clip; picture: { url: string; w: number; h: number } | null; art: [AssetId, StoredAsset][]; lost: number }
export async function readyRoom(id: string, room: LoadedProject, picture: string | null, library: AssetLibrary): Promise<RoomInHand | null>;

/** App */
/** Takes a room in the hand, or puts it away when it is the one there. False when it couldn't, with a notice. */
takeRoom(id: string, open: () => Promise<RoomInHand | null>): Promise<boolean>;
/** The end of a drag: sets it down once there, as soon as it has been read. */
dropRoom(at: { x: number; y: number }): void;
/** The room in the hand, or on its way there. */
readonly roomInHand: string | null;

/** SelectTool */
startSetDown(clip: Clip, at: Vec2, land: (clip: Clip, at: Vec2) => boolean, picture?: Omit<HandPicture, 'turned'>): void;
```

- [ ] **Step 1: Write the failing unit tests.** In `placing.test.ts`: `Shift-click sets a room down and keeps it, turned as it is`; `after a plain click, Esc or another tool it is gone, with its picture`; `R, Shift+R and F turn the picture with the outline`. In `takeRoom.test.ts`: art the library has isn't added again; a picture that can't be decoded or is missing is counted in `lost` and left out of the clip; a room with nothing left gives null.
- [ ] **Step 2: Write the failing browser tests:**
  - `a saved room goes on another project's map in one step`: walls, doors, floor, roof, furniture and lights as saved, picked, on the layers used last; one Undo takes it off.
  - `a group without walls waits for the click too` (the paste of one still lands at once).
  - `its own pictures come along`: made with a user picture, set down in a new project, that project saved and opened again shows it. Putting the room away without setting it down adds no art to the Library.
  - `the last wish counts`: with a slow `appDataRead`, take one and then another, a tool, Esc, or another map: only the last shows, and nothing lands.
  - `a locked layer, a larger room and a full floor layer say what Paste says`, and the room isn't taken.
  - `Shift-click on pasted rooms keeps them in the hand`.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement.** `pasteCopy`'s check with `fits` serves both. The art goes into the library in the same act as the landing, before it, so that an unused room leaves none. `finishPaste` picks Select again and that puts away what is in the hand: with Shift the tool takes the same clip up again after the landing. When pictures were lost, the notice after the landing is "1 picture of this room can't be read and is left out" ("2 pictures … are left out"). The help line becomes "Click to set it down, Shift-click to keep it in the hand. Esc puts it away."
- [ ] **Step 5: Run** these specs, `clipboard`, `placing`, `roomCopy` and the unit suite — Expected: PASS. Commit: "A saved room is set down like a pasted one, with its picture in the hand".

### Task 6: The Saved tab

**Files:**
- Create: `src/ui/savedTab.ts`
- Modify: `src/ui/libraryPanel.ts`, `src/ui/libraryDrag.ts`, `src/ui/libraryFilter.ts`, `src/app.ts` (event `show-saved`), `src/ui/styles.css`
- Test: `tests/e2e/savedTab.spec.ts` (new), `tests/unit/ui/libraryFilter.test.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Consumes: `SavedRooms` (Task 3), `takeRoom`, `dropRoom`, `roomInHand` (Task 5).
- Produces:

```ts
/** savedTab.ts */
export interface SavedTab { el: HTMLElement; render(query: string): number; count(query: string): number }
export function buildSavedTab(app: App): SavedTab;
/** libraryFilter.ts: every word typed is part of the name or starts one of `words`. */
export function matchesRoom(room: { name: string; words?: readonly string[] }, query: string): boolean;
/** libraryDrag.ts: what a list does with its tiles, for objects as for rooms. */
export interface TileDrag { tile: string; id(tile: HTMLElement): string; picture(id: string): string; start(id: string): void; drop(id: string, at: { x: number; y: number }): void; stop(): void; held(id: string): boolean }
export function bindLibraryDrag(app: App, list: HTMLElement, drag: TileDrag): void;
```

- Tiles are `button.room-tile[data-room=<id>]`, menus `button[data-room-menu=<key>]`; `readyRooms()` (Task 8) fills "Ready-made", and until then the part isn't shown.

- [ ] **Step 1: Write the failing tests:**
  - `Saved lists the GM's rooms, newest first, with name and size`, two in a row; the accessible name is "Tavern bar, 8 by 6 squares".
  - `without rooms it says how to get one`, and not while they are still being read.
  - `a click takes it, another puts it away`, `a drag sets it down`, `a drag let go beside the map puts it away`, `Enter on a tile takes it`.
  - `Rename and Delete`: from the three dots, a right-click and the keyboard; the title "Delete Tavern bar?", the text "Maps that use this room keep it."; after a delete the focus is on the next tile; deleting the one in the hand puts it away, renaming it doesn't. A failure shows the reason and changes nothing in the list.
  - `a damaged room says Can't be read and can only be deleted`; `a newer one says Made by a newer version` and has no menu; neither can be taken.
  - `search`: "tav" finds it; Objects says "2 in Saved" and goes there on a click; Saved says the same of Objects and Textures.
  - `picking Select keeps Saved open`, Paint still shows the textures. `a name of <b>x</b> is shown as typed`.
  - The three tabs are on one line and nothing is cut off at 1024 × 700, dark and light, Large text, with a name of 60 letters.
- [ ] **Step 2: Run** `savedTab.spec.ts` — Expected: FAIL, no tab "Saved".
- [ ] **Step 3: Implement.** The tab's body lives in `savedTab.ts`; `libraryPanel.ts` keeps the tabs, the search and the lines between tabs. In Saved the source chips and "Add art folder…" are hidden, and the footer says "Click a room, then click the map". The parts are `h3` headings. The search box says "Search saved rooms".
- [ ] **Step 4: Run** it with `library`, `libraryFilter`, `ui` and `layout` — Expected: PASS. Look at both looks and Large text by eye. Commit: "The Library has a third tab for saved rooms".

### Task 7: Save to Library

**Files:**
- Create: `src/ui/saveRoom.ts`
- Modify: `src/app.ts`, `src/ui/noticeBar.ts`, `src/ui/topBar.ts`, `src/ui/panel/pickedParts.ts`, `roomSection.ts`, `selectionSection.ts`, `src/ui/dialogs.ts`
- Test: `tests/e2e/savedRooms.spec.ts`, `tests/unit/ui/noticeBar.test.ts`, `tests/e2e/pickedPanel.spec.ts`

**Interfaces:**
- Consumes: `mapOfClip`, `clipSize` (Task 2), `SavedRooms.add`, `freeName` (Task 3), `drawRoom` (Task 4), event `show-saved` (Task 6).
- Produces:

```ts
/** App: a second thing a notice can offer beside a layer. */
notify(text: string, about?: string | { button: string; run: () => void }): void;
/** App: what Copy would take now, a stroke or drag ended first; null with a notice when it is nothing. Copy's own memory stays. */
clipToSave(): { clip: Clip; leftOut: boolean } | null;
/** App: "Save to Library…", for the panel and the menu. The shell sets it. */
saveToLibrary: () => void;
/** saveRoom.ts */
export function saveSelection(app: App): Promise<void>;
/** dialogs.ts */
export function showSaveRoomDialog(suggested: string): Promise<string | null>;
```

- [ ] **Step 1: Write the failing tests:**
  - `Save to Library… stands under the size of a room, above Layer, and with several things`: not with one object, one wall, one light, a roof or a scatter area. The Edit menu has it, greyed out when Copy is.
  - `a room is saved under its name`: the box holds "Room" (or "Room 2") with its text picked, "Group" without a room; Enter saves; the notice is "Tavern bar is saved in the Library" with **Show**, which opens Saved with that room in sight, also when a search had hidden it.
  - `saving changes nothing on the map`: no undo step, "All changes saved" stays, the same things are picked, and Paste still gives what was copied before.
  - `a stroke still going on is part of it`, `pressed twice there is one window and one room`, `Cancel and Esc save nothing`, `a blank name takes the suggestion`.
  - `what can't be saved is told`: a room with a scatter area gives "Tavern bar is saved in the Library. Scatter areas and other roofs can't be saved."; only a scatter area leaves the menu greyed out.
  - `a full disk`: `appDataWrite` rejects; a window "Could not save the room" gives the reason; nothing in the tab.
  - `saved, closed, opened`: save in one project, reload the page, a new project, set it down: the success line of the spec, in two clicks from the tab.
- [ ] **Step 2: Run** — Expected: FAIL, no such button.
- [ ] **Step 3: Implement.** The shell sets `app.saveToLibrary` to `saveSelection` in its action guard, so that it can't run beside itself or a file action. The clip is taken before the question, the picture drawn after it. Own pictures come from `library.userAssets()` by `referencedUserAssets` of the small map.
- [ ] **Step 4: Run** these with `notices`, `clipboard` and the unit suite — Expected: PASS. Commit: "Save to Library keeps a room or a group for every map".

### Task 8: Ten ready-made rooms

**Files:**
- Create: `src/rooms/readyRooms.ts`, `src/rooms/readyPictures.ts`, `src/assets/rooms/<id>.webp` × 10, `tools/rooms/pictures.mjs`
- Modify: `src/ui/savedTab.ts`, `src/app.ts` (`__rooms` for tests and the tool)
- Test: `tests/unit/rooms/readyRooms.test.ts`, `tests/e2e/savedTab.spec.ts`

**Interfaces:**
- Consumes: `MapBuilder`, `mapOfClip`, `clipOfMap`, `drawRoom`.
- Produces: `interface ReadyRoom { id: string; name: string; w: number; h: number; words: readonly string[]; build(): MapDoc }`, `READY_ROOMS: readonly ReadyRoom[]` in the spec's order, and `readyPicture(id: string): string | undefined`.

| id | Name | Squares | Search words |
|---|---|---|---|
| `tavern-bar` | Tavern bar | 8 × 6 | inn, pub, taproom, drink |
| `bedroom` | Bedroom | 6 × 5 | inn, chamber, sleep |
| `kitchen` | Kitchen | 6 × 5 | cook, pantry, food |
| `study` | Study | 5 × 5 | library, office, wizard, books |
| `guard-post` | Guard post | 6 × 5 | barracks, armory, armoury, soldiers |
| `chapel` | Chapel | 7 × 10 | church, temple, shrine |
| `cells` | Cells | 9 × 6 | jail, prison, dungeon |
| `crypt` | Crypt | 7 × 7 | tomb, grave, undead |
| `stable` | Stable | 8 × 6 | horses, barn, farm |
| `campsite` | Campsite | 8 × 7 | camp, tent, fire, bandits |

- [ ] **Step 1: Write the failing tests,** for each room: its id, name and words are those of the table; `clipSize` is `w` × `h`, within one square of the table each way; what the spec's table puts in it is there (by picture id); each piece of art is a starter picture that exists; with walls it has a door and a light, and no object but a rug covers the middle of the square on either side of a door; the campsite has no wall, no floor and a light; no object's middle is outside the room; two builds are the same; it can be set down on an empty 30 × 20 map, turned all four ways and mirrored; `mapOfClip(clipOfMap(build()))` is the same room; it has a picture of at most 60 KB.
- [ ] **Step 2: Run** `npx vitest run tests/unit/rooms/readyRooms.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Build the ten,** each on a map with a margin of one square, laid out by hand. Doors face an outer side; the cells have three inner doors and one outer one. No roofs: a GM sees what they set down. Look at each at full size and mend what overlaps or looks bare.
- [ ] **Step 4: Make the pictures** with `tools/rooms/pictures.mjs`, which draws `mapOfClip(clipOfMap(build()))` with `drawRoom`, as a saved room is drawn; it works as `tools/templates/thumbs.mjs` does.
- [ ] **Step 5: Show them in the tab** and add browser tests: ten under "Ready-made", without a menu; "jail" finds only Cells and "inn" finds Tavern bar and Bedroom; a click and a click set each of the ten down, one undo step each.
- [ ] **Step 6: Run** — Expected: PASS. Commit: "Ten ready-made rooms come with the app".
- [ ] **Step 7: Show the owner** one sheet with all ten, with names and sizes. Changes they ask for come before the release; the other work goes on meanwhile.

### Task 9: Release 0.9.0

**Files:**
- Modify (app): `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry), `tests/e2e/perf.spec.ts`
- Create (site, branch `changelog-0.9.0`): `content/changelog/0.9.0.md`; modify `content/tester-guide.md` and `index.html`

- [ ] **Step 1: Measure.** With 100 saved rooms on the computer: the click on Saved to the end of the next frame is at most 100 ms (median of ten), and the time to the start screen is within 5% of a 0.8.1 build's, both taken in turns. Taking the largest ready-made room in the hand on the finished map with the most things keeps the pointer's own frame limits. Run alone.
- [ ] **Step 2: Go through the spec** by hand in the built app, point by point, sections 1 to 5, "When things go wrong" and "Rules"; the tab by keyboard only.
- [ ] **Step 3: Set the version** to 0.9.0. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 4: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, `cargo test --manifest-path src-tauri/Cargo.toml --locked`, `npx playwright test --trace off` (perf alone, last), and the random-actions script, with saving and placing rooms among its actions — Expected: all pass. A map saved by 0.9.0 with a placed room opens in a build of tag v0.8.1, and the other way round; 0.8.1 starts as usual with room files in its folder. Push; CI must be green, and any red run is looked into.
- [ ] **Step 5: Whole-branch review** by a fresh reviewer, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 6: Run the Build installers workflow** on the branch — Expected: both systems build.
- [ ] **Step 7: Write the change log page,** which says that the rooms live on this computer only and that uninstalling can remove them, and update the guide and the landing page. Run the site's checks — Expected: pass. Push.
- [ ] **Step 8: Ask the owner** to approve merging `saved-rooms` to the app's main, and `changelog-0.9.0` to the site's main once 0.9.0 is out. The release itself is for the testers: no round with test files before it.
- [ ] **Step 9: Only when main says 0.9.0 and main's own CI is green,** tell the owner "publish now" with the plain-text release description in the same message.
- [ ] **Step 10: After they publish:** check the tag's commit, watch the build, check `latest.json`, merge the site branch, look at the live pages, then give the Discord note.
