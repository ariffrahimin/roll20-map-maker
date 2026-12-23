# Cave Release (0.3.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GMs paint natural caves that block sight in Roll20, put openings in walls, and start from a finished cave map, as version 0.3.0.

**Architecture:** A map gets one optional cave: a mask of painted cells, like a scatter area's. One pure function turns the mask into the rough edge (outline and a distance grid) and everything else reads that result: a shader draws the stone lip, shadow and rock; the export writes the outline as sight lines; the floor is painted from it. Openings are a fourth wall segment kind beside wall, door and window.

**Tech Stack:** TypeScript, PixiJS 8 (custom mesh shader, as the ground and paths use), Vitest (node), Playwright 1.63, Tauri 2.

**Spec:** `docs/superpowers/specs/2026-12-23-dungeon-cave-design.md`, "Release 2: caves".

**Proven first:** a throwaway prototype of the edge gave the constants in Task 3 and [this picture](../specs/img/2026-12-23-cave-prototype.webp) (left: Edge only; right: Fill the map, with the Roll20 lines in red; the parts inside the room get cut off in Task 4). It measured 1.5 line segments per square of edge, lines at most 0.06 squares from the drawn edge, no change at the far end when one end was reworked, and 190 ms for a 100×100 map packed with caves (about 35 ms for a normal one).

## Global Constraints

- Work on branch `caves` (app) and `changelog-0.3.0` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No model names anywhere else.
- No new art, no image generation, no new dependencies. The lip uses `starter:cobblestone`, the rock `starter:solid-rock`, the default floor `starter:cave-rock`.
- Map format stays version 2. A map without a cave saves, opens, draws and exports exactly as before.
- Brush 1 to 6 squares, default 3, steps of 0.5. Sight lines at most 0.1 squares from the visible line at the floor; at most 2 segments per square of edge on average.
- A stroke on a 100×100 map finishes in under 200 ms; a move while painting adds under 16 ms (the limits `perf.spec.ts` already uses).
- Playwright: `--trace off`, one run at a time. App test build: `npx vite build --mode test`, preview on 4173, stopped before any Playwright run.

## Review Focus

1. A door or opening only partly in front of a cave: the part that faces rock must not let light through. (Task 4)
2. A cave that runs off the map's edge: an open mouth, with no stone lip across it and no stray line. (Tasks 3 and 4)
3. Drawing a room over a cave, erasing it, and undoing each: cave, room, walls and floor all come back. (Task 6)
4. A cave map opened and saved again in 0.2.x: the cave must still be there back in 0.3.0. (Task 2)
5. Digging when the Walls layer or paint layer is hidden or locked, when all 8 ground slots are used, or entirely inside a room: a notice or warning, never a half-made cave. (Task 6)

---

### Task 1: Openings in walls

**Files:**
- Modify: `src/model/types.ts`, `src/model/commands.ts`, `src/model/layers.ts`, `src/render/wallLayer.ts`, `src/export/uvtt.ts`, `src/editor/tools/wallTool.ts`, `src/editor/tools/selectTool.ts`, `src/ui/propertiesPanel.ts`, `src/templates/builder.ts`
- Test: `tests/unit/export/uvtt.test.ts`, `tests/unit/editor/wallTool.test.ts`, `tests/unit/model/wallEdit.test.ts`, `tests/unit/model/roomWalls.test.ts`, `tests/unit/model/layers.test.ts`, `tests/e2e/wallStyles.spec.ts`

**Interfaces:**
- Produces: `WallKind = 'wall' | 'door' | 'window' | 'opening'`; `MapBuilder.opening(kind: 'door' | 'window' | 'opening', x, y)`.

- [ ] **Step 1: Write the failing tests.**

