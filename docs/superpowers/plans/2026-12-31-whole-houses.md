# 0.15.0 "Whole houses" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A house is moved, turned, copied, saved and sent to a friend with all its floors, and scattered woods come along.

**Architecture:** `houseOf` works out from the maps themselves which part of each floor belongs to a picked house; nothing new is stored. Every change stays an ordinary `Command` per map; the session ties the commands of several maps into one *shared step*, which its histories do, undo and forget together or not at all. A copied house is a `Clip` that carries the clips of its other floors; a saved one is the room file of today with its other floors as small maps beside it, laid over each other by `origin`.

**Tech Stack:** Tauri 2, TypeScript, PixiJS 8, Vite 8, Vitest 5, Playwright 1.63. Nothing new.

**Spec:** `docs/superpowers/specs/2026-12-31-whole-houses-design.md`

## Global Constraints

- Words on screen: **All its floors**, "Upper floor and Cellar go along.", "Cellar stays: most of it lies elsewhere.", "Walls is locked on Upper floor", "On Cellar it took the place of other rooms.", "Its other floors are still there" with **Delete them too**, "Added Upper floor and Cellar.", **Which floors: All 3 floors / Only this one**, "12 × 6, 3 floors", **Save as file…**, **Add from file…**, `.maproom`.
- All or nothing: a refusal on any floor changes no floor. No order of Undo and Redo leaves half a shared step.
- A piece goes along when at least half of its squares lie over or under what goes already; towards the ground floor also when at least half of what goes already lies over or under it.
- With "All its floors" off, with only some rooms of a house picked, or on a map without floors, everything is as in 0.14.0.
- Nothing secret of a floor becomes visible to players on any floor.
- A saved room with one floor stays format 1 and the same file as today; several floors are format 2.
- No new art, no Gemini requests. Branch `whole-houses`. Nothing is merged or published without the user's yes.
- Playwright through one run at a time, `--trace off`; no `npm run build` while it runs.

## Review Focus

1. Undo is pressed on a floor that the same Undo takes away, or while a note is being typed on it: the app shows the floor the house was set down from, what was typed isn't written on another floor, nothing crashes. Task 7.
2. Between a shared step and its Undo a floor is renamed, moved in the list, deleted, added or changed in size: Undo and Redo still work on what is there, or say what has to be undone first. Task 5.
3. Save, autosave or closing right after a house was moved while only one floor was looked at: every changed floor is in the file, and the project counts as unsaved until then. Task 5.
4. Floors of one building have different sizes or first corners: the house goes to the same place on each, or nowhere, with the floor named. Tasks 4 and 7.
5. A `.maproom` from a stranger: a name of thousands of letters or with `<b>` in it, a label that says 3 floors where there is 1, a level twice, sizes that aren't numbers, a zip cut in half: refused or shown as plain text, and the Library is as before. Task 10.

---

### Task 1: Scatter areas that keep their trees

**Files:**
- Create: `src/model/areas.ts`, `tests/unit/model/areas.test.ts`
- Modify: `src/model/types.ts`, `src/model/scatterPlace.ts`, `src/model/commands.ts`, `src/project/projectFile.ts`, `src/model/clipboard.ts`, `src/rooms/roomMap.ts`, `src/rooms/takeRoom.ts`
- Test: `tests/unit/model/scatterPlace.test.ts`, `clipboard.test.ts`, `tests/unit/project/projectFile.test.ts`, `tests/unit/rooms/roomMap.test.ts`

**Interfaces:**
- Produces:

```ts
// types.ts, ScatterArea
/** Where its candidate spots are counted from, in half squares from the map's first corner. Missing: from that corner. */
at?: Vec2;

// areas.ts
/** A scatter area lifted off its map: `cells` is its mask inside `box`; `at` is where its spots count from, on that map. */
export interface AreaClip extends Omit<ScatterArea, 'mask' | 'at'> { box: CellRect; cells: Uint8Array; at: Vec2 }
export function liftArea(doc: MapDoc, a: ScatterArea): AreaClip;
/** `p` moves by half squares at least; what comes to lie beyond the map is cut off. Null when nothing is left. */
export function landArea(doc: MapDoc, a: AreaClip, p: Placement, id: string): ScatterArea | null;
export const putArea: (p: Placement, a: AreaClip) => AreaClip;
/** In squares. */
export const areaBox: (a: AreaClip) => Box;
export function areaBoxes(doc: MapDoc): Map<string, Box>;
// commands.ts
export function replaceArea(before: ScatterArea, after: ScatterArea | null, label?: string): Command;   // keeps its place in doc.scatter
// clipboard.ts, Clip
areas: AreaClip[];
```

