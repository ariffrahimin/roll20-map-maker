# Roads and Wilds (0.5.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship copying of whole rooms (floor, roof and walls), 21 outdoor props and a river-crossing template as version 0.5.0.

**Architecture:** Which rooms are whole, what their floor looks like and what setting them down changes are pure functions over `MapDoc` in `src/model/`, tested without a browser. A `Clip` gains an optional `rooms` part. When it has one, `App` hands the paste to `SelectTool`, which shows an outline under the pointer and calls back on a click. The art goes through the existing pipeline, with OpenArt supplying the raw pictures.

**Tech Stack:** TypeScript, PixiJS 8, Vite, Vitest (node environment), Playwright 1.63, sharp, OpenArt (Nano Banana Pro) through its connector.

**Spec:** `docs/superpowers/specs/2026-12-23-roads-and-wilds-design.md`

## Global Constraints

- Work on branch `roads-and-wilds` (app) and `changelog-0.5.0` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No session model names anywhere else.
- **OpenArt:** 40 credits a picture (Nano Banana Pro, 1K or 2K), saved in "Personal Project" with no folder. Stop and ask the owner before the total spent on this pack passes **1,600** credits. No Gemini calls unless the owner agrees (132 of 300 used).
- Props are 256 px per square; the new art adds at most 3 MB.
- Map format stays version 2, unchanged. No new dependencies.
- Undo: every paste, cut, delete and duplicate is one step. Nothing on a locked layer is ever changed; nothing on a hidden layer is, except roofs of whole rooms.
- Playwright: `--trace off`, one run at a time. App test build: `npx vite build --mode test`, preview on 4173.

## The outdoor pieces

Kind names, labels and footprints, used by every task. All have `group: 'Outdoors'`; `pine` has two versions, the rest one.

| Kind | Label | w×h | Kind | Label | w×h |
|---|---|---|---|---|---|
| `wooden-bridge` | Wooden bridge | 5×2 | `covered-wagon` | Covered wagon | 2×4 |
| `stone-bridge` | Stone bridge | 5×3 | `hay-bale` | Hay bale | 1×1 |
| `jetty` | Jetty | 3×1 | `woodpile` | Woodpile | 2×1 |
| `rowboat` | Rowboat | 1×3 | `pine` | Pine | 2×2 |
| `fence` | Fence | 2×1 | `dead-tree` | Dead tree | 2×2 |
| `gate` | Gate | 2×1 | `fallen-log` | Fallen log | 3×1 |
| `signpost` | Signpost | 1×1 | `stump` | Stump | 1×1 |
| `tent` | Tent | 2×2 | `reeds` | Reeds | 1×1 |
| `large-tent` | Large tent | 4×3 | `standing-stone` | Standing stone | 1×1 |
| `bedroll` | Bedroll | 1×2 | `gravestone` | Gravestone | 1×1 |
| `cart` | Cart | 2×3 | | | |

`tree`, `bush`, `rock`, `well` and `campfire` also get `group: 'Outdoors'`; their ids and pictures stay.

## Review Focus

1. The Roofs layer is hidden while the GM furnishes: copy, paste, cut and delete of a whole room must still handle its roof. (Tasks 1 and 3)
2. Setting a copy down partly over the room it was copied from: the copy is whole, and the rest of the original keeps a closed outline. (Task 3)
3. A house of several rooms with inner doors and shared walls: every door survives, and no wall is doubled or lost, in the copy and in rooms that stay. (Tasks 1 and 3)
4. Another map whose paint layer holds other textures in other places, or has none free: the floor shows the right textures, or nothing is pasted and the GM is told. (Tasks 2 and 3)
5. Esc, another tool, undo, a save, autosave or a map switch while the outline is up must leave the map and its undo history as they were; a save must not drop the outline. (Task 4)

---

### Task 1: Whole rooms, and deleting them

**Files:**
- Create: `src/model/wholeRooms.ts`
- Modify: `src/model/roomWalls.ts`, `src/model/deleteItems.ts`, `src/app.ts`, `src/editor/tools/selectTool.ts`, `src/ui/propertiesPanel.ts`
- Test: `tests/unit/model/wholeRooms.test.ts`, `tests/unit/model/roomWalls.test.ts`, `tests/unit/model/deleteItems.test.ts`

**Interfaces:**
- Produces:

```ts
// roomWalls.ts
export type WallEdge = Edge & { kind: WallKind; look: Pick<Wall, 'style' | 'thickness'> };
/** Unit edges of a wall on grid lines with integer corners; null otherwise. (Today's `unitEdges`, exported.) */
export function unitEdges(w: Wall): WallEdge[] | null;
/** `added` may carry a kind and look; such an edge replaces a room edge already there. */
export function applyEdgeChanges(walls: Wall[], added: (Edge | WallEdge)[], removed: Edge[], newId: () => string, look?: WallLook): Wall[];

// wholeRooms.ts
export interface WholeRooms {
  /** Room ids in `doc.rooms.ids`, ascending. */
  rooms: number[];
  /** Their squares, row by row. */
  squares: Square[];
  /** Ids of the room walls with an edge on their outlines. */
  walls: string[];
}
/** The rooms whose walls are all among `ids`; null when there are none. */
export function wholeRooms(doc: MapDoc, ids: string[]): WholeRooms | null;

// deleteItems.ts
export function deleteItems(doc: MapDoc, ids: string[], newId: () => string): Command | { notice: string } | null;
```

Rules:
- A room is whole when at least two room walls (`room: true`) have an edge on its outline and all such walls are in `pruneSelection(doc, ids)`. An outline edge where the GM deleted the wall or drew one by hand doesn't count against it.
- Deleting with whole rooms in the selection: their squares go through `planRoomChange(..., 'erase')`, so the room, its roof and the walls only it uses go, and a wall shared with a room that stays is kept with its door. Every other selected item goes as today. It is one `batch`; painted ground is untouched.
- When a whole room has a roof and the Roofs layer is locked, the result is `{ notice: 'Roofs is locked' }` (the layer's own name). A hidden Roofs layer doesn't matter.
- The Delete key, the panel's Delete and Cut all show the notice and keep the selection when they get one.

- [ ] **Step 1: Write the failing tests.**

```ts
const house = () => new MapBuilder('H', 24, 20, 'grass')
  .room(2, 2, 6, 6, { floor: 'wood-planks', roof: 'thatch' }).room(7, 2, 10, 6, { roof: 'thatch' })
  .opening('door', 7, 4.5).opening('door', 4.5, 7).doc;

test('a room is whole when all its walls are picked', () => {
  const doc = house(), all = doc.walls.map((w) => w.id);
  expect(wholeRooms(doc, all)!.rooms).toEqual([1, 2]);
  expect(wholeRooms(doc, all)!.squares).toHaveLength(25 + 20);
  const left = itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 });
  expect(wholeRooms(doc, left)!.rooms).toEqual([1]);
  expect(wholeRooms(doc, left.slice(1))).toBeNull();
  expect(wholeRooms(doc, [])).toBeNull();
});
test('deleting one room of two keeps the shared wall and its door, and takes the roof', () => {
  const doc = house(), before = structuredClone(doc), h = new History(doc);
  h.apply(deleteItems(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 }), nextId) as Command);
  expect(roofGroups(doc).map((g) => g.squares.length)).toEqual([20]);
  expect(doc.walls.flatMap((w) => unitEdges(w)!).filter((e) => e.dir === 'v' && e.x === 7)).toHaveLength(5);
  expect(doc.walls.some((w) => w.kinds.includes('door') && w.points[0].x === 7)).toBe(true);
  h.undo();
  expect(doc).toEqual(before);
});
```

  Also: a room with one wall deleted is still whole by the rest; a room whose walls are all gone but one is not; a wall dragged off the room is not counted; two rooms that touch are told apart; the same with the Roofs layer hidden; locked gives the notice and changes nothing; furniture, a light, a hand-drawn wall and a roof of another house in the same selection all go in the one step. In `roomWalls.test.ts`: an added `WallEdge` replaces the plain edge under it and keeps its door and look.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In `deleteItems` the whole wall list is worked out once and set by one `setRooms`; the other deletions don't name walls it already dropped, because `applyEdgeChanges` gives the walls it rebuilds new ids.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: deleting a whole room takes its roof along`).

### Task 2: The floor of a room

**Files:**
- Create: `src/model/floorClip.ts`
- Test: `tests/unit/model/floorClip.test.ts`

**Interfaces:**
- Produces:

```ts
export interface FloorClip {
  /** In squares. */
  w: number; h: number;
  /** One per texture, in the order found from the bottom layer up. */
  textures: AssetId[];
  /** Per texture its weights, (w*16) x (h*16); at each mask pixel of a copied square they sum to 255. */
  weights: Uint8ClampedArray[];
}
/** The ground of `squares` as it looks: the visible paint layers over one another, as one floor. `at` is the clip's top-left square. */
export function copyFloor(doc: MapDoc, squares: Square[], at: Square, size: { w: number; h: number }): FloorClip;
/** Commands that paint the clip on `squares`, moved so its top-left is `at`; or why not. */
export function pasteFloor(doc: MapDoc, clip: FloorClip, squares: Square[], at: Square, layer: PaintLayer): { commands: Command[]; rect: GroundRect } | { notice: string };
```

Rules:
- An upper layer covers what is below by its coverage (the sum of its weights ÷ 255). The base counts even when hidden, so a floor never has holes. Rounding goes to the heaviest texture, so sums stay exactly 255; a floor painted on one layer is copied byte for byte.
- A texture with no weight in `squares` isn't in the clip.
- Pasting uses `floorSlotFor` for each texture in turn (one already on the layer, else a free place). When one has neither: `There is no room on <layer name> for the textures of this floor`. Nothing outside `squares` changes. `floorSlotFor` moves to `src/model/floorSlot.ts` so that model code can use it.

- [ ] **Step 1: Write the failing tests.**

```ts
// addPaint: a test helper that adds a paint layer with the texture in slot 0, `amount` of 255 over one square.
test('a floor on two layers is copied as it looks', () => {
  const doc = createMap({ width: 8, height: 8, baseTexture: 'starter:dirt' });
  const top = addPaint(doc, 'moss', 'starter:grass', { x: 1, y: 1 }, 102); // covers square (1, 1) by 102 of 255
  const c = copyFloor(doc, rectSquares({ x: 1, y: 1 }, { x: 2, y: 1 }), { x: 1, y: 1 }, { w: 2, h: 1 });
  expect(c.textures).toEqual(['starter:dirt', 'starter:grass']);
  expect([c.weights[0][0], c.weights[1][0]]).toEqual([153, 102]);
  expect([c.weights[0][16], c.weights[1][16]]).toEqual([255, 0]);
  top.hidden = true;
  expect(copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, { w: 1, h: 1 }).textures).toEqual(['starter:dirt']);
});
```

  Also: a soft edge between two textures survives a copy to a map whose slots are in another order (compare `getWeight` by texture); squares not in the list are unchanged though they are inside the rectangle; a layer with eight other textures gives the notice and stays as it was; undo restores weights and slots; pasting on an upper layer covers fully.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/floorClip.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** As in `RoomTool.apply`: read the rectangle, work out the new weights, and return `setGroundSlot` and `paintGround` commands without changing the map.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit` — Expected: PASS. **Commit** (`feat: copy a room's floor`).

### Task 3: A copy that holds rooms

**Files:**
- Modify: `src/model/clipboard.ts`, `src/app.ts` (the changed calls only)
- Test: `tests/unit/model/clipboard.test.ts`; create `tests/unit/model/clipboardRooms.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2; `planRoomChange`, `applyEdgeChanges`, `caveWithout`, `setCave`, `setRooms`.
- Produces:

```ts
export interface RoomClip {
  /** Top-left square and size, on the source map. */
  x: number; y: number; w: number; h: number;
  /** w*h: 0 where no copied room is, else 1, 2, 3… for each room. */
  ids: Uint16Array;
  /** Room-edge flags as in RoomState, for this rectangle. */
  edgeH: Uint8Array; edgeV: Uint8Array;
  roofs?: Uint8Array;
  floor: FloorClip;
  /** The walls on the rooms' outlines, on the source map's grid. */
  walls: WallEdge[];
  /** Ids of those walls, so that Cut can name them. */
  wallIds: string[];
}
// Clip gains `rooms?: RoomClip`; clipIds includes rooms.wallIds.
/** Layers a paste may use. */
export type Targets = { objects: string; paint: string };
/** The step for a paste with its middle at `at`, or why there is none: the outline and the paste both use it. */
export function landing(doc: MapDoc, clip: Clip, at: Vec2): Vec2 | { notice: string };
export type Paste = { command: Command; ids: string[]; ground?: { rect: GroundRect; layer: string }; roofsHidden?: true } | { notice: string };
export function pasteAt(doc: MapDoc, clip: Clip, at: Vec2, to: Targets, newId: () => string): Paste;
/** The outline to show: room squares as boxes, wall edges as lines, in squares on the source map. */
export function outlineOf(clip: Clip): { boxes: Box[]; lines: [number, number, number, number][] } | null;
```

Rules:
- `copyItems` finds `wholeRooms`; their walls go to `rooms`, not to `walls`. A wall that also runs along something else leaves the rest of itself in `walls`. A selected roof that lies wholly on copied rooms no longer counts as `leftOut`.
- The bounds include the room squares, so the step is in whole squares and every room square lands on the map.
- **Setting rooms down,** in this order, on the squares S:
  1. `planRoomChange(doc, S, 'erase')`: what was there gives way; rooms partly covered are closed along the cut.
  2. The copied room numbers, flags and roofs are written over S, with room ids above the highest in use.
  3. Walls: remove every room edge strictly inside S, then add step 1's new edges, then the copy's `walls`, which win where both have an edge. `applyEdgeChanges` keeps hand-drawn walls and doesn't double them.
  4. `caveWithout(doc, S)`, and `pasteFloor` on S.
- Notices, checked before anything is made: the paint and Walls layers by `blockedReason`; the Roofs layer only when locked and the copy has a roof. A hidden Roofs layer sets `roofsHidden`.
- The ids returned are the new objects, paths, ordinary walls and lights, and the room walls that lie wholly on the copy's edges.
- `duplicateItems` is unchanged and is only called for clips without rooms (Task 4).

- [ ] **Step 1: Write the failing tests** in `clipboardRooms.test.ts`, with `house()` from Task 1 plus a table and a light in it. A helper `look(doc, x0, y0, w, h)` gives, for a rectangle: the room of each square renumbered from 1 in the order met, roofs, wall edges with kind and look (sorted), and the floor as `copyFloor` with textures sorted by name. `everything(doc)` is the id of every object, wall and light; `targets(doc)` is the first object layer and the base layer.

```ts
test('a pasted house looks the same, on its own map and on another', () => {
  const doc = house(), clip = copyItems(doc, everything(doc)).clip!;
  const want = look(doc, 2, 2, 9, 5), other = new MapBuilder('O', 30, 30, 'sand').paint(0, 0, 3, 3, 'mud').doc;
  for (const d of [doc, other]) {
    const before = structuredClone(d), h = new History(d);
    run(d, pasteAt(d, clip, { x: 14.5, y: 14.5 }, targets(d), nextId), h);
    expect(look(d, 10, 12, 9, 5)).toEqual(want);
    expect(loadProject(saveProject(d, new Map())).doc).toEqual(d);
    h.undo();
    expect(d).toEqual(before);
  }
});
```

  Also, one test for each: over its own original, two squares across (the copy equals `want`; every edge between a room and a non-room or another room, outside the copy, still has a wall); beside another room, sharing a wall that has a door only in the copy (one wall there, with the door); over part of a cave; an L-shaped room leaves the ground in its notch alone; a side with its wall deleted stays open; a hidden Roofs layer (roof pasted, `roofsHidden`), a locked one, a locked paint layer, a hidden Walls layer; no free texture place; near each corner of the map; a copy bigger than the map; the original erased and the ground repainted after copying changes nothing; `wallIds` cut the room; a box inside the room gives a clip without `rooms`; a room without a roof pasted on a roofed one leaves no roof; the pasted room can be extended with `planRoomChange` like any other.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model` — Expected: FAIL.
- [ ] **Step 3: Implement.** `App.pasteCopy` passes both targets and, after applying, calls `markGroundDirty(ground.rect, ground.layer)`. Update the older clipboard tests to the new `Targets` argument, with no other change to them.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit` — Expected: PASS. **Commit** (`feat: a copy holds whole rooms`).

### Task 4: Setting a room down

**Files:**
- Modify: `src/editor/tools/selectTool.ts`, `src/editor/tools/tool.ts`, `src/render/mapRenderer.ts`, `src/app.ts`, `src/ui/propertiesPanel.ts`, `tests/unit/editor/fakeCtx.ts`, `README.md`
- Test: `tests/unit/editor/selectTool.test.ts`, `tests/e2e/roomCopy.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: Task 3's `landing`, `pasteAt`, `outlineOf`.
- Produces:
  - `ToolContext.setPreviewCopy(o: { boxes: Box[]; lines: [number, number, number, number][] } | null): void` draws once; `ToolContext.movePreviewCopy(d: Vec2): void` only moves it.
  - `SelectTool.setDown: { clip: Clip } | null`; `startSetDown(clip: Clip, at: Vec2, land: (at: Vec2) => void): void`; `stopSetDown(): boolean` (true when there was one).

Behaviour:
- `App.pasteCopy` and `App.duplicateSelection` use it whenever the clip has `rooms`, starting at `pastePoint()`. Duplicate passes its own clip and leaves the stored one alone. If `landing` or `pasteAt` for the starting point gives a notice, the notice is shown and no outline appears.
- A move shifts the outline to `landing(...)`. A left press lands there: one undo step, the copy selected, the outline gone. If the paste is refused, the notice shows and the outline stays. Middle-drag, Space-drag and zoom work meanwhile.
- Esc, any tool (Select again too), a map switch or placing a Library object drops it. `App.undo` drops it and undoes nothing. `commitPending` (save, autosave) leaves it.
- While it shows, the panel's Select section reads "Click to set the room down. Esc cancels." instead of the selection.
- `roofsHidden` shows "Roofs is hidden" (the layer's own name) after landing.
- When a drag that really moved something ends and `wholeRooms` held for the selection as it began, the first time in a session: "The floor stays behind. To move a whole room, cut and paste it."

- [ ] **Step 1: Write the failing unit tests** in `selectTool.test.ts`: move and press call `land` once with the pointer's place; Esc, `cancel()` and `stopSetDown()` clear the preview and never call `land`; `commitPending()` keeps it and returns false; a press while it shows selects and drags nothing; the drag notice comes once, not for a single wall, not for a drag that ends where it began.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor` — Expected: FAIL.
- [ ] **Step 3: Implement.** The outline: boxes filled with the accent at 0.25, wall lines in the accent over a wider white line, as the select box does it.
- [ ] **Step 4: Write `roomCopy.spec.ts`** with real mouse and keys, on a furnished two-room house with a roof and doors:
  1. Box around the house, Ctrl+C, move, Ctrl+V: the outline shows and the map is unchanged; a click sets it down; the picture of the copy matches the original's (compare pixels of both areas with roofs shown, allowing for the few that differ by ground noise); one undo removes all of it.
  2. Esc, another tool, Ctrl+Z, and a map switch each drop the outline with map and history unchanged; Ctrl+S keeps it.
  3. Box inside the room, copy, paste: furniture only, at once, no outline.
  4. Cut, switch map, paste: the house is on the other map with its floor; the first map has no walls or roof there.
  5. Duplicate from the Edit menu: the outline waits in the middle of the view, then follows the pointer.
  6. With the Roofs layer hidden: paste, show the layer, the copy has its roof.
  7. Export after a paste: the copy's walls and doors are in the `.uvtt`.
- [ ] **Step 5: Add the speed check** to `perf.spec.ts`: a 40×40 house of 16 rooms on a 100×100 map. Limits enforced locally: copy and landing each under 250 ms, a move adding under 16 ms to an idle frame.
- [ ] **Step 6: Run** `npx vitest run`, `npx tsc --noEmit`, rebuild for test, `npx playwright test roomCopy clipboard boxSelect rooms roofs selectDrag ui maps --trace off`, then `npx playwright test perf --workers=1 --trace off` — Expected: PASS. Look at the outline in light and dark, on grass, snow and rock.
- [ ] **Step 7: README:** the keys paragraph says that a whole room brings its floor and roof, and is set down with a click. **Commit** (`feat: copy and paste whole rooms`).

After this task the branch could ship alone as 0.4.1, if the owner asks.

### Task 5: Three test pieces

**Files:**
- Modify: `tools/art/pieces.ts`, `tools/art/generate.ts`, `tools/art/README.md`
- Test: `tests/unit/art/plan.test.ts`; create `tests/unit/art/outdoorSet.ts`

**Interfaces:**
- Produces: `OUTDOORS: Record<string, [w: number, h: number]>` (the table above); 21 entries in `PIECES` with `service: 'openart'`; `--prompts` output gains `resolution`: `'2K'` when a side is 4 squares or more, else `'1K'`. `aspectFor` gives 21:9 from w ≥ 2.5h (was 4h): a 16:9 picture made the long table too short.

- [ ] **Step 1: Write the failing test:** every kind in `OUTDOORS` is in `PIECES` as a prop with that footprint and `service: 'openart'`; `pine` has 2 versions, the rest 1; the resolutions above; both bridges' aspects (`wooden-bridge` 21:9, `stone-bridge` 16:9).
- [ ] **Step 2: Run** `npx vitest run tests/unit/art/plan.test.ts` — Expected: FAIL.
- [ ] **Step 3: Add the pieces.** Prompts follow the furniture's wording and its lessons (dark or front views were the usual fault). Fixed points:
  - Everything is seen from straight above. Tents show their ridge along the middle with cloth falling to both sides, never an open front. A standing stone, gravestone and signpost show their top, with a short lean of the face at most, as the existing statue does.
  - Bridges run left to right, with the deck filling the width and low sides along the top and bottom edges; no water, banks or ground are painted. The jetty runs left to right on posts.
  - Fence and gate run left to right through the middle, `edgeToEdge`, with rails cut flat at both ends so that pieces join; the fence's posts stand a half and one and a half squares in.
  - Wood is the brown of `table`; canvas is undyed cream with a muted wine-red trim; stone is the grey of `well`. Pines are darker and bluer than `tree`, star-shaped from above, and round enough to be turned any way. Greens go on a **magenta** key; anything red or pink on a **green** one.
- [ ] **Step 4: Make `stone-bridge`, `tent`, `pine-1`** with `openart_generate_image` (`nano-banana-pro`, `text2image`, the printed resolution, aspect and exact prompt, `autoEnhancePrompt: false`). Download into `tools/art/out/raw/`, then `npm run art -- --clean-only --only stone-bridge,tent,pine`. Note credits before and after; log every picture in the plan's ledger.
- [ ] **Step 5: Show the owner** one picture: the bridge over a river with a road, the tent by the campfire, and the pine among the existing trees, at 70 px per square. **Wait for their yes.** Tasks 1 to 4 don't depend on it; if still waiting, everything before this is finished and pushed.
- [ ] **Step 6: Commit** the script changes and the test table (`art: outdoor prompts`), but no pictures yet.

### Task 6: The rest of the outdoors, in the Library

**Files:**
- Modify: `src/assets/starterArt.ts`, `src/model/rugs.ts`, `src/model/clipboard.ts`, `src/editor/tools/selectTool.ts`, `src/model/scatterPresets.ts`, `src/model/types.ts`, `src/assets/starter/manifest.json`; add 22 `.webp` files to `src/assets/starter/`
- Test: `tests/unit/art/starterFiles.test.ts`, `tests/unit/assets/starterArt.test.ts`, `tests/unit/assets/library.test.ts`, `tests/unit/model/buildingOutlines.test.ts`, `tests/unit/model/rugs.test.ts`, `tests/unit/model/clipboard.test.ts`, `tests/e2e/library.spec.ts`, `tests/e2e/ui.spec.ts`, `tests/e2e/scatter.spec.ts`

**Interfaces:**
- Consumes: Task 5's pieces and the owner's yes.
- Produces: `starter:<kind>` for the table; `STARTER_UNDER: ReadonlySet<AssetId>` = `STARTER_RUGS` plus `wooden-bridge`, `stone-bridge` and `jetty`, used wherever `rugZ` decides; bridges and jetties are not in `STARTER_FLAT`, so they keep a shadow. `ScatterPreset` gains `'pines'` ("Pine woods": pine more, bush, rock) and `'deadwood'` ("Dead wood": dead-tree more, stump, rock), listed after Forest.

- [ ] **Step 1: Write the failing tests.**
  - Counts: starter ids 84 → 105; props in the Library 68 → 89 (`library.test.ts` and `ui.spec.ts`); prop files and keyed entries 87 → 109; the 22 files total at most 3 MB; every `OUTDOORS` kind has `{ w, h, group: 'Outdoors' }`; the five moved kinds are in `Outdoors`.
  - None of the new pieces gives an outline in `objectOutlines`.
  - Library e2e: Starter chip 5; Outdoors chip 26; Furniture chip still 30.
  - A bridge placed where a cart already stands goes under it; a cart pasted together with a bridge stays on it; a rug still goes under furniture.
  - Both presets fill an area with their props; a map using one saves and reopens the same. (0.4.0 reads an unknown preset as Custom and keeps its picks, so nothing is lost there.)
- [ ] **Step 2: Run** `npx vitest run tests/unit` — Expected: FAIL.
- [ ] **Step 3: Paint the other 19 pictures** in batches (water and roads, camp and farm, nature, old places), at most four at once, looking at each batch before the next. Redo a picture drawn from the side, off the set's colours, badly cut out, or not recognisable at 70 px per square; at most three tries each. Check the total before each batch against the 1,600 limit. If a piece has no good picture after three tries, tell the owner rather than ship it. Check the fence joined in a line, at a corner and with the gate.
- [ ] **Step 4: Install the art:** copy the 22 files and the manifest. `git diff --stat` shows only new `.webp` files and `manifest.json`, whose older entries are unchanged.
- [ ] **Step 5: Implement** the props, groups, `STARTER_UNDER` and presets.
- [ ] **Step 6: Run** `npx vitest run`, `npx tsc --noEmit`, rebuild for test, `npx playwright test library ui scatter buildings starterArt shadows versions --trace off` — Expected: PASS. Send the owner the sheet of outdoor pieces; don't wait.
- [ ] **Step 7: Commit** (`feat: 21 outdoor pieces`).

### Task 7: Alder Bridge

**Files:**
- Create: `src/templates/maps/alderBridge.ts`, `src/assets/templates/alder-bridge.webp`
- Modify: `src/templates/templates.ts` (added last)
- Test: `tests/unit/templates/templates.test.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Produces: `alderBridge: MapTemplate`, id `alder-bridge`, name "Alder Bridge", blurb "A road crosses a river by an old stone bridge, with a travellers' camp on the bank.", 28×20.

- [ ] **Step 1: Write the failing tests.** Add the id to `IDS`, and test that: at least 15 of the 21 kinds are used; there is a river, a road, one stone bridge, a tent, a campfire, a jetty and a rowboat; each end of the bridge is off the river and on the road (distance to the paths' centre lines); the bridge is under every object on it; the jetty and boat are at the water; at least 2 lights; no rooms or roofs; no two solid objects have centres closer than 0.6 squares, except on the bridge. E2e: 13 cards, 12 pictures, "twelve templates".
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates` — Expected: FAIL.
- [ ] **Step 3: Build the map** as the spec describes, with pines and reeds from Scatter and by hand.
- [ ] **Step 4: Make its picture** with `node tools/templates/thumbs.mjs --full <scratch folder>`. Look at it full size and fix what looks wrong. Commit only `alder-bridge.webp`; the other pictures must look unchanged.
- [ ] **Step 5: Run** `npx vitest run`, then `npx playwright test templates --trace off` — Expected: PASS. Look at the New map window with thirteen cards in light and dark.
- [ ] **Step 6: Commit** (`feat: Alder Bridge template`).

### Task 8: Release 0.5.0

**Files:**
- Modify (app): `README.md` (prop counts, the Outdoors group), `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry only)
- Create (site, branch `changelog-0.5.0`): `content/changelog/0.5.0.md`, `public/img/changelog-alder-bridge.webp`

- [ ] **Step 1: Set the version** to 0.5.0 and update the README. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 2: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, `npx playwright test --trace off` (perf alone with one worker, after the rest has ended) — Expected: all pass. One known exception: "a winding cave on a 100x100 map" can pass its 100 ms limit alone and miss it in the full run on this machine; run it alone and report both. Commit and push; CI must be green.
- [ ] **Step 3: Whole-branch review** as the chosen execution method says, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 4: Write the change log page** in the form of `0.4.0.md`, with a picture of Alder Bridge and the note that 0.4 and older show pink squares for the new pieces. Run the site's unit tests, type check and e2e — Expected: pass. Push.
- [ ] **Step 5: Write for the owner** the plain-text release description and the Discord tester note, each in its own clearly named block. The note asks testers to copy a whole house to another map, and to try it with roofs hidden.
- [ ] **Step 6: Ask the owner** to approve merging `roads-and-wilds` to the app's main, and `changelog-0.5.0` to the site's main once 0.5.0 is out.
- [ ] **Step 7: Only when main says 0.5.0,** tell the owner "publish now".
- [ ] **Step 8: After they publish:** check that the tag points at the merged commit, watch the build, check `latest.json` for Windows and Mac entries and notes, merge the change log page, and look at the live page.