```ts
// uvtt.test.ts: a 3-square wall with an opening in the middle
expect(f.line_of_sight).toEqual([[{ x: 1, y: 1 }, { x: 2, y: 1 }], [{ x: 3, y: 1 }, { x: 4, y: 1 }]]);
expect(f.portals).toEqual([]);
// wallTool.test.ts, tool.kind = 'opening'
// a click on a wall makes a one-square opening; undo removes it
expect(doc.walls[0].kinds).toEqual(['wall', 'opening', 'wall']);
// a click away from every wall adds no wall, no history step, and notifies 'Click a wall to make an opening'
expect(doc.walls).toHaveLength(1);
// an existing door turns into an opening, and an opening back into a wall
// wallEdit.test.ts: slideOpening moves an 'opening' by whole squares and stops at a door
// roomWalls.test.ts: applyEdgeChanges elsewhere keeps the opening on its room edge
// layers.test.ts: summary of a wall with a door and an opening
expect(layerSummary(doc, wallsLayer(doc))).toBe('1 wall · 1 door · 1 opening');
```

  In `wallStyles.spec.ts`: for `plain`, `masonry`, `wood` and `battlement`, the pixel at the middle of an opening equals the same pixel on the map with no wall at all (no stone, glass or shadow), while the middle of the wall beside it differs.
- [ ] **Step 2: Run** `npx vitest run tests/unit` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Export: an opening ends the line run and adds no portal.
  - `WallLayer`: draws nothing for an opening. Two places assume otherwise today: plain walls draw every non-door as a window, and `shadow()` strokes the whole wall. Shadow the runs of non-opening segments instead.
  - Wall tool: with Opening chosen, a click away from a wall never starts a wall. The panel's kinds become Wall, Door, Window, Opening, and its hint ends "With Door, Window or Opening chosen, click an existing wall to put one there."
  - Labels: "Make opening", "Move opening".
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit`, then `npx playwright test wallStyles selectDrag --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: openings in walls`).

### Task 2: The cave in the map file

**Files:**
- Create: `src/model/caves.ts`
- Modify: `src/model/types.ts`, `src/model/commands.ts`, `src/model/layers.ts`, `src/project/projectFile.ts`
- Test: `tests/unit/model/caves.test.ts` (new), `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Produces, in `types.ts`: `interface CaveState { mask: Uint8Array; fill?: true }` (mask as in `ScatterArea`: 8 cells per square, 1 = dug) and `MapDoc.cave?: CaveState`. A mask is never edited once it is in a map: every change makes a new one.
- Produces, in `caves.ts`:
  - `stampCave(doc, mask, a: Vec2, b: Vec2, width: number, value: 0 | 1): void` — edits `mask` along the line a→b with a round brush; digging skips cells in room squares.
  - `caveWithout(doc, squares: Square[]): CaveState | undefined` — the map's cave with those squares filled in.
  - `tidyCave(c: CaveState): CaveState | undefined` — undefined when nothing is dug and `fill` is off.
  - `packCells(mask): string`, `unpackCells(text, length): Uint8Array | null` — base64, one bit per cell.
- Produces, in `commands.ts`: `setCave(next: CaveState | undefined, label?: string): Command`, `bytes` = the new mask's length.

- [ ] **Step 1: Write the failing tests.**

```ts
// caves.test.ts
// a dab of width 3 at (5,5) sets cells within 1.5 squares and none further
// digging across a room leaves every cell of the room's squares 0; filling in (value 0) works anywhere
// caveWithout(rectSquares(...)) clears exactly those squares and leaves doc.cave.mask itself unchanged
expect(tidyCave({ mask: new Uint8Array(64) })).toBeUndefined();
expect(tidyCave({ mask: new Uint8Array(64), fill: true })).toBeDefined();
expect(unpackCells(packCells(mask), mask.length)).toEqual(mask);
expect(unpackCells('not base64!', 64)).toBeNull();
// setCave do/undo restores the previous object, and removes the key on a map that had none ('cave' in doc is false)
// projectFile.test.ts
// save then load gives an equal cave, with and without fill
// the cave lives in map.json only: no zip entry's path contains 'cave'
expect(JSON.parse(strFromU8(mapEntries(doc)['map.json'])).cave).toEqual({ cells: packCells(doc.cave!.mask), fill: true });
// a map without a cave has no 'cave' key in map.json
// cells of the wrong length, or not a string: ProjectFormatError 'The cave in this file is damaged.'
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model/caves.test.ts tests/unit/project` — Expected: FAIL.
- [ ] **Step 3: Implement.** The cells go inside `map.json`, not in a file of their own, on purpose: 0.2.x keeps `map.json` fields it doesn't know when it saves, but drops files it doesn't know. The Walls layer's summary adds "cave" when anything is dug.
- [ ] **Step 4: Check Review Focus 4 for real:** save a cave map, open and save it with the 0.2.3 code (`git worktree` of `v0.2.3` in the scratch folder), load the result here — Expected: the same cave.
- [ ] **Step 5: Run** `npx vitest run`, `npx tsc --noEmit` — Expected: PASS. **Commit** (`feat: a map can hold a cave`).