- [ ] **Step 1: Write the failing tests**
  - An area on a 40 × 40 map moved by (3, 0), (0.5, -2.5) and (-7, 4): each prop more than 6 squares from the map's edge before and after is there again with the same picture, turn, size and flip, moved by the same step; of all props at least 95%. The same when it is pasted on a map of another size and with another first corner.
  - Moved there and back: `mask` and `at` equal the first ones (`at` missing again when it is 0, 0).
  - Four quarter turns, and two mirrors: the same mask and the same props. One turn: the mask is the turned shape, cell by cell.
  - Half beyond the edge → cut; wholly beyond → null, and `replaceArea(a, null)` with Undo puts it back in its place in the list.
  - `resizeMap` with an area that has `at`: its props stay on their squares.
  - File: `at` goes through `mapEntries`/`readMapEntries`; `{ x: 0.3, y: 0 }`, `1e9`, `'1'` → left out; without `at`, `map.json` is the same as before, byte for byte.
  - Clip: `copyItems`, `clipOfMap`, `pasteBy`, `turnClip`, `duplicateItems`, `withoutArt` (only the pictures that are gone leave `picks`; an area with none left goes), `clipIds`, and `mapOfClip` there and back (`sameClip`). An area of the GM's layer lands on a GM's layer. An area alone stays on the map; with other things it may be cut. `readyRoom` counts its pictures among those to bring.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/project tests/unit/rooms`. Expected: FAIL (no `areas.ts`).
- [ ] **Step 3: Implement.** `field()` is asked with first corner + `at`; nothing else in `scatterPlace.ts` changes. Turning goes through `putGrid` on cells (a placement in squares × 8). The seed stays the same.
- [ ] **Step 4: Run** the same and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: scatter areas can be moved and copied with their trees".

### Task 2: Scatter areas in the hand

**Files:**
- Modify: `src/model/boxSelect.ts`, `src/model/roomPick.ts`, `src/model/placeItems.ts`, `src/model/turnItems.ts`, `src/model/clipboard.ts`, `src/editor/tools/selectTool.ts`, `src/editor/picked.ts`, `src/render/scatterLayer.ts`, `src/app.ts`, `src/ui/saveRoom.ts`
- Test: `tests/unit/model/{boxSelect,roomPick,placeItems,turnItems}.test.ts`, `tests/unit/editor/selectTool.test.ts`, `tests/e2e/{scatter,clipboard,roomCopy,savedRooms}.spec.ts`

**Interfaces:**
- Consumes: `liftArea`, `landArea`, `areaBoxes`, `replaceArea` (Task 1).
- Produces: `ScatterLayer.shift(ids: ReadonlySet<string>, by: Vec2 | null): void` (moves what is drawn, without placing anew); `itemsWithin(doc, inside, holds, wall, area: (a: ScatterArea) => boolean)`.

- [ ] **Step 1: Write the failing tests**
  - `itemsInBox` takes an area whose box lies inside whole, not one that sticks out, not one on a hidden or locked layer. Select all takes areas. `pickRooms` takes an area when each of its cells lies on the rooms' squares; one that runs out of the door stays.
  - `placeItems` moves areas with the rest and with whole rooms; `turnItems` turns an area alone, or a group with one, by quarters about the walls' box, else about the areas' box; `turnsOnce` is then true.
  - Browser: click an area, then drag it: it follows the pointer in half squares, with Alt as well, stops at the map's edge, and is one Undo step. A press on an area that isn't picked still draws a box. While dragging, nothing is placed anew (`fieldBuilds()` stays); on release it is placed once and keeps off a wall and a road at the new place. Turned during a drag: one step. Esc puts it back.
  - Copy, Cut, Paste, Duplicate and Save to Library of an area alone, and of a house with rubble in it. A copy with a roof whose house isn't picked says "Roofs without their house can't be copied".
- [ ] **Step 2: Run** the unit files, then `scatter clipboard roomCopy savedRooms`. Expected: FAIL.
- [ ] **Step 3: Implement.** A drag moves only the drawn container; the step is made on release from the areas as they were. The boxes of all areas are worked out once per box or room pick, not per pointer move.
- [ ] **Step 4: Run** those, and `selectDrag boxSelect turn roomSide`. Expected: PASS. Speed: six areas on 100 × 100 squares drag as smoothly as today's rivers (`perf`, a case of its own).
- [ ] **Step 5: Commit** "feat: drag, box-pick and save scatter areas".

### Task 3: What goes along

**Files:**
- Create: `src/model/house.ts`, `tests/unit/model/house.test.ts`
- Modify: `src/model/newFloor.ts` (exports its groups of touching squares)

**Interfaces:**
- Produces:

```ts
/** A floor of the open map's building; `doc` null when it can't be read. `name` as the Floors list shows it. */
export interface Floor { id: string; level: number; name: string; doc: MapDoc | null }
/** Part of a floor that belongs to a house: `ids` to select, `rooms` whole, `boards` painted squares without a room. In that map's own squares. */
export interface Piece { floor: Floor & { doc: MapDoc }; shift: Vec2; squares: Square[]; boards: Square[]; rooms: number[]; ids: string[]; cave: boolean }
export type Stays = { name: string; why: 'elsewhere' | 'closed' | 'beyond' };
export interface House { open: Piece; others: Piece[]; stays: Stays[] }
/** 1 where a map has a room or, on an open floor, ground that is more than half covered. */
export function floorSquares(doc: MapDoc): Uint8Array;
/** The house picked whole by `ids` on `open`, with its other floors outwards from there; null without one, or when it is on this floor only and nothing of it stays elsewhere. */
export function houseOf(floors: readonly Floor[], open: string, ids: string[]): House | null;
/** "Upper floor and Cellar go along." and so on, for the panel. */
export function goesAlong(h: House): string;
```

- [ ] **Step 1: Write the failing tests**
  - The inn, both rooms of the ground floor picked: Upper floor and Cellar go, 48 and 30 squares, nothing stays; one room picked → null. From its upper floor and from its cellar, everything of the house picked: the other two go.
  - The temple's shape in small (a roof terrace of boards without rooms, a tomb with 80% beneath, a dungeon with 40% beneath): terrace and tomb go, the dungeon is 'elsewhere', and a floor beneath the dungeon 'beyond'. Exactly half goes.
  - Two houses that touch upstairs only: the piece upstairs lies half over the one picked → goes; with a longer neighbour → stays. Two houses over one cellar: stays with one picked, goes with both. A tower of five floors: all four others, from any of them.
  - Floors with other sizes and first corners (0, 0) and (3, -2). A floor that can't be read → 'closed', what lies past it 'beyond'. A map without floors → null.
  - A piece's `ids`: its walls, doors' walls, furniture, lights, names, notes, roofs, scatter; a chair on the boards; not a tree beside the house.
  - A chair of the open floor that was unpicked stays unpicked. On an open upper floor, boards that touch the house go though they can't be picked.
  - `cave`: true where dug cave touches the piece.
  - `goesAlong`: "Upper floor and Cellar go along." · "Upper floor goes along. Cellar stays: most of it lies elsewhere." · "Attic can't be opened, so it stays." · "Cellar goes along, but its cave stays." · three names: "Attic, Upper floor and Cellar go along."
  - 100 × 100 squares, five floors: under 60 ms.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/house.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Overlap is counted against the union of all squares that go so far, in the open map's squares. A level without a piece that goes ends the way outwards. `ids` is `pickRooms` of the rooms and `itemsWithin` of the boards.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** "feat: find the other floors of a house".

### Task 4: Moving and turning every floor

**Files:**
- Create: `src/model/placeHouse.ts`, `tests/unit/model/placeHouse.test.ts`
- Modify: `src/model/placeItems.ts`, `src/model/turnItems.ts`, `src/model/placement.ts`

**Interfaces:**
- Consumes: `House`, `Piece` (Task 3); `FloorStep` from `src/model/history.ts`.
- Produces:

```ts
// placement.ts: the same placement on a map whose squares lie `shift` further
export const placementOn: (p: Placement, shift: Vec2) => Placement;
// placeItems.ts
export function placeItems(doc, ids, p, newId, boards?: Square[]): Placed | null;   // boards: floor without rooms that goes as well; rooms give way where it lands
// Placed gets: others?: FloorStep[]; says?: string[]
// turnItems.ts: Turned gets `by: Placement` when it turned walls or areas; turnItems and turnOnMap take `corners?: Vec2[]`, further points to keep on the map
// placeHouse.ts
/** `placed`, the step on the open floor, with those on the others; the first refusal of any floor instead. */
export function alongWith(placed: Exclude<Placed, Refusal>, h: House, p: Placement, newId: () => string): Placed;
/** The corners of the other floors' pieces, in the open map's squares: a drag and a turn keep them on the map. */
export function cornersOf(h: House): Vec2[];
export function deleteOthers(h: House, newId: () => string): { steps: FloorStep[]; says: string[] } | Refusal;
```

- [ ] **Step 1: Write the failing tests**
  - The inn moved by (2, 1), turned right, turned left, mirrored: each stair still has its `matching` one, both ways; every piece's rooms, walls, floor, roofs and things are the placed ones.
  - Four quarter turns, two mirrors, there and back: each floor equals the one from the start (`mapEntries` without wall ids).
  - First corners (0, 0), (3, -2): the same place on both.
  - Boards without rooms: their paint moves, what they leave is open again, and a room they land on gives way. Around a cellar's old rooms there is rock again.
  - Refused, with the documents unchanged: Walls hidden, or locked, on another floor → "Walls is locked on Upper floor"; Roofs or the painted layer locked there; a floor that is too small → "There is no room for this on Cellar".
  - `says`: "On Cellar it took the place of other rooms." only when rooms that weren't moved lose squares; what stays on hidden or locked layers, in today's words, with the floor's name.
  - `deleteOthers` leaves the open floor alone.
- [ ] **Step 2: Run** the unit files. Expected: FAIL.
- [ ] **Step 3: Implement.** Everything is worked out before a command is run.
- [ ] **Step 4: Run** `npx vitest run tests/unit/model`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: work out a house's move on every floor".

### Task 5: One step on several floors

**Files:**
- Create: `src/project/sharedSteps.ts`, `tests/unit/project/sharedSteps.test.ts`
- Modify: `src/model/history.ts`, `src/project/session.ts`
- Test: `tests/unit/model/history.test.ts`, `tests/unit/project/session.test.ts`

**Interfaces:**
- Consumes: `FloorStep` from `src/model/history.ts`.
- Produces:

```ts
// history.ts
/** The next step Redo would do; null when there is none. */
get next(): Command | null;
/** Told of steps that can't be reached any more: 'old' ones dropped from the oldest end, 'undone' ones wiped by a new step. */
forgot: ((steps: Command[], which: 'old' | 'undone') => void) | null;
/** Drops `step` with all older ones, or with all that can only be redone after it. */
forget(step: Command, which: 'old' | 'undone'): void;

