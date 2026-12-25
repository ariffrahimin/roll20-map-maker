# Easier controls (0.8.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GM who has never seen the app builds a furnished two-room house without reading help, as version 0.8.0.

**Architecture:** One function answers "what is under the pointer" for clicks, hover and Alt-click. Doors get ids that name their place, as roofs do. A room's side moves by squares changing hands, and the walls follow from that. Previews are small additions to `ToolContext`, drawn by the renderer and never stored in the map.

**Tech Stack:** TypeScript, PixiJS 8, Vite, Vitest, Playwright 1.63, Tauri 2.

**Spec:** `docs/superpowers/specs/2026-12-25-easier-controls-design.md`

## Global Constraints

- Work on branch `easier-controls` (app) and `changelog-0.8.0` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No session model names anywhere else.
- No new dependency, no new art, no OpenArt or Gemini calls. No `structuredClone` in `src/`.
- The file format stays version 2, and files go both ways between 0.7.1 and 0.8.0. Nothing drawn under the pointer reaches an export or a saved file.
- Each act is one undo step, and Undo brings back the selection that went with it. Steps that change ids go through `ctx.applyPlaced`, which remembers both selections.
- Locked and hidden layers stay as they are; an act that needs one says which.
- Hover costs at most 8 ms a move on a full 100×100 map.
- Every new `ToolContext` method is added to `src/app.ts` and to `tests/unit/editor/fakeCtx.ts`, which records its last value.
- Each test is seen failing for the right reason before its fix. An old test that states a rule the spec changes is changed to the spec, and the commit says so. Playwright: `--trace off`, one run at a time.

## Review Focus

1. Undo, Redo, a locked layer, a map switch or a size change while something is in the hand, hovered or half dragged: no preview stays behind, and nothing lands on the wrong map. (Tasks 5, 7 and 10)
2. Sides of odd rooms: L and U shapes, a room round a courtyard, one square deep, a side at the map's edge, one side along three neighbours, hand-drawn walls on top. (Task 4)
3. A door's id after another door joins its wall, after Undo, and after the wall is rebuilt: it names the same door or nothing, never another one. (Task 1)
4. Keys pressed in a text box, a list, a slider, an open window or the start screen: Delete, [ ], Ctrl+A and Ctrl+0 never reach the map from where they mean something else. (Task 8)
5. A picture that arrives late, a theme change, or an export while the screen rests: the map never stays stale or white. (Task 9)

---

### Task 1: Doors and lights are things of their own

**Files:**
- Create: `src/model/openings.ts`, `src/editor/hit.ts`
- Modify: `src/editor/tools/selectTool.ts`, `src/model/selection.ts`, `src/model/layers.ts` (`layerOfItem`), `src/model/deleteItems.ts`, `src/model/mapSize.ts` (`keptAfterSize`), `src/app.ts` (`itemExists`, `take`), `src/render/mapRenderer.ts` (`drawSelection`), `src/ui/propertiesPanel.ts`
- Test: `tests/unit/model/openings.test.ts`, `tests/unit/editor/hit.test.ts`, `tests/unit/editor/selectTool.test.ts`, `tests/e2e/doors.spec.ts`

**Interfaces:**
- Produces, in `openings.ts`:

```ts
export interface Opening { id: string; wallId: string; index: number; kind: Exclude<WallKind, 'wall'>; a: Vec2; b: Vec2 }
/** `opening:<wall id>@<x>,<y>`: the middle of the door, window or opening, rounded to 6 places. */
export function openingId(w: Wall, index: number): string;
export function openingById(doc: MapDoc, id: string): Opening | null;
export function closeOpening(doc: MapDoc, id: string, newId: () => string): Command | null;
/** The walls with it slid by `d`, and its id then. */
export function slideOpeningTo(doc: MapDoc, id: string, d: Vec2, free: boolean): { walls: Wall[]; id: string } | null;
```

- Produces, in `hit.ts` (`hitObject`, `hitAreaProp`, `hitPath` and `hitSegment` move there; importers and tests follow):

```ts
export type Hit =
  | { kind: 'roof' | 'light' | 'object' | 'opening' | 'area' | 'path'; id: string }
  | { kind: 'corner'; id: string; refs: { wallId: string; index: number }[] }
  | { kind: 'wall'; id: string; index: number };
/** What lies under `p` on visible, unlocked layers, topmost first, worked out only as far as it is asked for. */
export function hitsAt(ctx: ToolContext, p: Vec2): Generator<Hit>;
export const hitAt = (ctx: ToolContext, p: Vec2): Hit | null => hitsAt(ctx, p).next().value ?? null;
```

The order is roof, light, object, corner, opening, wall, area, path. A light is hit within `max(0.16, 8 / pxPerSquare)` of its middle, the nearest first. A corner's `id` is its first wall's. `press` in SelectTool goes by `hitAt`.

