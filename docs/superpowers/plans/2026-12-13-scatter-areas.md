# Scatter Areas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Scatter tool. You paint an area and it fills with randomly placed props. The area stays one living thing: you can tune its density, size range and prop list, reshuffle it, cut it with Alt, or break it apart into ordinary props.

**Architecture:**
- **Data.** An area stores a painted mask (8×8 cells per square), its settings and a seed.
- **Placement.** A pure function works out the area's props from those, the walls and the asset library. It uses a seeded field of candidate spots with per-spot ranks and a stacking rule that is independent of the mask. That is what makes growing, cutting and density changes add or remove props without moving the rest.
- **Drawing and editing.** A new render layer draws area props under hand-placed props. A new tool paints masks, and undoable commands store only the changed cell rectangle.

**Tech Stack:** TypeScript, PixiJS 8, Vitest, Playwright, fflate.

**Spec:** `docs/superpowers/specs/2026-12-13-scatter-areas-design.md`

## Global Constraints

**Format and undo**
- Map format stays `version: 1`. `MapDoc.scatter` is optional, and missing means no areas.
- Each area's mask is saved as a binary file in the project zip, cropped to its bounding box.
- One undo step per brush stroke, per panel change (a slider counts when released), per Break apart, and per delete.
- Commands report `bytes`. A stroke stores only the changed cell rectangle (before and after), never the whole map.

**Placement**
- No `Math.random` (or any other unseeded randomness) in placement: the same doc and library always give the same props.
  - A new seed is chosen only when an area is created or reshuffled.
- Stability:
  - Painting more of an area only adds props.
  - Raising density only adds props; lowering it only removes them.
  - Cutting with Alt only removes props. Those are the ones cut away, plus edge thinning within 0.75 squares of the new edge.
  - Only Reshuffle, or a change to the prop list or size range, rearranges what's there.
- Walls (any kind):
  - A prop's centre stays at least half the prop's size away from every wall segment. Half size = `max(w, h) × scale / 2`, in squares.
  - Walls never change which other props show; they only hide the props they block.
- Props near an area's edge thin out. Area props draw below hand-placed props, and areas later in `doc.scatter` draw above earlier ones.

**Defaults and copy**
- **Presets:**
  - `forest` = tree (more), bush, rock
  - `rocky` = rock (more), bush
  - `scrub` = bush (more), rock
  - `custom` = anything edited by hand
  - Starter ids: `starter:tree`, `starter:bush`, `starter:rock`.
  - "More" weight is 3; normal weight is 1.
- **Slider defaults:**
  - Density: default `0.6`, range `0.05`–`1`.
  - Size: default `0.8`–`1.2`, range `0.5`–`1.5`.
  - Brush: diameter default `2` squares, range `0.5`–`10`.
- **Toolbar:** a **Scatter** button after Rooms, shortcut `t`, title "Scatter (T)". The other shortcuts are unchanged.
- **Panel copy:**
  - Section `Scatter area` when an area is selected; `New scatter area` when the Scatter tool is active with nothing selected.
  - Preset names `Forest`, `Rocky ground`, `Scrub`, `Custom`.
  - Buttons `Reshuffle`, `Break apart`, `Delete area`.
  - Hint: "Drag to paint an area. Click an area to select it. Alt-drag cuts. Esc deselects."

**Speed**
- Placing a whole 100×100 map at density 1 takes under 500 ms (unit test).
- A full-map forest at density 1 adds under `ADDED_MS` (16 ms) to an idle frame.
- Painting a stroke on a 50×50 forest stays under `ADDED_MS` over idle.
- The existing checks in `tests/e2e/perf.spec.ts` keep passing.