// session.ts
/** A floor that a step adds, with what is done on it first. */
export interface NewFloor { doc: MapDoc; way: FloorWay; command: Command }
/** Does the steps as one. `added`: floors beside the building's outermost ones, outwards; the open map becomes a ground floor if it was an ordinary map. Throws before anything is changed when one can't be opened. */
applyShared(steps: FloorStep[], added?: NewFloor[]): void;
export type StepDone = { did: Command; } | { first: { id: string; name: string } } | null;
/** Undo or Redo on the open map. A shared step is done on all its floors; `first` names one where something else comes before it. */
step(way: 'undo' | 'redo'): StepDone;
```

- [ ] **Step 1: Write the failing tests** (fake host, three floors A, B, C)
  - `applyShared` on A and B; `step('undo')` with A open, or with B open: both are as before, both `canRedo`. Redo from the other floor.
  - Something done on B since: undo on A → `{ first: B }`, nothing changed. Undone on B, then A's undo works. Redo the same way round: B undid one more step → `first: B`.
  - After undoing a shared step, a new step on B wipes B's redo: A's shared step can't be redone either, nor what was undone before it; an ordinary step of A undone after it still can.
  - 200 further steps on B push the shared one out: A forgets it and all older ones. The same through `enforceUndoBudget`.
  - Added floors: a map without floors gets one above and one below; Undo → one ordinary map again, the open one shown, also when an added floor was open; Redo → the building again, same ids, names and levels. Something done on an added floor → `first` names it.
  - Delete a floor after a shared step: Undo works on the rest. Delete a floor while the step is undone: nobody can redo it. Rename or `moveMap` in between: Undo and Redo work and the name stays. A size change of all floors in between: it must be undone first.
  - `dirty`: after a shared step every changed floor is in `toArchive()`; saved, undone and redone → not dirty; saved, undone → dirty. `revision` never goes back when a floor goes.
  - One floor and nothing added → an ordinary step.
  - Random: 2,000 runs of 60 actions (step on a floor, shared step on two or three, with and without added floors, undo, redo, switch, delete, rename, save; history limit 8). After every action no two histories disagree on whether a shared step is done; undoing all that can be undone gives the state of the oldest step kept.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/history.test.ts tests/unit/project`. Expected: FAIL.