An opening is only ever picked alone: a Shift-click on one adds or takes away its wall, as today. `pruneSelection` keeps opening ids whose opening exists on an open walls layer; `layerOfItem` gives the walls layer; `keptAfterSize` drops them.

`closeOpening` makes the segment `'wall'` and takes out its end points where they now lie in a straight run of wall. On a room wall, the pieces beside it join by `applyEdgeChanges` with that edge as plain wall of the same look; where a hand-drawn wall covers the edge, only the segment changes. `deleteItems` uses it.

`slideOpeningTo` slides along the whole straight stretch: on a room wall that means the room walls end to end with it that look the same and aren't crossed by another room edge, joined into one wall that keeps the door's wall id. Rebuilt walls come in pieces, one for the door alone, and there `slideOpening` has nowhere to go. A slide is live and lands through `applyPlaced`, from the old id to the new one.

Copy, Cut and Duplicate with only an opening picked say "A door can't be copied without its wall" (window, opening). The panel section is headed Door, Window or Opening, has a segmented Door/Window/Opening (`data-opening-kind`, uses `setSegmentKind`) and Delete. The renderer marks the opening's stretch.

- [ ] **Step 1: Write the failing tests.**

```ts
test('a door in a rebuilt wall still slides', () => {
  const doc = createMap({ width: 12, height: 12 });
  doc.walls = [['wall', 0, 3], ['door', 3, 4], ['wall', 4, 6]].map(([k, a, b], i) =>
    ({ id: `w${i}`, room: true, points: [{ x: 4, y: a }, { x: 4, y: b }], kinds: [k] }) as Wall);
  const r = slideOpeningTo(doc, 'opening:w1@4,3.5', { x: 0, y: 1.2 }, false)!;
  expect(r.id).toBe('opening:w1@4,4.5');
  expect(r.walls).toMatchObject([{ id: 'w1', kinds: ['wall', 'door', 'wall'] }]);
});
```

  Also: closing a door inside a wall leaves 2 points, at a wall's end leaves the corner there, and between two room walls leaves one wall. With doors A and B in one wall, picking A and undoing B's placement keeps A picked; undoing A's own placement picks nothing. Select tool: a click on a door picks only the door; Delete then leaves wall, and Undo brings back the door, picked; a drag slides it, and after Undo it is picked at its old place; Shift-click toggles the wall. A light on a table is taken at its dot, the table beside it. A locked lights layer lets the table through. E2e: the panel changes a door into a window and back, and deletes it.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/editor` and `npx playwright test doors --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test selectDrag clipboard tools mapSize --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: doors, windows and lights can be picked with Select`).

### Task 2: Picking what you mean

**Files:**
- Create: `src/model/roomPick.ts`
- Modify: `src/editor/tools/tool.ts`, `src/editor/tools/selectTool.ts`, `src/app.ts` (dblclick)
- Test: `tests/unit/model/roomPick.test.ts`, `tests/unit/editor/selectTool.test.ts`, `tests/e2e/boxSelect.spec.ts`