**Process**
- Commits use `git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`, with messages ending in the two attribution lines:
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`
- E2E: run `npx vite build --mode test` before Playwright, run `pkill -f "vite preview --mode test"` before each run, and always pass `--trace off`.

## Review Focus

1. **A prop removed from the library** while an area still lists it (for example a deleted imported texture pack): the area skips it, with no crash and no blank sprites. Tested in Task 2 (`missing assets are skipped`).
2. **An area whose prop list is empty, or whose props are all blocked by walls**: it shows no props but can still be selected by clicking inside its shape, and deleted. Tested in Task 2 (`an empty prop list places nothing`) and Task 5 (`clicking inside an area with no props selects it`).
3. **Painting over or past the map edge**: the mask is clipped and nothing throws. Props never sit outside the map. Tested in Task 1 (`painting past the map edge is clipped`) and Task 2 (`no prop centre lies outside the map`).
4. **Undoing the stroke that created the selected area**: the selection is cleared, and the panel doesn't show a dead area. Tested in Task 5 (`undoing a new area clears its selection`).
5. **Saved file size with a full-map forest**: the zipped project stays small. Tested in Task 3 (`a full-map area saves compactly`).

---

### Task 1: Area data, mask painting and commands

**Files:**
- Create: `src/model/scatterMask.ts`
- Modify: `src/model/types.ts`, `src/model/commands.ts`
- Test: `tests/unit/model/scatterMask.test.ts`, `tests/unit/model/commands.test.ts`

**Interfaces:**
- Produces, in `types.ts`:
  - `ScatterPick { asset: AssetId; more: boolean }`.
  - `ScatterPreset = 'forest' | 'rocky' | 'scrub' | 'custom'`.
  - `ScatterArea`, with fields:
    - `id: string`
    - `preset: ScatterPreset`
    - `picks: ScatterPick[]`
    - `density: number`
    - `sizeMin: number`, `sizeMax: number`
    - `seed: number` (uint32)
    - `mask: Uint8Array` — full map size, `(width*8) × (height*8)`, row-major; 1 means in the area.
  - `MapDoc.scatter?: ScatterArea[]`.
- Produces, in `scatterMask.ts`:
  - `CELLS_PER_SQUARE = 8`
  - `type CellRect = { x: number; y: number; w: number; h: number }` (in cells)
  - `emptyMask(doc): Uint8Array`
  - `maskAt(doc, mask, p: Vec2): boolean` (p in squares; false outside the map)
  - `brushCells(doc, centre: Vec2, diameter: number): CellRect | null`: the clipped bounding rect of the brush, or null when the brush is fully outside the map.
  - `stamp(doc, mask, centre, diameter, value: 0 | 1): void`: sets the cells whose centres lie within the circle.
  - `readCells(doc, mask, r: CellRect): Uint8Array`
  - `writeCells(doc, mask, r: CellRect, data: Uint8Array): void`
  - `unionRect(a: CellRect | null, b: CellRect | null): CellRect | null`
  - `maskBounds(doc, mask): CellRect | null`
  - `isEmpty(mask): boolean`
- Produces, in `commands.ts`:
  - `addArea(a: ScatterArea): Command`: appends; undo removes; `bytes = a.mask.length`.
  - `deleteArea(id: string): Command`: undo re-inserts at the same index; `bytes = mask.length`.
  - `updateArea(id: string, patch: Partial<Pick<ScatterArea, 'preset' | 'picks' | 'density' | 'sizeMin' | 'sizeMax' | 'seed'>>): Command`
  - `paintArea(id: string, r: CellRect, before: Uint8Array, after: Uint8Array): Command`
    - `do` writes `after` and `undo` writes `before`. Both are idempotent.
    - `bytes = before.length + after.length`.
  - Every command that changes an area replaces `doc.scatter[i]` with a shallow copy (`{ ...a }`), so renderers can detect the change by reference. The mask buffer may be shared.
  - Delete `doc.scatter` when the last area is removed and it was absent before.

- [ ] **Step 1: Write the failing tests**
  - **`stamp marks the cells inside the brush circle`.** 10×10 map; stamp at (5,5) with diameter 2. Then:
    - `maskAt` at (5,5) and (5.9,5) is true;
    - `maskAt` at (6.1,5) is false;
    - exactly the cells whose centres lie within radius 1 of (5,5) are set, checked by count with a brute-force loop in the test.
  - **`painting past the map edge is clipped`.**
    - `brushCells` at (−0.5, 3) with diameter 2 gives `x === 0`.
    - Stamping there doesn't throw, and `maskAt({x:-0.2,y:3})` is false.
    - `brushCells` at (−5,−5) with diameter 2 is null.
  - **`readCells and writeCells round-trip a rect`.**
  - **`maskBounds and isEmpty`.**
  - In `commands.test.ts`:
    - **`addArea, paintArea and deleteArea undo exactly`.** Add an area, stamp a stroke through `paintArea`, delete it, then undo three times. The mask bytes and `doc.scatter` match each earlier snapshot, and the `scatter` key is gone at the start state.
    - **`area commands replace the area object`.** The reference after `paintArea` and after `updateArea` is a new object.
    - **`paintArea bytes count only the rect`.** A 16×16-cell stroke gives `bytes === 512`.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run tests/unit/model/scatterMask.test.ts tests/unit/model/commands.test.ts`
  Expected: FAIL. The module is missing and the commands aren't exported.