- [ ] **Step 3: Implement.** `sharedSteps.ts` keeps, by command, the shared step it is part of and where its other parts are; the session gives every history it makes a `forgot` that hands on to the others until none has more to drop. An added floor taken away keeps its `Entry`, which Redo puts back beside the same neighbour.
- [ ] **Step 4: Run** the same and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: steps shared by several floors".

### Task 6: "All its floors" in the app

**Files:**
- Modify: `src/settings/settings.ts`, `src/app.ts`, `src/editor/tools/tool.ts`, `src/editor/tools/selectTool.ts`, `src/editor/picked.ts`, `src/ui/panel/roomSection.ts`, `src/ui/shell.ts`, `src/ui/projectActions.ts`
- Test: `tests/unit/editor/{selectTool,picked}.test.ts`, `tests/unit/settings/settings.test.ts`, `tests/e2e/houses.spec.ts` (new), `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: Tasks 3 to 5.
- Produces:

```ts
// settings.ts: allFloors: boolean   (true at first)
// app.ts, set by the shell; without a project everything is on one map
building: { floors(): Floor[]; apply(steps: FloorStep[], added?: NewFloor[]): void; step(way: 'undo' | 'redo'): StepDone; goTo(id: string): void } | null;
/** What goes along with what is picked; null when nothing does. Worked out once per selection and revision. */
house(): House | null;
// ToolContext: along(): House | null   (house(), but null when the tick box is off)
```

- [ ] **Step 1: Write the failing tests** (browser, the inn unless said)
  - Double-click a room → no tick box; pick both → "All its floors" ticked, above "Save to Library…", and the hint. Unticked: remembered after a restart, and a drag moves the ground floor only.
  - Drag by 2 squares; R and Shift+R; mirror; the panel's buttons; a turn during a drag: all three floors, one Undo from any of them, also from the cellar after switching there. The picture of the floor beneath and the guide lines follow at once.
  - The drag's outline stops where another floor would leave its map.
  - Upper floor's Walls locked: nothing moves on any floor, and the message names layer and floor.
  - A chair moved upstairs after the drag: Undo on the ground floor says "First undo what you did since on Upper floor" with **Go there**, which opens that floor; Redo the same with "redo".
  - Delete: the ground floor's house only; "Its other floors are still there" with **Delete them too** → all three gone, as one step together with the first. When something else was done meanwhile the button is gone.
  - A room's side dragged, Floor, Roof and Style in the panel: the open floor only, as today.
  - The temple's floors in small (Task 3's): its terrace moves.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `applyPlaced` hands a `Placed` with `others` to `building.apply`; `takeStep` always goes through `building.step`. No other place in `src` calls `history.undo` or `history.redo` (a test greps for it).
- [ ] **Step 4: Run** those and `floors rooms turn roomPanel roomSide clipboard`. Expected: PASS. Speed: four floors of 100 × 100 squares with a 60 × 60 house: under 500 ms from letting go to the picture.
- [ ] **Step 5: Commit** "feat: a house moves and turns with all its floors".

### Task 7: Copying a house

**Files:**
- Create: `src/model/houseClip.ts`, `tests/unit/model/houseClip.test.ts`
- Modify: `src/model/clipboard.ts`, `src/model/floorClip.ts`, `src/model/newFloor.ts`, `src/app.ts`, `src/editor/layerTargets.ts`
- Test: `tests/e2e/houses.spec.ts`, `tests/e2e/secrets.spec.ts`

**Interfaces:**
- Consumes: `House`, `alongWith`'s wording, `NewFloor`, `AreaClip`.
- Produces:

```ts
// clipboard.ts, Clip
/** Painted squares without a room: 1 per square in `on`. */
boards?: { x: number; y: number; w: number; h: number; on: Uint8Array; floor: FloorClip };
/** The house's other floors: `by` levels above (below) this one, each on its own map's squares, which lie `shift` further. */
others?: { by: number; shift: Vec2; clip: Clip }[];
// turnClip(clip, way) turns `others` about the same point.