**Interfaces:**
- Consumes: `hitsAt`, `hitAt`.
- Produces: `roomsAt(doc: MapDoc, p: Vec2): number[]` (every room under the roof there, else the square's room, else none) and `pickRooms(doc: MapDoc, rooms: number[]): string[]` in `roomPick.ts`; `Tool.onDoubleClick?(e: ToolPointer): void`.

`pickRooms` gives the room walls on the rooms' outlines, the objects and lights whose middle is on their squares, and the paths that lie on them whole (smoothed, as `itemsInBox` tests them), on open layers.

Double-click acts when `hitAt` is a roof, a room wall, or nothing over a room's floor. On a wall it takes the room of the square under the pointer, else the one on the wall's other side. With Shift it adds to what is picked. A double-click on an object, a door or a light does nothing more than its clicks.

A press on a path or scatter area that isn't picked starts a box that remembers it: released within `DRAG_MIN` pixels it is picked (Shift toggles), dragged it is a box. Scatter areas never move, so a press on a picked one starts a box too. A picked path is grabbed as before.

Alt-click, released within `DRAG_MIN` pixels, picks what follows the picked thing in `hitsAt`, and starts again from the top after the last. When none of them was picked, the topmost counts as picked. Alt-drag does what it did.

- [ ] **Step 1: Write the failing tests.** `pickRooms` on `house()` equals what a box round that room picks, less what lies outside it; `wholeRooms(doc, pickRooms(doc, [1]))!.rooms` equals `[1]`, also for a room that shares walls on three sides. Double-click on floor, on a shared wall from each side, on a visible roof over two rooms (both), and on a bed (the bed only). A drag that starts on a river that isn't picked selects the crates in the box and leaves the river where it was; a click picks the river; a drag then moves it. Three Alt-clicks on a crate on a rug on a road give rug, road, crate. E2e: double-click a floor, drag, and the house moves with its furniture.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/editor` and `npx playwright test boxSelect --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test selectDrag paths scatter roomCopy --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: double-click picks a whole room, and rivers no longer get in the way`).

### Task 3: The panel for a room

**Files:**
- Create: `src/model/roomSettings.ts`
- Modify: `src/ui/propertiesPanel.ts`
- Test: `tests/unit/model/roomSettings.test.ts`, `tests/e2e/roomPanel.spec.ts`

**Interfaces:**
- Consumes: `wholeRooms`, `floorSlotFor`, `withRoofs`, `setWallLook`.
- Produces:

```ts
export function floorOf(doc: MapDoc, squares: Square[]): AssetId | 'mixed' | null;
export function setFloor(doc: MapDoc, squares: Square[], floor: AssetId): { command: Command; rect: GroundRect; layer: string } | { notice: string } | null;
export function roofOf(doc: MapDoc, squares: Square[]): RoofMaterial | 'mixed' | null;
export function setRoof(doc: MapDoc, squares: Square[], roof: RoofMaterial | null): Command | { notice: string } | null;
```

`floorOf` reads the middle of each square: the heaviest texture of the topmost visible paint layer that covers more than half there. `setFloor` paints whole squares on the topmost visible paint layer that has paint on them (else the base), so the change shows; a locked one gives its `blockedReason`, and a full one "All 8 ground slots are in use on NAME. Pick a texture already on the map." `setRoof` gives a notice when Roofs is locked, and works when it is hidden.

The section shows whenever the selection holds rooms whole, in place of the mixed one: headed "Room" or "2 rooms", then "8 × 6 squares" for one room, the summary of everything picked (`data-selection-summary`, as in the mixed section), Floor (`data-room-floor-now`), Roof (`data-room-roof-now`, with None), the wall rows, the turn row and Delete. "Mixed" is a disabled first choice, there only when it applies. The wall rows change the walls on the outlines only.

- [ ] **Step 1: Write the failing tests.** Floor of a one-texture room, of two rooms that differ (`'mixed'`), and of a room painted on an upper layer; `setFloor` there changes that layer and nothing outside the squares, and Undo restores the map. A locked layer and a full one give their notices. `setRoof` to slate, to none, locked and hidden. E2e: double-click a room, choose a floor and a roof, undo both; two rooms show "2 rooms" and Mixed; the selection stays after each change.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model` and `npx playwright test roomPanel --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test selectDrag roofs turn layers --trace off` — Expected: PASS. Look at the panel in both themes and with Large text.
- [ ] **Step 5: Commit** (`feat: change a finished room's floor, roof and walls`).

### Task 4: Moving a room's side, the rules

**Files:**
- Create: `src/model/roomSide.ts`
- Test: `tests/unit/model/roomSide.test.ts`

**Interfaces:**
- Consumes: `applyEdgeChanges`, `underHandDrawn`, `unitEdges`, `caveWithout`, `setRooms`, `setCave`, `paintGround`, `blockedReason`.
- Produces:

```ts
/** A straight side: the unit edges `from`..`to`-1 along line `at` ('v': x = at, 'h': y = at). */
export interface RoomSide { dir: 'h' | 'v'; at: number; from: number; to: number }
/** The whole side room wall `wallId` stands on; null when it isn't a room wall on a room's outline. */
export function sideOf(doc: MapDoc, wallId: string): RoomSide | null;
export function sideRange(doc: MapDoc, side: RoomSide): { min: number; max: number };
/** The rooms beside the line as they would be, and the size of the one that grows (else of the one that shrinks). */
export function sideShape(doc: MapDoc, side: RoomSide, by: number): { outline: RoomOutline; size: { w: number; h: number } };
/** `ids` names the walls that stand where the moved side is now. */
export function moveSide(doc: MapDoc, side: RoomSide, by: number, newId: () => string): Placed;
```

Rules:
- **The side.** Start with the wall's own edges. For each room beside them, add its whole straight run of outline on that line (same room on the same side, another owner across). Repeat until nothing is added. Each edge then has two different owners; 0 is the ground outside.
- **Moving by `n` > 0** gives, in each row, the `n` squares beyond the line to the owner before it. `n` < 0 is the mirror image.
- **How far.** In each row, only squares of the owner beyond the line are taken. A room keeps at least one of them in a row; free ground can go down to the next room or the map's edge. A step that leaves a room in more than one piece ends the range, too. `min` ≤ 0 ≤ `max`.
- **Walls.** What each edge of the old side was (kind and look, or no wall) goes to the same row of the new line. Where a wall stands there already, that wall stays, unless the moved one is a door, window or opening and the standing one is plain. An edge that is an outline before and after keeps its wall. A new outline edge at right angles to the side continues the edge one step behind it on the growing side: its look as plain wall, or none if that edge has no wall. If that isn't an outline edge, it takes the look of the side's first wall. Where only a hand-drawn wall closes an edge of the side, the new edge gets a room wall that looks like it, and the hand-drawn one stays.
- **Floor.** On every paint layer, each square that changes hands gets a copy of the weights of the square just behind the line in its row. A locked or hidden layer whose weights would change gives its `blockedReason`, and nothing moves.
- **Roof.** The same with roof codes. A locked Roofs layer refuses when a code changes; a hidden one sets `roofsHidden`.
- **Cave.** `caveWithout` for the squares that now belong to a room and didn't before.
- `by` outside the range is cut to it, and 0 changes nothing.

- [ ] **Step 1: Write the failing tests.**

```ts
test('a shared wall moves: one room grows, the other shrinks, and the door goes along', () => {
  const doc = twoRooms();                       // hall 0..4 × 0..5, bedroom 4..8 × 0..5, a door at x 4, y 2..3
  const side = sideOf(doc, wallAt(doc, 'v', 4, 0).id)!;
  expect(side).toEqual({ dir: 'v', at: 4, from: 0, to: 5 });
  expect(sideRange(doc, side)).toEqual({ min: -3, max: 3 });
  const before = snapshot(doc), h = new History(doc), p = moveSide(doc, side, 2, id) as Exclude<Placed, { notice: string }>;
  h.apply(p.command);
  expect(sizeOf(doc, 1)).toEqual({ w: 6, h: 5 });
  expect(sizeOf(doc, 2)).toEqual({ w: 2, h: 5 });
  expect(roomEdges(doc).find((e) => e.kind === 'door')).toMatchObject({ dir: 'v', x: 6, y: 2 });
  h.undo();
  expect(snapshot(doc)).toEqual(before);
});
```

  Also, one test each: an outer side growing (floor, roof, side walls with the look they had) and shrinking (the ground outside comes in); stopping at the next room, the map's edge and one square; a side along two neighbours moving whole; a neighbour longer than the room, so the ground outside gains or loses too; a staircase room that would split; a room round a courtyard closing it without a wall in the middle; a removed wall staying open; a door in a side wall going when its stretch goes; hand-drawn walls; a cave; a locked paint layer, and locked and hidden Roofs.
  Then random maps: 25 seeds of 30 steps on 14×14 (rooms added, erased and roofed, doors placed, sides moved within and beyond their range). After every step `checkRooms` passes, each room is one piece, a moved side changed only the rooms beside its line, and Undo gives back the same `snapshot`. The same again with room walls deleted now and then, where `checkRooms` can't be used: there every outline edge without a wall was open before or continues one that was.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/roomSide.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Work on one direction and mirror the others, so a rule is written once.
- [ ] **Step 4: Run** `npx vitest run tests/unit/model` — Expected: PASS. Run the random maps once with 500 seeds — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: rules for moving a room's side`).

### Task 5: Dragging a room's side

**Files:**
- Create: `src/editor/tools/sideDrag.ts`
- Modify: `src/editor/tools/selectTool.ts`, `src/editor/tools/tool.ts`, `src/app.ts`, `src/render/mapRenderer.ts`, `src/ui/styles.css`, `src/ui/propertiesPanel.ts` (Select's hint)
- Test: `tests/unit/editor/sideDrag.test.ts`, `tests/e2e/roomSide.spec.ts`

**Interfaces:**
- Consumes: Task 4's four functions, `hitAt`.
- Produces: `ToolContext.setPreviewLabel(l: { text: string; at: Vec2 } | null): void`, a small box beside grid point `at` that keeps its size at every zoom; `class SideDrag { start(e, wallId): boolean; move(e): void; land(): void; drop(): boolean }`.

A press on a room wall, without Shift or Alt, that is the only thing picked or isn't picked, takes hold of its side when `sideOf` finds one. The wall is selected at once, as today. After `DRAG_MIN` pixels the step is the pointer's movement across the side, rounded and cut to the range. The map stays as it is; `setPreviewCopy` shows the outline, and the label says "8 × 6". Release lands through `applyPlaced`, so the moved wall is picked. Esc drops it, and so do a changed map size and a map switch. Undo, Save or another tool ends it as a release would.

With Alt, or as part of a larger selection, walls move alone, as today. A room wall dragged with Alt alone moves by whole squares, whatever Snap says. The hint in the panel says "Drag a room's wall to make the room larger or smaller".

- [ ] **Step 1: Write the failing tests.** Press, move 2.4 squares, release: moved by 2, one undo step, the new wall is picked, and Undo picks the old one. Beyond the range it stops there. With Alt only the wall moves, by 2 whole squares, also with Snap off. A picked house is carried; two picked walls move alone. Esc, a move back to the start, and a wall whose walls layer is locked meanwhile leave the map untouched and no preview behind. E2e: drag the wall between two rooms and see both floors change; the label is there during the drag and gone after it; the same at 40 % zoom.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor` and `npx playwright test roomSide --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test selectDrag rooms wallStyles safety --trace off` — Expected: PASS. An old test that says dragging a room's wall leaves the floor is changed to the spec.
- [ ] **Step 5: Commit** (`feat: dragging a room's wall makes the room larger or smaller`).

### Task 6: Rooms, walls and roads forgive

**Files:**
- Create: `src/model/roomBox.ts`
- Modify: `src/model/geometry.ts` (`snapPoint`), `src/model/openings.ts`, `src/editor/tools/roomTool.ts`, `wallTool.ts`, `pathTool.ts`, `brushTool.ts` (label), `tool.ts`, `src/app.ts` (`undo`), `src/render/mapRenderer.ts`, `src/ui/propertiesPanel.ts` (hints)
- Test: `tests/unit/model/roomBox.test.ts`, `geometry.test.ts`, `openings.test.ts`, `tests/unit/editor/roomTool.test.ts`, `wallTool.test.ts`, `pathTool.test.ts`, `tests/e2e/building.spec.ts`

**Interfaces:**
- Consumes: `setPreviewLabel`, `openingId`.
- Produces: `roomBox(doc: MapDoc, start: Vec2, end: Vec2): { from: Square; to: Square }`; `openingSpot(doc: MapDoc, p: Vec2, reach: number, kind: WallKind): { wallId: string; index: number; a: Vec2; b: Vec2 } | null`; `Tool.takeBack?(): boolean` ("drops the last point being drawn; false when nothing is being drawn"); `ToolContext.setPreviewDot(p: Vec2 | null): void`.

**Rooms.** For each axis of `roomBox`: an end of the drag within 0.4 of a grid line counts as on it when a room's outline runs on that line somewhere along the box's other axis. A box from line L starts with the square on the side the drag goes to, and one to L ends before it. It is always at least one square. The preview, the label and the room use the same box. Erasing keeps the squares under the pointer. A press released within 4 screen pixels makes nothing; with Alt it still erases its square.

**Walls.** `snapPoint` rounds to the nearest grid crossing unless `free`; corner drags use it, too. A dot shows where the next point lands, also before the first. With 3 or more points, a click on the first one closes the wall and finishes it.

**Doors.** The reach is `min(0.45, max(0.2, 10 / pxPerSquare))`, and the nearest wall wins, as in `hitSegment`. `openingSpot` gives the stretch from `openingSpan`, or the whole segment when it is short; null when it is of that kind already. With Door, Window or Opening chosen, that stretch shows under the pointer through `setPreviewWall`; with Wall chosen, a door, window or opening shows as wall there, except within `OPENING_END` of its ends. A click does what is shown, through `applyPlaced`, and picks the new door. Elsewhere: "Click a wall to put a door in it", "Click a wall to put a window in it", "Click a wall to make an opening". Door and Window no longer draw walls of their own.

**Taking back.** `takeBack` in Walls, Rooms (Shape) and Paths drops the last point; with one left it drops the drawing. Undo and the `delete` action call it while something is being drawn. The first point of a drawing clears the selection.

**Paths.** With a finished path picked, a click on empty ground clears the selection and counts as the first point of the next. Rectangle in Paint shows its size.

- [ ] **Step 1: Write the failing tests.**

```ts
test.each([
  [[4.2, 1.5], [7.5, 3.5], [4, 7]], [[3.8, 1.5], [7.5, 3.5], [4, 7]],   // just inside and just outside the old room: a neighbour
  [[3.5, 1.5], [7.5, 3.5], [3, 7]],                                     // clearly inside: joins
  [[7.5, 1.5], [3.7, 3.5], [4, 7]], [[7.5, 1.5], [4.3, 3.5], [4, 7]],   // ending at the wall
])('a box from %j to %j beside a room that ends at x = 4 covers columns %j', (a, b, [x0, x1]) => {
  const r = roomBox(roomTo4(), at(a), at(b));
  expect([Math.min(r.from.x, r.to.x), Math.max(r.from.x, r.to.x)]).toEqual([x0, x1]);
});
```

  Also: a start above a taller neighbour still snaps to its wall; a start on both lines of a corner; a box along a wall is one square wide; a map without rooms gives the squares as today; roofing a finished house from 0.3 outside to 0.3 outside. Room tool: a click makes nothing, and Alt-click erases one square. Walls: 2.4, 3.6 gives 2, 4; Alt keeps 2.4, 3.6; closing with the fourth click gives 4 segments; Backspace and Undo each take one point. Doors: a click 0.3 square off at 30 px a square hits, and 0.5 doesn't; the ghost and the door placed are the same stretch; a click on a door with Wall chosen closes it; a click on grass with Door chosen adds nothing and says so. Paths: finish, then two clicks and Enter make a second road. E2e: two rooms side by side drawn with sloppy starts, and a door between them.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/editor` and `npx playwright test building --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Redraw a preview only when it changes: drawing the walls is the costly part of a move.
- [ ] **Step 4: Run both, then** `npx playwright test rooms roofs tools paths caves safety --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: rooms side by side, doors and walls land where they are meant`).

### Task 7: The object in your hand

**Files:**
- Create: `src/editor/tools/placing.ts`, `src/ui/libraryDrag.ts`
- Modify: `src/editor/tools/selectTool.ts`, `tool.ts`, `src/app.ts`, `src/render/mapRenderer.ts`, `src/ui/libraryPanel.ts`, `src/ui/styles.css`
- Test: `tests/unit/editor/placing.test.ts`, `tests/e2e/placing.spec.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Produces: `SelectTool.startPlacing(asset: AssetId): void` (calls `onPlacingChange`; `placeAsset` stays readable and settable); `ToolContext.setPreviewObject(o: Pick<PlacedObject, 'asset' | 'pos' | 'rotation' | 'scale' | 'flipX'>[] | null): void`, drawn at half strength above the objects; `Tool.onPointerLeave?(): void`; `App.dropAsset(asset: AssetId, at: { x: number; y: number }): void`, in window pixels.

`placing.ts` holds the armed asset with its rotation, scale, mirror and place, and what a press adds: a windmill brings its sails, in the preview too. Turn right, Turn left, Bigger, Smaller and Mirror change it by the same steps, limits and direction as a placed object, and leave the selection alone. Shift-placing keeps them; another asset, or arming again, starts afresh. The preview hides when the pointer leaves the map, and ends with placing, Esc, another tool, map or size.

Dragging in the Library: a mouse or pen press on an object tile that moves 4 pixels arms the object and shows its picture beside the pointer until it is over the map, where the preview takes over. Release over the map places it once, picks it and disarms; release elsewhere, or Esc, disarms and adds nothing. The click that follows a drag doesn't arm. Textures don't drag, and touch still scrolls the list.

Library tabs: picking Paint shows Textures with the current one marked, and picking Select shows Objects; both clear the search when the tab changes. Other tools leave the tab alone.

- [ ] **Step 1: Write the failing tests.** The preview is at the place, turn and size the object then has, for: plain, Alt, turned twice, bigger, mirrored, the windmill. Turning doesn't touch the object placed before. Two Shift-placings share a turn; another asset is upright again. The hint "Click the map to place the object" shows when a tile is clicked. E2e: drag a tile onto the map (one object, picked, nothing armed); let go over the Layers panel (nothing); drag 2 pixels (a click, armed); right after a drag, the same tile still arms with a click. Paint shows Textures, V shows Objects. The preview isn't in an exported picture.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor` and `npx playwright test placing library --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test ui tools buildings versions turn --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: see an object before placing it, and drag it from the Library`).