### Task 3: The cave's edge

**Files:**
- Create: `src/model/caveShape.ts`
- Test: `tests/unit/model/caveShape.test.ts`

**Interfaces:**
- Consumes: `CaveState`, `CELLS_PER_SQUARE`.
- Produces:

```ts
export const CAVE_PAD = 2; // squares of margin around the map in the distance grid
export interface CaveEdge { points: Vec2[]; closed: boolean }
export interface CaveShape {
  edges: CaveEdge[];
  cols: number; rows: number;      // (map side + 2 * CAVE_PAD) * 8
  distance: Float32Array;          // squares to the edge, from -1 (rock) to 1 (cave)
}
export function caveShape(doc: MapDoc): CaveShape | null; // null when nothing is dug
export function distanceAt(s: CaveShape, p: Vec2): number; // bilinear
```

- [ ] **Step 1: Write the failing tests.**

```ts
// same mask, same shape: two separately built maps give deeply equal edges
// reworking one end: distance is identical everywhere more than 4 squares from the new stroke
// a dab of width 1 at 60 different places always leaves exactly one edge loop
// a rock island 2 squares across inside a cave gives a second closed edge; a 0.25-square speck gives none
// a cave painted off the left side of the map: no edge point with x in [0, 0.5] between the passage's two sides
// a cave painted up to a room: distanceAt just outside the room wall, mid-passage, is > 0.4 (no rock sliver along the wall)
// every edge point p: Math.abs(distanceAt(s, p)) < 0.02
// changing walls, objects or a roof's material returns the same object (cached); making a room does not
// 100x100 map with a winding 300-square cave: median of 5 runs under 100 ms (skipped on CI, as in perf.spec.ts)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model/caveShape.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**, on a grid of the map's cells plus `CAVE_PAD` squares each side:
  1. Copy the mask. Cells in room squares or outside the map take the value of the nearest real cell, spreading outward one cell at a time for up to 16 cells (majority of the already filled neighbours, ties count as cave). This is what makes a cave meet a room wall or the map's edge squarely instead of rounding off before it.
  2. Blur twice with a 5×5 box (radius 2).
  3. For each cell, read the blurred value at its position moved by `warp`, bilinearly. Skip cells whose value is 0 or 1 and matches the 8 cells 4 away. Moving the sample keeps a cave in one piece, where adding noise to the value would leave crumbs.
  4. Marching squares at 0.5, joined into edges with the cave on one consistent side. Drop closed edges smaller than 0.15 square and flip the cells inside them.
  5. Distance to the nearest edge within 1 square, negative in rock.

  The roughness must stay the same in every later version, so its exact form is fixed here (`x`, `y` in squares; axis 1 for x, 2 for y):

```ts
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// noise(x, y, s): value noise between hash() at the four whole corners, eased with t * t * (3 - 2 * t)
const warp = (x: number, y: number, axis: 1 | 2) =>
  0.34 * (2 * noise(x / 1.3, y / 1.3, axis) - 1) + 0.16 * (2 * noise(x / 0.5, y / 0.5, axis + 7) - 1);