// newFloor.ts
/** An empty floor of the same size and first corner: open above the ground, solid rock below. */
export function emptyFloor(doc: MapDoc, way: FloorWay): MapDoc;

// houseClip.ts
export function copyHouse(h: House): { clip: Clip; leftOut: boolean };
/** What setting `clip` down moved by `d` does on the floors other than the open one. */
export function pasteOthers(clip: Clip, d: Vec2, floors: readonly Floor[], open: string, newId: () => string): { steps: FloorStep[]; added: NewFloor[]; says: string[] } | Refusal;
// layerTargets.ts
/** Where a paste goes on a map that isn't open. */
export function targetsOf(doc: MapDoc): Targets | Refusal;
```

- [ ] **Step 1: Write the failing tests**
  - The inn copied and pasted three squares to the right; turned in the hand first; on a map without floors: "Added Upper floor and Cellar.", names after that map ("Village, upper floor"), the upper one open, the cellar rock around its rooms; stairs match everywhere. On an upper floor: its upper floor goes one higher. In a cellar: one deeper. On a building that has an upper floor but no cellar: only the cellar is added.
  - Undo takes the added floors away again: with the ground floor open, with an added one open, and while a note is being typed on an added one. Redo brings them back.
  - Cut: gone from all floors in one step; pasted: the same as a move, notes keep their numbers.
  - Duplicate: in the hand, with all floors. With "All its floors" off, and with a part of a house: one floor, as today.
  - Refused, nothing changed and nothing added: a locked layer on another floor, a floor that can't be opened at a level it needs, a floor that is too small, each named.
  - Boards on a floor that isn't open: rock where they had gaps. A house copied while it is there, then the original deleted: the paste still has all floors.
  - No leak: a secret door, a GM's layer and a note on the upper floor, pasted on a map without floors: the players' picture and `.uvtt` of the added floor don't have them (`secrets`).
  - A new project after Copy: the copy is forgotten, as today.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The open floor's paste stays `pasteAt`; the others use `pasteBy` with the step it landed by. A missing floor starts from `emptyFloor`, called as `newFloorName` says, and the paste is its first step. The layer for objects that a map lacks is only added once all floors have said yes.
- [ ] **Step 4: Run** those, `clipboard roomCopy savedRooms floors`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: copy, cut and paste a house with its floors".

### Task 8: Saving a house

**Files:**
- Modify: `src/rooms/roomMap.ts`, `src/rooms/roomFile.ts`, `src/rooms/savedRooms.ts`, `src/rooms/takeRoom.ts`, `src/ui/saveRoom.ts`, `src/ui/dialogs.ts`, `src/ui/exportDialog.ts` (its `two` moves to `fields`), `src/ui/savedTab.ts`
- Test: `tests/unit/rooms/{roomMap,roomFile,savedRooms,takeRoom}.test.ts`, `tests/e2e/{savedRooms,savedTab,houses}.spec.ts`

**Interfaces:**
- Consumes: `Clip.others`, `Clip.boards` (Task 7).
- Produces:

```ts
// roomMap.ts
/** The clip's floors as small maps, ground floor (else the one nearest to it) first. Each has `floor.level`, and an `origin` that lays it right over the first. */
export function mapsOfClip(clip: Clip, level: number, name: string, sizeOf: SizeOf): MapDoc[];
/** Back again: the first is the clip, the rest its `others`. */
export function clipOfMaps(docs: MapDoc[]): Clip | null;
// roomFile.ts: RoomInfo.floors?: number;  the first map as today, the others under floors/<level>/
export function writeRoom(docs: MapDoc[], art, info, picture): Uint8Array;
export function readRoom(file: Uint8Array): { docs: MapDoc[]; userAssets: Map<AssetId, StoredAsset> };
export const ROOM_FORMAT = 2;
// dialogs.ts
export function showSaveRoomDialog(suggested: string, floors?: { count: number; all: boolean }): Promise<{ name: string; all: boolean } | null>;
```

- [ ] **Step 1: Write the failing tests**
  - A room with one floor: the file is the same, byte for byte, as 0.14.0 writes (a hash taken on main before the change). A house: format 2, `floors: 3`, and 0.14.0's `readRoomInfo` rule (format above 1) calls it newer.
  - There and back for the inn saved from its ground floor and from its upper floor: the ground floor is in the hand; `sameClip` on all three; stairs match when set down. A house of cellars only: the highest is in the hand.
  - Pictures of the GM's own that only the upper floor uses are in the file, and come along when set down in another project; one that can't be read is left out and counted.
  - Damaged: a floor's `map.json` missing, a level twice, level 0 twice, `floors: 3` with two in it → 'damaged', and it can't be taken. Format 3 → 'newer', left alone.
  - Renaming keeps all floors.
  - Browser: "Which floors" is there only with "All its floors" possible, on "All 3 floors" when ticked; "Only this one" saves one. The suggested name is "House". The tile says "12 × 6, 3 floors", for screen readers "12 by 6 squares, 3 floors".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Art is stored once for all floors.
- [ ] **Step 4: Run** those and `savedRooms savedTab`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: save a house with all its floors".

### Task 9: A ready-made house

**Files:**
- Modify: `src/rooms/readyRooms.ts`, `src/ui/savedTab.ts`, `tools/rooms/pictures.mjs`
- Create: `src/assets/rooms/crossing-inn.webp` (made by that tool)
- Test: `tests/unit/rooms/readyRooms.test.ts`, `tests/e2e/savedTab.spec.ts`

**Interfaces:**
- Consumes: `houseOf`, `copyHouse`, `mapsOfClip`.
- Produces: `ReadyRoom.others?(): MapDoc[]` and `ReadyRoom.floors?: number`, beside `build()`, which stays the ground floor; `PackRoomTile` stays as it is.

- [ ] **Step 1: Write the failing tests**
  - "Crossing Inn", first in Ready-made, 12 × 6, 3 floors, found by "inn", "tavern" and "house"; the same every time it is built, art of the app only; the inn's house without its yard, wood or road.
  - Set down on a new map: three floors, all stairs match, the bar below, bedrooms above.
  - The other ten are as they were.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** from the template itself, so that there is one inn. Make its picture and look at it.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** "feat: a ready-made house with three floors".

### Task 10: Sending a room

**Files:**
- Create: `src/rooms/sentRoom.ts`, `tests/unit/rooms/sentRoom.test.ts`
- Modify: `src/platform/types.ts`, `src/platform/web.ts`, `src/platform/tauri.ts`, `src/rooms/savedRooms.ts`, `src/ui/savedTab.ts`, `src/ui/libraryPanel.ts`, `src/ui/projectActions.ts`
- Test: `tests/unit/rooms/savedRooms.test.ts`, `tests/unit/platform/tauri.test.ts`, `tests/unit/ui/projectActions.test.ts`, `tests/e2e/savedTab.spec.ts`

**Interfaces:**
- Consumes: `readRoom`, `ROOM_FORMAT` (Task 8).
- Produces:

```ts
export const ROOM_FILTER = { name: 'Saved room', extensions: ['maproom'] };
// platform/types.ts
openFiles(filter: FileFilter): Promise<{ name: string; data: Uint8Array }[]>;   // [] when cancelled
// savedRooms.ts
bytes(key: string): Promise<Uint8Array>;
addFile(data: Uint8Array): Promise<SavedRoom>;   // rejects with SentRoomError
// sentRoom.ts
export class SentRoomError extends Error {}
/** The file ready to keep: its label read strictly, its name on one line of at most 60 letters. */
export function checkRoomFile(data: Uint8Array): { info: RoomInfo; picture: Uint8Array | null; docs: MapDoc[] };
export const roomFileName: (name: string) => string;   // "Crossing Inn.maproom"
```

- [ ] **Step 1: Write the failing tests**
  - Saved as a file and added to an empty Library: the same room, with own and pack pictures. Added twice: "Crossing Inn" and "Crossing Inn 2". It lists first.
  - `roomFileName`: letters no file name can have become a space; `CON`, an empty name and a name of dots → "Room.maproom".
  - Refused, Library unchanged: "Notes.txt isn't a saved room", a renamed picture, a `.battlemap` without a label, a project; "is damaged" for a cut-off zip, a missing map, a wrong floor count, a level twice; "was made by a newer version of Map Maker. Update the app, then add it again."
  - A name of 5,000 letters is cut to 60; `<b>x</b>` is shown as those letters; a size that isn't a number → damaged; the size shown comes from the map when the label lies.
  - Three files, the second damaged: two are added, one message names the third. The disk full: "Could not add the room", nothing listed.
  - "Open…" and "Import map…" with a `.maproom`: "This is a saved room. Add it in the Library, under Saved." The project stays.
  - Browser: **Save as file…** is in the menu of sound rooms only, not of Ready-made and pack rooms; **Add from file…** stands beside "Art packs…" in the Saved tab only, also when there is no room yet.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The file is the one the app keeps, as it is. The tab's own guard runs both, so that neither starts while another is running.
- [ ] **Step 4: Run** the same and `library`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: send a saved room as a file".

### Task 11: Final check and release

**Files:**
- Modify (app): version 0.15.0 in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`; `README.md`
- Modify (site, branch `changelog-0.15.0`): `content/changelog/0.15.0.md`, `content/guide.md`, `content/testing.md`, the features page