- [ ] **Step 3: Implement the types, `scatterMask.ts` and the commands**

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `npx vitest run && npx tsc --noEmit`
  Expected: PASS, and the typecheck is clean.

- [ ] **Step 5: Commit**: "Scatter: area data, mask painting and commands"

### Task 2: Placement

**Files:**
- Create: `src/model/scatterPlace.ts`, `src/model/scatterPresets.ts`
- Test: `tests/unit/model/scatterPlace.test.ts`

**Interfaces:**
- Consumes: `ScatterArea`, `maskAt`, `CELLS_PER_SQUARE` (Task 1). `segmentsOf` from `geometry.ts`. `AssetLibrary.get(id)`, whose meta has `width`, `height` and `pxPerSquare`.
- Produces, in `scatterPresets.ts`:
  - `PRESETS: Record<Exclude<ScatterPreset, 'custom'>, ScatterPick[]>` (see Global Constraints)
  - `PRESET_LABELS: Record<ScatterPreset, string>`
  - `DEFAULT_SETTINGS = { preset: 'forest', picks: PRESETS.forest, density: 0.6, sizeMin: 0.8, sizeMax: 1.2 }`
  - `DENSITY_RANGE = [0.05, 1]`, `SIZE_RANGE = [0.5, 1.5]`, `MORE_WEIGHT = 3`
- Produces, in `scatterPlace.ts`:
  - `type ScatterInstance = { key: string; asset: AssetId; pos: Vec2; rotation: number; scale: number; flipX: boolean; radius: number }`
    - `key` is `"i,j"` of the candidate.
    - `radius` is half size in squares.
  - `placeArea(doc: MapDoc, area: ScatterArea, lib: AssetLibrary): ScatterInstance[]`, sorted by key.
  - `CANDIDATE_SPACING = 0.5` (squares)
  - `hash01(seed: number, i: number, j: number, k: number): number`, in [0,1)

**Algorithm.** The tests check its properties but don't determine it, so here it is:

- **Candidates.** Candidate `(i, j)` covers `0 ≤ i < width/S` and `0 ≤ j < height/S`, where `S = CANDIDATE_SPACING`.
  - Position: `((i + 0.1 + 0.8·hash01(seed,i,j,1)) · S, (j + 0.1 + 0.8·hash01(seed,i,j,2)) · S)`.
  - Rank: `r = hash01(seed,i,j,0)`.
  - It is **eligible** when `r < density`.
- **Each candidate's prop.** Picks with an asset missing from `lib` are dropped first; with no picks left, there are no props.
  - The pick is chosen by weight (`MORE_WEIGHT` for `more`, else 1) using `hash01(…,3)`.
  - `scale = sizeMin + (sizeMax − sizeMin)·hash01(…,4)`
  - `rotation = 360·hash01(…,5)`
  - `flipX = hash01(…,6) < 0.5`
  - `radius = max(w,h)·scale/2`, where `w` and `h` are the asset size in squares from its meta.
- **Stacking.** This rule must not look at the mask or the walls, so that growing, cutting and walls stay stable.
  - An eligible candidate is **suppressed** when an eligible candidate within 6 cells in each direction has a lower rank and lies closer than `0.7·(radius_a + radius_b)`.
  - Rank ties break on key.
- **Edge thinning.** `f` is the fraction of 8 points on a ring of radius 0.75 squares around the candidate that are inside the mask.
- **Shown.** A candidate is shown when all of these hold:
  - it is eligible and not suppressed;
  - `maskAt(pos)` is true;
  - `r < density·(0.5 + 0.5·f)`;
  - its distance to every wall segment (`segmentsOf`, any kind) is at least `radius`.