```

  Keep only the last 3 results, matched by the mask and the rooms' `ids`. Not a `WeakMap` by mask: undo history holds up to 200 masks, and each result is about 3 MB on a big map.
- [ ] **Step 4: Run** the tests, then `npx vitest run` — Expected: PASS. **Commit** (`feat: natural cave edges`).

### Task 4: Sight lines in Roll20

**Files:**
- Create: `src/export/caveSight.ts`
- Modify: `src/export/uvtt.ts`
- Test: `tests/unit/export/caveSight.test.ts` (new), `tests/unit/export/uvtt.test.ts`

**Interfaces:**
- Consumes: `caveShape`, `distanceAt`.
- Produces: `caveSightLines(doc: MapDoc): Vec2[][]`, added to `line_of_sight` after the building outlines.

- [ ] **Step 1: Write the failing tests,** with a test helper `sees(lines, a, b)`: true when the straight line a→b crosses none of the lines.

```ts
// every point of every edge outside rooms is within 0.08 of the sight lines (0.1 is the limit, less the drawing's own error)
// segments / edge length <= 2 on a 28x20 cave
// a closed loop comes back closed: first point equals last
// no sight line has a point more than 0.06 inside a room square, or outside the map
// from 200 points in the cave, rays in 72 directions: none reaches rock deeper than 0.6 without crossing a line, a wall, or the map's edge
// the same with a room joined to the cave by one opening at the passage's middle, starting from both sides
// the opening set half in front of rock (passage edge crosses it): still no ray reaches rock; the cave is still seen through the open half
// two doors side by side, the edge crossing the first: the rock side is closed across both
// two passages meeting one 3-square opening with rock between them: that rock is closed, both passages open
// a map without a cave: line_of_sight is unchanged
// Walls layer hidden: the lines are still exported, as walls are
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/export` — Expected: FAIL.
- [ ] **Step 3: Implement.**
  1. Cut each edge where it crosses a whole-number grid line, keep the pieces whose middle is on the map and not in a room square, and join neighbours back into runs. A closed edge that was never cut stays closed.
  2. Simplify each run by Ramer–Douglas–Peucker at 0.06, keeping its ends.
  3. Where a run ends on a room's edge, extend it 0.05 past the wall line so the two overlap.
  4. If that end lies on a door, window or opening, add a line from it along the wall, on the rock side (the side where `distanceAt`, 0.05 outside the wall, is negative), to the first of: the next cut end on that wall, or the end of the last opening in an unbroken row.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit` — Expected: PASS. **Commit** (`feat: caves block sight in Roll20`).

### Task 5: Drawing the cave

**Files:**
- Create: `src/render/caveLayer.ts`, `src/render/caveShader.ts`
- Modify: `src/render/layerStack.ts`
- Test: `tests/e2e/caves.spec.ts` (new)

**Interfaces:**
- Consumes: `caveShape`, `CAVE_PAD`, `MapDoc.cave`, `TextureCache`.
- Produces: `class CaveLayer extends Container { constructor(lib, textures, { lodBias }); sync(doc: MapDoc): void; settled(): Promise<void> }`. `LayerStack` keeps one, under the walls in the walls layer's holder, and syncs and settles it with them.

- [ ] **Step 1: Write the failing tests** in `caves.spec.ts`, on solid-colour ground, putting a cave in the map directly:

```ts
// lip: 0.25 squares into the rock the pixel is neither the ground colour nor the floor's
// Edge only: 1.5 squares into the rock the pixel is the plain ground colour
// Fill the map: the same pixel is dark rock (r, g and b all under 70), and inside a room it is the room's floor
// shadow: the floor 0.15 squares below a top edge is darker than the floor 1.5 squares below it
// Walls layer hidden: the lip's pixel is the ground colour again, on screen and in an export
// export at 140 px per square has the lip where the screen has it
// removing the cave (undo) leaves the picture identical to before
```

- [ ] **Step 2: Run** `npx playwright test caves --trace off` — Expected: FAIL.
- [ ] **Step 3: Implement** one mesh over the map, following `GroundLayer` and `groundShader.ts` (GLSL ES 3.00, `mipLevel` with `uLodBias`, `blank` until textures load). Two RGBA8 textures: the distance grid (linear; stored as `(d + 1) / 2`) and a one-texel-per-square room map (nearest). Re-upload only when `caveShape` returns another object, the rooms' `ids` changed, or `fill` did. For distance `d` at a pixel:
  - In a room square: draw nothing.
  - **Lip,** `-lip < d <= 0`, `lip = 0.5 + 0.35 * (brightness of the stone - 0.4)`, so its outer edge is ragged: cobblestone at 1.6 squares per tile, tinted (0.77, 0.74, 0.69), lit from the top left by `1 - 0.38 * light` (`light` from the slope of `d`), fading to 0.63 at the outer edge.
  - **Beyond the lip:** solid rock when filling; otherwise a faint shadow (0.35) that ends at `d = -0.95`.
  - **Floor,** `d > 0`: black at `0.62 * (1 - smoothstep(-0.05, 0.42, D)) + 0.35 * (1 - smoothstep(0, 0.35, d))`, at most 0.8, with `D` the distance at the pixel moved by (-0.2, -0.28).
  - **Lines:** dark within 0.07 of the edge, and a lighter one at the lip's outer edge.