### Task 8: The same keys everywhere

**Files:**
- Create: `src/editor/picked.ts`
- Modify: `src/editor/keymap.ts`, `keyEdits.ts`, `src/app.ts`, `src/editor/tools/selectTool.ts`, `brushTool.ts`, `scatterTool.ts`, `caveBrush.ts`, `lightTool.ts`, `pathTool.ts`, `src/ui/topBar.ts`, `src/ui/statusBar.ts`, `src/ui/propertiesPanel.ts` (hints), `src/model/commands.ts`
- Test: `tests/unit/editor/picked.test.ts`, `keymap.test.ts`, `keyEdits.test.ts`, `brushTool.test.ts`, `scatterTool.test.ts`, `tests/e2e/shortcuts.spec.ts`, `tests/e2e/ui.spec.ts`

**Interfaces:**
- Consumes: `Tool.takeBack`, `placing.ts`.
- Produces: `actOnPicked(ctx: ToolContext, action: ActionId): boolean` (turns, mirror, size, order and Delete of what is picked); actions `'fit' | 'zoom-actual' | 'zoom-in' | 'zoom-out'` (group Map) and `'select-all'` (group Fixed); `App.fitMap()`, `App.zoomTo(zoom: number)` about the middle of the view, `App.selectAll()`; `canReorder(doc: MapDoc, id: string, dir: 'up' | 'down'): boolean`.