- Only candidates inside `maskBounds` grown by 1 square, plus the 6-cell suppression margin, need evaluating.

- [ ] **Step 1: Write the failing tests** in `scatterPlace.test.ts`, on a 20×20 map with the starter library loaded as in `fakeCtx`.
  - **`the same input gives the same props`.** Also: `vi.spyOn(Math, 'random')` is never called.
  - **`painting more only adds props`.** Grow a 6×6 painted block to 10×10. Every instance from before is present after with identical fields.
  - **`density changes only add or remove props`.**
    - Going from 0.4 to 0.8, the old set ⊆ the new set, with identical fields.
    - Going from 0.8 to 0.4, the new set ⊆ the old set.
  - **`cutting only removes props`.** The new set ⊆ the old set.
  - **`reshuffle rearranges`.** A different seed gives a different key set.
  - **`props don't stack`.** For every pair of shown instances, `dist ≥ 0.7·(ra + rb) − 1e-9`.
  - **`no bald patches in the interior`.** A forest at density 1 over the full 20×20 map: every 2×2-square block at least 2 squares from the map edge holds at least one instance centre.
  - **`edge props thin out`.** At density 1, the count of instances per square within 0.75 squares of the mask edge is lower than in the interior.
  - **`props keep clear of walls, and deleting the wall brings them back`.**
    - With a wall from (0,10) to (20,10), every instance has distance to the wall ≥ its radius.
    - With the wall removed, the result equals the no-wall result.
    - Every no-wall instance away from the wall is still present with the wall.
  - **`missing assets are skipped`.** Picks are `[{asset:'imported:gone', more:true}, {asset:'starter:bush', more:false}]`: every instance is `starter:bush`.
  - **`an empty prop list places nothing`.**
  - **`no prop centre lies outside the map`.**
  - **`a full 100x100 forest is placed in under 500 ms`.**

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run tests/unit/model/scatterPlace.test.ts`
  Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `scatterPresets.ts` and `scatterPlace.ts`** as specified. `hash01` is any good integer hash, such as a mix of `Math.imul` and xor-shift over seed, i, j and k.

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `npx vitest run && npx tsc --noEmit`
  Expected: PASS.

- [ ] **Step 5: Commit**: "Scatter: stable seeded placement"

### Task 3: Save and load areas

**Files:**
- Modify: `src/project/projectFile.ts`
- Test: `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Consumes: `ScatterArea`, `maskBounds`, `readCells`, `writeCells`, `emptyMask` (Task 1).
- Produces:
  - **Save.** Each area is written as `scatter/area-<index>.bin`, holding its mask cropped to `maskBounds`.
    - In `map.json`, each area appears without `mask` and with `maskBox: CellRect`. An empty mask is not saved at all.
  - **Load.**
    - Rebuild full-size masks.
    - Throw `ProjectFormatError('The scatter areas in this file are damaged.')` when a file is missing, has the wrong length, or `maskBox` lies outside the map.
    - Copy `picks` only as an array of `{asset: string, more: boolean}`. Clamp `density`, `sizeMin` and `sizeMax` to their ranges, and give `preset` `'custom'` when it isn't a known value.
    - Without `scatter`, the doc has no `scatter` key.

- [ ] **Step 1: Write the failing tests**
  - **`scatter areas survive save and load`**: masks byte-equal, settings equal.
  - **`a map without areas loads with none`.**
  - **`damaged scatter data is reported`**: a missing bin file, and a `maskBox` outside the map.
  - **`a full-map area saves compactly`**: a 100×100 map fully painted gives a zipped project size increase under 64 KB compared with the same map without the area.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run tests/unit/project/projectFile.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement saving and loading**

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `npx vitest run && npx tsc --noEmit`
  Expected: PASS.

- [ ] **Step 5: Commit**: "Project file: save and load scatter areas"

### Task 4: Drawing areas