- [ ] **Step 4: Run** the test, then `npx playwright test render layerRender export --trace off` — Expected: PASS. Render one cave on grass, snow and with Fill at 70 and 175 px per square, and compare with the prototype picture by eye.
- [ ] **Step 5: Commit** (`feat: draw caves`).

### Task 6: Painting caves

**Files:**
- Create: `src/editor/tools/caveBrush.ts`, `src/model/caveFloor.ts`
- Modify: `src/editor/tools/roomTool.ts`, `src/editor/tools/tool.ts`, `src/app.ts`, `src/render/mapRenderer.ts`, `src/ui/propertiesPanel.ts`, `tests/unit/editor/fakeCtx.ts`
- Test: `tests/unit/editor/caveBrush.test.ts` (new), `tests/unit/model/caveFloor.test.ts` (new), `tests/unit/editor/roomTool.test.ts`, `tests/e2e/caves.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: everything in Tasks 2 and 3; `floorSlotFor`, `setGroundSlot`, `paintGround`.
- Produces:
  - `RoomTool.shape: 'box' | 'shape' | 'cave'`, `RoomTool.caveFloor: AssetId | null = 'starter:cave-rock'`, `RoomTool.caveWidth = 3`. In the Cave shape the tool hands its pointer and key events to `CaveBrush`.
  - `ToolContext.setPreviewCells(mask: Uint8Array | null): void` — the plain outline of the cells painted so far.
  - `caveFloorPatch(doc, ground, slot, before: CaveShape | null, after: CaveShape | null, bounds: CellRect): { rect: GroundRect; before: GroundPatch; after: GroundPatch } | null`.

- [ ] **Step 1: Write the failing tests.**

```ts
// caveBrush.test.ts
// a drag makes one history step labelled 'Dig cave' with the cave and its floor; undo restores both, and the slot
// Alt-drag: 'Fill in cave'; the floor is left as it was, as erasing a room leaves its floor
// filling in everything removes doc.cave; with fill on, doc.cave stays
// '[' and ']' change caveWidth by 0.5 and stop at 1 and 6
// Escape mid-drag, or a tool change: no history step and no preview left
// Walls layer locked, then paint layer hidden: the notice, no history step, doc unchanged
// a drag entirely inside a room: no history step, notice "Caves stop at room walls. Erase the room to dig there."
// all 8 slots used: the cave is dug without a floor
// caveFloor.test.ts
// mask pixels up to 0.3 squares into the rock get the floor (it runs under the lip), none in room squares
// extending a cave leaves mud painted in the older part untouched
// roomTool.test.ts
// a box over a cave fills in those squares in the same undo step; undo brings back cave, walls and floor
// erasing that room leaves rock there, not the old cave
```

  In `caves.spec.ts`: choose Rooms, Cave; drag; the map has a cave and the lip shows; type `]` and the panel's width follows; switch on Fill the map, undo it; add an Opening where a passage meets a room and export: Task 4's opening test holds on that file.
  In `perf.spec.ts`, on a 100×100 map with a winding cave of about 300 squares: a move while painting passes `expectMoveAdds`; a whole stroke takes a median under 200 ms.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor tests/unit/model` — Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The stroke edits a copy of the mask; the edge is worked out once, on release. The brush circle shows while hovering.
  - Floor: solid in the slot at mask pixels where the distance is above -0.3 now and was not before, inside the stroke's bounds plus 2 squares.
  - Panel for the Cave shape: Floor, Brush (1 to 6, step 0.5, "3 squares"), and **Rock around caves: Edge only | Fill the map** (its own undo step). Roof and wall style are hidden, since caves have neither. Hint: "Drag to dig a cave. Alt-drag fills rock back in. [ and ] change the brush. Caves stop at room walls: join them with a door or an opening." With Fill on it adds: "Rock covers everything outside caves and rooms."
  - The "All 8 ground slots" warning looks at `caveFloor` in the Cave shape.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit`, then `npx playwright test caves rooms ui theme --trace off`, then `npx playwright test perf --trace off` — Expected: PASS. Look at the panel in light and dark.
- [ ] **Step 5: Commit** (`feat: paint caves with the Rooms tool`).

### Task 7: The Glimmer Cave

**Files:**
- Create: `src/templates/maps/glimmerCave.ts`, `src/assets/templates/glimmer-cave.webp`
- Modify: `src/templates/builder.ts`, `src/templates/templates.ts`
- Test: `tests/unit/templates/templates.test.ts`, `tests/unit/templates/builder.test.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Consumes: `stampCave`, `caveShape`, `caveFloorPatch`, `caveWithout`.
- Produces: `MapBuilder.cave(points: Pt[], width: number, floor?: string | null): this` (`'cave-rock'` by default), `.rock(points: Pt[], width: number): this`, `.fillRock(): this`. `MapBuilder.room` fills in the cave under it, as the tool does.