- **Order of a key press:** the active tool first; if it doesn't take it, `actOnPicked`; for Esc, clearing the selection. The Lights and Paths tools' own Delete goes. A held key turns by 15° steps but not by quarters, as in Select now.
- **[ and ]:** Paint changes the pencil 1 to 3 by 1, and the soft brush 0.25 to 10 by 0.25; Scatter 0.5 to 10 by 0.5; Cave as now. Rectangle and Fill take the key and do nothing. The circle and the panel follow at once. The labels become "Bigger (object or brush)" and "Smaller (object or brush)".
- **First keys:** Fit map `mod+0`; Actual size `mod+1`; Zoom in `mod+=` and `mod++`; Zoom out `mod+-`; Select all `mod+a`, which leaves `RESERVED`.
- **Select all** ends what is being drawn as a tool change does, goes to Select, disarms, and picks `itemsInBox` of the whole map. On the start screen and in a window it does nothing; in a text box it picks the text. Edit menu: "Select all".
- **View menu:** Fit map, Actual size, Zoom in, Zoom out, above the themes. The zoom number becomes a button with a menu: Fit map, 50%, 100%, 200%.
- **Space and Enter** go to a focused button when it matches `:focus-visible`; otherwise as now.
- **Order:** Bring forward and Send back leave out objects that `canReorder` says can't move; with none left there is no undo step.