**Files:**
- Create: `src/render/scatterLayer.ts`
- Modify:
  - `src/render/mapRenderer.ts`: add the layer below `objects`, draw a blue outline for a selected area, and add the brush preview circle.
  - `src/render/objectLayer.ts`: export the sprite-texture logic if it can be shared.
  - `src/export/imageExport.ts`: draw the scatter layer below objects.
  - `src/editor/tools/tool.ts`: add `setPreviewCircle` to `ToolContext`.
  - `src/app.ts`: wire it up.
  - `tests/unit/editor/fakeCtx.ts`: add `setPreviewCircle` and `calls.previewCircle`.
- Test: `tests/e2e/scatter.spec.ts` (new), `tests/e2e/perf.spec.ts`, `tests/e2e/export.spec.ts`

**Interfaces:**
- Consumes: `placeArea`, `ScatterInstance` (Task 2).
- Produces:
  - `class ScatterLayer extends Container` with `sync(doc: MapDoc): void`, `settled(): Promise<void>` and `instancesOf(areaId: string): ScatterInstance[]`, which returns the last placed instances.
    - `sync` re-places an area only when its object reference changed or the wall segments changed. Use a cheap signature of all wall segment endpoints.
    - Sprites are keyed by `areaId + ':' + key`. Their size and angle follow `ObjectLayer`: `objectFootprint` with `scale`, and a negative x scale for flipped props.
    - Area order follows `doc.scatter`.
  - `MapRenderer.scatter: ScatterLayer`, a public field so the tools can reach `instancesOf`.
  - `ToolContext.setPreviewCircle(c: { x: number; y: number; r: number } | null): void`, drawn as a thin blue circle.
  - **Selection outline.** When an id in the selection is an area id, `drawSelection` draws the mask's boundary as merged horizontal and vertical cell-edge runs, in the same blue.
  - **App reach for tests.** The e2e tests reach area instances through `app.renderer.scatter.instancesOf(id)`.