- [ ] **Step 1: Write the failing tests.** Add `glimmer-cave` last in `IDS`; the e2e counts become 11 cards, 10 pictures, "ten templates".

```ts
it('The Glimmer Cave is all cave, and everything in it can be reached', () => {
  const doc = templateById('glimmer-cave')!.build();
  expect(doc.walls).toEqual([]);
  expect(doc.cave?.fill).toBe(true);
  const s = caveShape(doc)!;
  const at = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`);
  for (const [a, n] of [['rock-column', 2], ['crystals', 3], ['mushrooms', 3], ['stalagmites', 2], ['campfire', 1]] as const) expect(at(a).length, a).toBeGreaterThanOrEqual(n);
  expect(doc.paths?.some((p) => p.style === 'stream')).toBe(true);
  // no prop or light stands in rock, and each is joined to the camp by open floor
  for (const o of [...doc.objects, ...doc.lights]) expect(distanceAt(s, o.pos), o.id).toBeGreaterThan(0.2);
  for (const o of at('crystals')) expect(caveReaches(doc, at('campfire')[0].pos, o.pos)).toBe(true);
  // the mouth is open at the map's edge
  expect(mouthWidth(doc)).toBeGreaterThanOrEqual(2);
});
```

  `caveReaches` is a flood fill over cells with distance above 0.4 (room for a character); `mouthWidth` is the longest run of cave along the map's border, in squares.
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates` — Expected: FAIL.
- [ ] **Step 3: Build the map,** 28×20, rock filled: a mouth on one side, a winding passage, a large chamber crossed by a stream, a camp on one bank, a side cave with crystals and mushrooms lit in blue-green, rock columns that leave ways round, one rock island. Give every piece with versions an explicit version.
- [ ] **Step 4: Make its picture** with `node tools/templates/thumbs.mjs --full <scratch folder>` against the test build. Look at it full size and fix what looks wrong. Commit only `glimmer-cave.webp`; the other pictures must be unchanged.
- [ ] **Step 5: Run** `npx vitest run`, then `npx playwright test templates --trace off` — Expected: PASS. Look at the New map window, light and dark. **Commit** (`feat: The Glimmer Cave template`).

### Task 8: Release 0.3.0

**Files:**
- Modify (app): `README.md`, `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry only)
- Create (site, branch `changelog-0.3.0`): `content/changelog/0.3.0.md`, `public/img/changelog-cave.webp`

- [ ] **Step 1: Set the version** to 0.3.0; README: the Cave shape, openings, rock around caves. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 2: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, the full `npx playwright test --trace off`. Read the summary line, not only the exit code — Expected: 0 failed. Commit and push; CI must be green.
- [ ] **Step 3: Whole-branch review** as the chosen execution method says, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 4: Write the change log page** in the form of `0.2.3.md`. It says to update before opening a cave map someone shares, because 0.2.x shows the map without its caves. Run the site's tests — Expected: pass. Push; it is merged only after the owner has published.
- [ ] **Step 5: Write for the owner** a short plain-text release description (to paste **before** pressing Publish) and a tester note for Discord that asks for one thing first: a cave joined to a room, tried in Roll20 with dynamic lighting.
- [ ] **Step 6: Ask the owner** to approve merging `caves` to the app's main now, and `changelog-0.3.0` to the site's main once 0.3.0 is published.
- [ ] **Step 7: After the owner publishes:** watch both builds, and rerun one that failed for lack of a machine; `latest.json` must list `windows-x86_64` and a darwin platform with non-empty notes; merge the change log page.