- [ ] **Step 1: Write the failing tests.** With a crate and a light picked, in each of the seven tools: Delete removes both in one step, R turns the crate, Esc clears the selection. With a wall half drawn, Delete takes back its point and the crate stays; when it was the last point, the next Delete removes nothing. Brush limits at both ends. A GM who gave `mod+0` to Paint keeps it, and Fit map has no key. `mod+a` can't be given away, and the message names Select all. Send back on the lowest adds no step; on two of three it moves those that can. E2e: Ctrl+A on the map, in the Name box and on a slider; Tab to a button and Space presses it, a mouse click on it and Space moves the map; Ctrl+0 after a pan equals Fit map in the menu; the zoom number's menu sets 200 %.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor tests/unit/ui` and `npx playwright test shortcuts ui --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test settings tools scatter paths caves turn safety --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: Delete, turning, brush size and zoom work the same in every tool`).

### Task 9: Sharp, restful and easy to see

**Files:**
- Create: `src/render/awake.ts`, `src/render/marks.ts`
- Modify: `src/render/mapRenderer.ts`, `src/render/textures.ts`, `src/app.ts`, `src/ui/theme.ts`, `src/settings/settings.ts`, `src/ui/settingsWindow.ts`, `src/ui/shell.ts`, `tests/e2e/perf.spec.ts` (`measure`)
- Test: `tests/unit/render/awake.test.ts`, `marks.test.ts`, `tests/unit/settings/settings.test.ts`, `tests/e2e/sharp.spec.ts`, `tests/e2e/theme.spec.ts`

**Interfaces:**
- Produces: `class Awake { wake(now: number): void; due(now: number): boolean }`: due on every frame until 300 ms after the last `wake`, then once every 500 ms; `MapRenderer.wake()`, `setSharp(on: boolean)`, `framesDrawn: number`; `strokeMarked(g: Graphics, draw: (g: Graphics) => void, px: number, line: number, edge: number): void`; theme fields `mark` and `markEdge`; setting `sharpMap: boolean`, first `true`.

**Sharp.** Resolution `min(2, devicePixelRatio)`, or 1 with the setting off, with `autoDensity`. It follows a move to another screen. A `ResizeObserver` on the map's holder gives the size, in place of `resizeTo`. The view keeps its middle.

**Rest.** Pixi's own drawing is taken off the ticker. Each frame compares the view with the last one drawn and asks `due`; if so it runs `tick()` and draws. Every public method of the renderer that changes the picture calls `wake`, and so do a texture that arrives, a changed theme, size or resolution, and the window coming back into view. Export draws by itself and isn't affected.

**Marks.** What is picked gets a 2-pixel line in `mark` over a 5-pixel one in `markEdge`, at every zoom, for objects, lights, walls, doors, paths, areas and the selection box. Light theme: `#9c2e1b` and `#ffffff`. Dark theme: `#f39a62` and `#000000`; its accent alone gives 2.94:1 on flagstone.