- [ ] **Step 1: Write the failing e2e tests**
  - In `scatter.spec.ts`:
    - **`a scatter area draws its props`.**
      - Push an area by script: forest, density 1, a 6×6 painted block at squares 2..7, seed 1. Refresh.
      - `instancesOf(id).length > 0`.
      - The pixel at the first instance's centre differs from the bare grass pixel sampled there before.
    - **`area props draw below hand-placed props`.**
      - Place a crate (`starter:crate`) on top of a tree instance's centre.
      - The pixel there equals the pixel of the same crate on bare ground, within 6 per channel.
    - **`a selected area is outlined`.**
      - Select the area id.
      - A pixel on the mask's top edge, at (4.5, 2.0), is bluish (`b > r + 40`).
  - In `export.spec.ts`: **`exported image includes scatter areas`**: compare the export pixel at an instance centre with an export without the area.
  - In `perf.spec.ts`:
    - **`a full-map forest adds little to an idle frame`**: 100×100 map, forest at density 1. `idleForest − idleEmpty < ADDED_MS`.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vite build --mode test && pkill -f "vite preview --mode test"; npx playwright test tests/e2e/scatter.spec.ts tests/e2e/export.spec.ts tests/e2e/perf.spec.ts --trace off`
  Expected: the new tests FAIL, because `renderer.scatter` is undefined.

- [ ] **Step 3: Implement it**

- [ ] **Step 4: Run the tests to verify they pass**

  Run: the same command, plus `npx vitest run && npx tsc --noEmit`.
  Expected: all pass, including the existing perf checks.

- [ ] **Step 5: Commit**: "Scatter: draw areas, outline the selected one, brush preview"

### Task 5: The Scatter tool and Select integration

**Files:**
- Create: `src/editor/tools/scatterTool.ts`
- Modify:
  - `src/editor/tools/tool.ts`: `ToolId` gains `'scatter'`.
  - `src/app.ts`:
    - register the tool and the `tool:scatter` action;
    - `afterHistory` prunes stale area ids too;
    - provide an `instancesOf` lookup to the tools.
  - `src/editor/shortcuts.ts`: `t`.
  - `src/editor/tools/selectTool.ts`:
    - a click on an area prop selects the area;
    - Delete removes selected areas;
    - areas don't move, rotate or flip.
- Test: `tests/unit/editor/scatterTool.test.ts`, `tests/unit/editor/selectTool.test.ts`

**Interfaces:**
- Consumes:
  - Task 1: `stamp`, `brushCells`, `readCells`, `writeCells`, `unionRect`, `isEmpty`, `emptyMask`, `addArea`, `paintArea`, `deleteArea`, `updateArea`.
  - Task 2: `DEFAULT_SETTINGS`, `placeArea`.
  - Task 4: `setPreviewCircle`.
  - `batch`, `addObject`, `newId`.
- Produces:
  - `class ScatterTool implements Tool`, with `id = 'scatter'` and these fields:
    - `settings: { preset, picks, density, sizeMin, sizeMax }`, defaulting to `DEFAULT_SETTINGS`;
    - `brush = 2` (diameter in squares).
  - `areaAt(doc: MapDoc, p: Vec2): ScatterArea | null`: the last area in `doc.scatter` whose mask holds `p`.
  - `breakApart(doc: MapDoc, area: ScatterArea, instances: ScatterInstance[]): Command`, built as `batch('Break apart', [deleteArea, ...addObject])`.
    - The objects keep pos, rotation, scale and flipX.
    - Their z values sit below every existing object: `minZ − n … minZ − 1`, in instance order.
  - `hitAreaProp(ctx, p, instancesOf): ScatterArea | null`, in `selectTool.ts`. It checks each instance's rotated footprint, in the same way as `hitObject`.
  - `ToolContext.instancesOf(areaId: string): ScatterInstance[]`. Add it to `fakeCtx` by computing `placeArea` directly.
- **Behaviour:**
  - **Click and drag.**
    - A press and release with less than 4 screen pixels of movement is a **click**.
    - A click inside an area (`areaAt`) selects it. A click anywhere else selects nothing.
  - **A drag paints, live.**
    - **With nothing selected,** a drag creates an area with the tool's settings, a new seed from `crypto.getRandomValues`, and `preset` from the settings. On release it applies `addArea` as one step and selects the area.
    - **With an area selected,** a drag grows it, as one `paintArea` step.
    - **Alt-drag with an area selected** cuts only that area.
    - **Alt-drag with nothing selected** cuts every area under the brush, as one `batch('Cut areas', …)` step.
    - Any area cut down to empty is removed in the same step (`deleteArea`).
    - A stroke that changes nothing records no step.
  - **Brush preview.** `setPreviewCircle` follows the pointer, with `r = brush/2`.
  - **Esc.** During a stroke, Esc cancels the stroke and restores the masks. Otherwise it deselects.
  - **Delete or Backspace** with an area selected applies `deleteArea` and deselects.
  - **`commitPending()`** finishes an in-progress stroke as its step and returns false. A tool switch keeps the paint.

- [ ] **Step 1: Write the failing tests**, using `fakeCtx` with a 20×20 map.
  - **`dragging on empty ground makes a new selected area in one step`.**
  - **`dragging with an area selected grows it in one step`.**
  - **`a click selects the area under the pointer and a click outside deselects`.** Include two overlapping areas: the later one wins.
  - **`clicking inside an area with no props selects it`.** Use `picks: []`.
  - **`alt-dragging with nothing selected cuts every area under the brush`.** Two overlapping areas, one stroke, one undo step.
  - **`cutting an area to nothing removes it`.**
  - **`delete key removes the selected area`.**
  - **`a stroke that changes nothing records no step`.** Grow over an already painted spot.
  - **`escape during a stroke restores the area`.**
  - **`undoing a new area clears its selection`.** This goes through `App.afterHistory` pruning. Test the pruning helper directly if `App` can't be built in unit tests: extract `pruneSelection(doc, ids)` from `app.ts` into `src/model/selection.ts` and test that.
  - **`break apart turns props into ordinary objects below existing ones`.** Same count as the instances, identical fields, all z values below the existing objects, and one undo step restores the area.
  - In `selectTool.test.ts`:
    - **`clicking an area prop selects the area`.**
    - **`delete removes a selected area`.**

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run tests/unit/editor/scatterTool.test.ts tests/unit/editor/selectTool.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the tool, the Select changes, pruning, registration and the shortcut**

- [ ] **Step 4: Run the tests to verify they pass, and check stroke speed**
  - Add to `perf.spec.ts`: **`painting a scatter stroke on a 50x50 forest stays responsive`**, following the pattern of the existing painting test. `median − idle < ADDED_MS`.
  - Run: `npx vitest run && npx tsc --noEmit && npx vite build --mode test && pkill -f "vite preview --mode test"; npx playwright test tests/e2e/perf.spec.ts --trace off`
  - Expected: all pass.
  - If the stroke check fails, re-place only the candidates in the stroke's dirty rect plus a 6-cell margin, rather than the whole area.

- [ ] **Step 5: Commit**: "Scatter tool: paint, select, cut, break apart"

### Task 6: Toolbar, panel, end-to-end and README

**Files:**
- Modify: `src/ui/toolbar.ts`, `src/ui/propertiesPanel.ts`, `README.md`
- Test: `tests/e2e/scatter.spec.ts`

**Interfaces:**
- Consumes: `ScatterTool` (Task 5); `PRESETS`, `PRESET_LABELS`, `DENSITY_RANGE`, `SIZE_RANGE` (Task 2); `updateArea`, `deleteArea` (Task 1); `breakApart` (Task 5).
- Produces:
  - **Toolbar:** a `Scatter` button with `data-tool="scatter"` after Rooms, titled "Scatter (T)".
  - **Panel, when exactly one selected id is an area** (any tool): section `Scatter area`, holding:
    - a `select[data-scatter-preset]`. Choosing a preset sets `picks` and `preset` as one `updateArea`.
    - one row per object asset in `lib.list('object')`, sorted by label. Each row has:
      - `input[type=checkbox][data-scatter-pick="<asset>"]`
      - a "more" toggle `[data-scatter-more="<asset>"]`
      - Any edit sets `preset: 'custom'`.
    - a density slider `[data-scatter-density]` and size min/max sliders `[data-scatter-size-min]` / `[data-scatter-size-max]`. Use the existing `slider(..., oncommit)` helper: live on input, one `updateArea` on change.
    - buttons `[data-scatter-reshuffle]` (new seed), `[data-scatter-break]` and `[data-scatter-delete]`.
  - **Panel, when the Scatter tool is active with nothing selected:** section `New scatter area`, with the same controls editing `tool.settings` (no history), plus the hint text.
  - **Brush slider** `[data-scatter-brush]` (tool's `brush`), shown in both sections while the Scatter tool is active.

- [ ] **Step 1: Write the failing e2e tests** in `tests/e2e/scatter.spec.ts`:
  - **`painting with the Scatter tool makes a forest`.**
    - Press `t` and drag across squares 3..8 on row 5.
    - One area exists and it has instances.
    - The panel shows `Scatter area` with preset `forest`.
  - **`the density slider thins the forest in one undo step`.**
    - Set `[data-scatter-density]` to 0.2 and dispatch change.
    - The instance count drops, and the remaining keys ⊆ the earlier keys.
    - `app.undo()` once restores the count.
  - **`alt-drag cuts a road through the forest`.** No instance centre lies within 0.5 squares of the cut line.
  - **`break apart makes ordinary props`.** `doc.objects.length` equals the earlier instance count, and `doc.scatter` is empty.
  - **`reshuffle changes the arrangement`.**

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vite build --mode test && pkill -f "vite preview --mode test"; npx playwright test tests/e2e/scatter.spec.ts --trace off`
  Expected: the new tests FAIL, because there's no Scatter button or panel.

- [ ] **Step 3: Implement the toolbar and panel, and update the README.** In the README, add a **Scatter** row to the tool table after Rooms:

  > **Scatter** | T | Paint an area and it fills with props (Forest, Rocky ground, Scrub, or your own pick of props, starter or imported). Click an area to select it, then change its density, size range or props, or Reshuffle. Drag to grow it; Alt-drag cuts clearings and roads. **Break apart** turns it into ordinary props you can move one by one. Props keep clear of walls and show in the Roll20 export.

- [ ] **Step 4: Run the full suite**

  Run: `npx tsc --noEmit && npx vitest run && npx vite build --mode test && pkill -f "vite preview --mode test"; npx playwright test --trace off`
  Expected: typecheck clean, all unit tests pass, all e2e tests pass.

- [ ] **Step 5: Commit**: "Scatter: toolbar, panel and README"