- [ ] **Step 1:** With 0.14.0's code (a worktree at `b40e51a`): open a project with a moved scatter area and a moved house, save it there, open it here: whole. Its Library with a saved house: "Made by a newer version", and the file is untouched. Remove the worktree.
- [ ] **Step 2:** All twelve templates and the Swallowed Temples pack: each house with floors picked, moved, turned, mirrored, cut and pasted; stairs match, and the pictures are looked at (inn and temple, all floors, before and after).
- [ ] **Step 3:** Raise the version. Run the whole suites: app `npm run typecheck`, `npm test`, `npm run build`, all browser tests, then the speed tests alone; site all three. Random actions with houses among them (move, turn, copy, cut, paste, delete, undo, redo, from any floor; seeds as before, 30 s each).
- [ ] **Step 4:** The site's pages. Three known limits go: scatter can't be copied, rooms can't be sent, a house is moved one floor at a time. New checklist: move the inn and export its floors to Roll20; send a house from Windows to a Mac and back; set the ready-made inn down on a map of your own.
- [ ] **Step 5:** "Build installers" on the branch. Expected: both installers and signed update files.
- [ ] **Step 6:** The whole-branch review by one fresh reviewer, with Review Focus. Fix Critical and Important findings, each with a test that failed first; run the suites again.
- [ ] **Step 7:** Push both branches; GitHub's checks green on each. Ask the user for one yes to merge `whole-houses` into the app's main, and `changelog-0.15.0` into the site's main after the release is out.
- [ ] **Step 8:** Merge, wait for main's own checks, then give the release description together with "publish now". Afterwards: the tag on the right commit, installers attached, `/api/update` says 0.15.0 and its files match, the change log live, the Discord note.

## Decided here, not in the design

- A group with a scatter area in it turns by quarters, as with a wall: turned by 15 degrees, its shape would fray a little each time.
- Select all, and Delete after it, now take scatter areas too.
- "Delete them too" makes one step of both deletes. The button goes as soon as something else is done.
- Deleting a floor forgets shared steps that are undone at that moment; those that are done stay, without that floor.
- While dragging, only the open floor's outline is shown. It stops where another floor would leave its map.
- On floors that aren't open, a pasted house goes on the topmost open object layer that players see and on the topmost open painted layer.
- A house that only stays (nothing goes along) shows the line that says so, without a tick box.