- [ ] **Step 1: Write the failing tests.** `Awake`: due at 0, 100 and 299 ms after a wake, not at 301, again at 500 after the last frame. Contrast: for the mean colour of each ground and roof texture in `src/assets/starter`, the better of `mark` and `markEdge` gives at least 3:1, in both themes. The setting is read, saved, and falls back to `true`. E2e with `deviceScaleFactor: 2`: the canvas has twice the pixels, `pixelAtGrid` reads the same colours, and the setting halves it at once; with 3 it stays at 2. Text size Large and a narrower window: the canvas fills its holder. After 1 s of nothing, 2 s add at most 6 frames; then a paint stroke, a panel change, Undo, a theme change, an imported texture and a zoom each show at once.
- [ ] **Step 2: Run** `npx vitest run tests/unit/render tests/unit/settings` and `npx playwright test sharp theme --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test render layerRender shadows restyle settings export layout --trace off` and, alone, `npx playwright test perf --trace off` — Expected: PASS.
- [ ] **Step 5: Look** at a picked object, wall, road and house on grass, flagstone, sand, snow and solid rock, in both themes, at 30 % and 200 %.
- [ ] **Step 6: Commit** (`feat: a sharp map that rests, and marks that show on any ground`).

### Task 10: What a click will take

**Files:**
- Modify: `src/editor/tools/tool.ts`, `selectTool.ts`, `brushTool.ts`, `wallTool.ts`, `roomTool.ts`, `lightTool.ts`, `scatterTool.ts`, `pathTool.ts`, `src/app.ts`, `src/render/mapRenderer.ts`
- Test: `tests/unit/editor/hover.test.ts`, `brushTool.test.ts`, `tests/e2e/hover.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: `hitAt`, `sideOf`, `strokeMarked`, `Tool.onPointerLeave`.
- Produces: `ToolContext.setHover(id: string | null): void`; `Tool.cursor?(): string`, asked after each move, press, release, key and tool change; `PreviewLook` gains `'brush'`, an outline without a fill.

In Select, with nothing held, the thing `hitAt` finds gets a 1-pixel outline unless it is picked. Cursors in Select: `move` over what is picked and can move, `ew-resize` or `ns-resize` over a room's side, `pointer` over anything else that can be picked, `default` over nothing, `crosshair` with an object in hand. The other tools have `crosshair`. Holding the map-moving key still shows the hand.

Pencil outlines the 1, 2 or 3 squares it would paint, from the same function that paints them; Soft brush shows its circle. Both follow [ and ].

Hover is worked out once per pointer event at most, and not at all when the pointer's place and the map's `history.revision` are as they were. It goes when the pointer leaves, a gesture starts, or the tool, map, size or layers change.

- [ ] **Step 1: Write the failing tests.** Hover names what a click then picks, for each kind of `Hit`, and nothing for a locked layer. It is null during a drag, after the pointer left, after Undo took the thing away, and in every other tool. The cursors above. The pencil outline equals the squares painted, for all three sizes and at the map's edge. Speed: hovering over a full 100×100 map (its walls, 500 objects, 30 paths, a forest) adds under 8 ms a move, and so does the door ghost in Walls.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor` and `npx playwright test hover --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** If the speed test fails, find the slow part with a profile first.
- [ ] **Step 4: Run both, then** `npx playwright test tools boxSelect doors roomSide placing --trace off` and, alone, `npx playwright test perf --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: outlines and pointers show what a click will do`).

### Task 11: Release 0.8.0

**Files:**
- Modify (app): `README.md`, `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry)
- Create (site, branch `changelog-0.8.0`): `content/changelog/0.8.0.md`; modify `content/tester-guide.md` and `index.html` where they describe the controls

- [ ] **Step 1: Do the spec's task by hand** in the built app: from a blank map a two-room house with a roof, two doors, a bed and a torch, with the mouse only and then with keys. Write down each place where the next step isn't clear, and fix it or tell the owner. Then go through every point of the spec's sections 1 to 6.
- [ ] **Step 2: Set the version** to 0.8.0. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 3: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, `npx playwright test --trace off` (perf alone, last), and the testers' random-actions script (`audit/qa1`) — Expected: all pass. Open a map saved by 0.8.0 with a build of tag v0.7.1, and the other way round. Push; CI must be green, and any red run is looked into.
- [ ] **Step 4: Whole-branch review** with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 5: Run the Build installers workflow** on the branch and give the owner the test version. One person on Windows and one on a Mac with a Retina screen try: is the map sharp and smooth, does it stay cool when left alone, does the trackpad zoom as before, does Cmd+A pick everything on the map (the Mac's own Edit menu may take it), and can they build the house without help.
- [ ] **Step 6: Write the change log page,** and update the guide and the landing page. Run the site's checks — Expected: pass. Push.
- [ ] **Step 7: Ask the owner** to approve merging `easier-controls` to the app's main, and `changelog-0.8.0` to the site's main once 0.8.0 is out.
- [ ] **Step 8: Only when main says 0.8.0 and main's own CI is green,** tell the owner "publish now" with the plain-text release description in the same message.
- [ ] **Step 9: After they publish:** check the tag's commit, watch the build, check `latest.json`, merge the site branch, look at the live pages, then give the Discord note.
