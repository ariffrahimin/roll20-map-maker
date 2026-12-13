# Autotile Borders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Where solid squares of two different textures meet, draw a ragged edge with a soft shadow. The higher slot spills over the lower one. A Borders checkbox in the Paint panel switches it on or off; it is saved with the map and is undoable.

**Architecture:**
- **Solid map.** The CPU keeps a per-square "solid slot" map: the slot that fills the whole square, or none. It is recomputed for the area each paint touches, or for the whole map when no area is given, and uploaded as a small nearest-filtered texture.
- **Shader.** The ground fragment shader reads the solid map for the 3×3 squares around each pixel and computes the distance to every higher-slot neighbour. It overlays that texture where the distance is under a noise-wobbled reach, darkening a band just beyond it.
- **Painting data.** The painting data is never changed. Export gets borders automatically because it renders through the same `GroundLayer`.

**Tech Stack:** TypeScript, PixiJS 8 (WebGL 2 / GLSL ES 3.00), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-autotile-borders-design.md`

## Global Constraints

- Look is a ragged edge plus a soft shadow. The texture lower in the list (higher slot number) sits on top.
- The Borders checkbox is on by default, saved with the map, undoable, and marks the map unsaved.
- Map format stays `version: 1`. The new optional key is `ground.borders`; a missing value means on.
- Painting data (`ground.weights`) is never modified by borders.
- Only squares that are solidly one texture take part. Soft-brushed (mixed) squares are left exactly as today.
- No border at the map edge; nothing is drawn outside the map.
- Away from edges the ground looks identical with borders on or off.
- Per-move speed check: added time over an idle frame stays under 16 ms (`ADDED_MS` in `tests/e2e/perf.spec.ts`).
- Commits: `git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`, with messages ending in the two attribution lines:
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`
- Run `pkill -f "vite preview --mode test"` before each e2e run.

## Review Focus

1. **A soft-brushed square next to a solid higher-slot square** gets no ragged edge and no shadow, and looks identical with borders on and off. Tested in Task 3 (`soft-brushed squares are left alone`).
2. **A 1-square-wide path of a lower texture between two higher ones** still shows its own texture at its middle. Tested in Task 3 (`a one-square path stays visible`).
3. **Undo, redo and opening a map** call `markGroundDirty()` with no area, so the whole solid map must be recomputed: borders follow the undone painting. Tested in Task 3 (`undoing a painted square removes its border`).
4. **Solid squares on the map's outer edge** show no rim, shadow or leak there. Tested in Task 3, inside `nothing changes away from texture edges`.
5. **Maps saved before this feature, or with a non-boolean `borders` value,** open with borders on. Tested in Task 1.

---

### Task 1: Borders setting, command and file round-trip

**Files:**
- Modify: `src/model/types.ts`, `src/model/mapDoc.ts`, `src/model/commands.ts`, `src/project/projectFile.ts`
- Test: `tests/unit/model/commands.test.ts`, `tests/unit/model/mapDoc.test.ts`, `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Produces:
  - `GroundState.borders?: boolean`, with doc comment "Ragged borders where solid squares of different textures meet. Missing means on."
  - `bordersOn(doc: MapDoc): boolean` in `src/model/mapDoc.ts`. It returns `doc.ground.borders !== false`.
  - `setBorders(on: boolean): Command` in `src/model/commands.ts`. Its label is `'Turn texture borders on'` or `'Turn texture borders off'`. `undo` restores the previous value exactly; if the key was absent before, it is deleted again.
  - `createMap` does not add the key.

- [ ] **Step 1: Write the failing tests**
  - `mapDoc.test.ts`: `bordersOn is true for a new map and when borders is missing, false only for false`.
  - `commands.test.ts`: `setBorders turns borders off and undo brings back the missing key`. It applies `setBorders(false)` through `History`, expects `bordersOn(d) === false` and `history.dirty === true`, undoes, then expects `'borders' in d.ground` to be `false`.
  - `projectFile.test.ts`:
    - `borders off survives save and load`.
    - `a map saved without borders opens with borders on`. Save, then delete the key from the parsed `map.json` before re-zipping, or build the zip by hand the way the existing tests do.
    - `a non-boolean borders value is ignored`. `"borders": "no"` loads with `bordersOn === true` and no `borders` key.

- [ ] **Step 2: Run the tests to verify they fail**

  Run: `npx vitest run tests/unit/model tests/unit/project`
  Expected: FAIL. `bordersOn` and `setBorders` are not exported, and the round-trip loses `borders`.

- [ ] **Step 3: Implement the type, `bordersOn`, `setBorders`, and loading in `loadProject`**

  Copy `raw.ground.borders` into the loaded doc only when `typeof === 'boolean'`. Saving already includes it, because `saveProject` spreads `ground` minus `weights`.

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `npx vitest run && npx tsc --noEmit`
  Expected: all unit tests pass and the typecheck is clean.

- [ ] **Step 5: Commit**: "Ground borders setting: saved with the map, undoable"

### Task 2: Which squares are solid

**Files:**
- Modify: `src/model/squares.ts`
- Test: `tests/unit/model/squares.test.ts`

**Interfaces:**
- Produces:
  - `SOLID_MIN = 250`.
  - `solidSlot(doc: MapDoc, s: Square): number` in `src/model/squares.ts`. It returns the slot (0–7) whose weight is ≥ `SOLID_MIN` at every one of the square's 16×16 mask pixels, or `-1` if there is no such slot or `s` is outside the map.
  - Approach: take the dominant slot of the square's first mask pixel, then check that slot's channel only at every pixel, exiting early on the first failure.

- [ ] **Step 1: Write the failing tests**
  - `solidSlot is 0 on a fresh map and the filled slot after fillSquares`. Fill square (2,1) with slot 3; expect `3` there and `0` at (1,1).
  - `solidSlot is -1 when any pixel of the square is blended`. After filling slot 3, set one mask pixel of the square to slot 3 = 200 and slot 0 = 55 (use `setWeights`); expect `-1`.
  - `solidSlot accepts small rounding (weight 250) and is -1 outside the map`. Expect `-1` for (-1,0) and for (width, 0).

- [ ] **Step 2: Run the tests to verify they fail**

  Run: `npx vitest run tests/unit/model/squares.test.ts`
  Expected: FAIL, because `solidSlot` is not exported.

- [ ] **Step 3: Implement `solidSlot`**

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `npx vitest run tests/unit/model/squares.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**: "Squares: detect squares solidly painted with one texture"

### Task 3: Ragged edges and shadows in the ground shader

**Files:**
- Create: `src/render/groundShader.ts`. It takes the vertex and fragment sources out of `groundLayer.ts` and adds the borders.
- Modify: `src/render/groundLayer.ts`, `src/render/mapRenderer.ts`
- Test:
  - Create `tests/e2e/borders.spec.ts`.
  - Modify `tests/e2e/tools.spec.ts`: the "hard edges" test sets `app.doc.ground.borders = false; app.renderer.refresh()` in its setup, with the comment `// straight cuts are the Borders-off look`.
  - Modify `tests/e2e/perf.spec.ts`.
  - Modify `tests/e2e/export.spec.ts`.

**Interfaces:**
- Consumes: `bordersOn(doc)` (Task 1), `solidSlot(doc, s)` (Task 2).
- Produces:
  - `GroundLayer.markDirty(rect?: GroundRect): void`. With `rect`, only the squares that rect's mask pixels touch get their solid slot recomputed at the next `flush()`. Without `rect`, every square is recomputed. Several calls between flushes add up.
  - `GroundLayer.syncSlots()` also sets the `uBorders` uniform from `bordersOn(doc)`.
  - `MapRenderer.markGroundDirty(rect?)` passes `rect` through.

**GroundLayer additions:**
- A `Uint8Array` of `width*height*4` bytes holds `solidSlot + 1`, or 0 when the square isn't solid, in the R byte of each square.
- It is uploaded as `BufferImageSource` with `rgba8unorm`, `scaleMode: 'nearest'`, `clamp-to-edge` and shader resource name `uSolid`.
- The full map is computed in the constructor, so export gets it too.
- The new uniform is `uBorders: { value: 1, type: 'f32' }` in the existing `UniformGroup`.

**Fragment shader algorithm.** Positions are in grid units (`sq = vUV * uMapSize`); `cell = floor(sq)`, `f = sq - cell`.

1. **Base colour and slot colours.** Compute the base colour exactly as today. Sample the 8 slot textures once at the top into `vec3 col[8]`, so later lookups use dynamic indices into a plain array, not samplers. Compute `aa = max(fwidth(sq.x), fwidth(sq.y))`, which is one screen pixel in squares, before any branching.
2. **Early exit.** `S = solid(cell)`, where `solid(c)` is `texelFetch(uSolid, c, 0).r * 255 + 0.5` minus 1, or -1 when `c` is outside the map. If `uBorders < 0.5` or `S < 0`, output the base colour.
3. **Neighbours.** For each of the 8 neighbours `n` (offset `o ∈ {-1,0,1}²`, `o ≠ 0`), `T_n = solid(cell + o)`. Out-of-map and mixed neighbours are -1 and ignored. The neighbour's distance is the distance from `f` to that unit box: `length(max(abs(f - (o + 0.5)) - 0.5, 0.0))`.
4. **Distance per higher slot.** For each slot `t` from `S+1` to 7, ascending:
   - Combine the 4 **edge** neighbours with `T_n == t` using smooth-min `smin(a,b) = min(a,b) - h*h*K/4`, where `h = max(K - abs(a-b), 0)/K`. This rounds off inner corners.
   - Then combine the 4 **diagonal** neighbours with `T_n == t` using plain `min`. Smooth-min on diagonals would bulge straight edges at every square corner.
   - If no neighbour has slot `t`, skip `t`.
5. **Wobbled reach.** `r = REACH + WOBBLE * (2*noise(sq + float(t) * vec2(17.3, 9.1)) - 1)`. The noise is value noise hashed on the integer lattice in grid units, in [0,1]: two octaves at 3 and 7 cycles per square, weighted 0.65 and 0.35.
6. **Composite** in ascending `t`:
   - `shadow = 1 - smoothstep(0, SHADOW_W, d - r)`, then `color *= 1 - SHADOW_DARK * shadow`.
   - `a = 1 - smoothstep(-aa, aa, d - r)`, then `color = mix(color, col[t], a)`.

**Constants** are GLSL `const`s at the top of the shader:
- `REACH 0.22` and `WOBBLE 0.12`, so the edge reaches 0.10–0.34 of a square.
- `K 0.3`, `SHADOW_W 0.12`, `SHADOW_DARK 0.35`.

The tests below rely on a reach of at least 0.10 and at most 0.34 and a shadow of at most 0.46. Retuning the look must keep those bounds.

**Test fixture** in `borders.spec.ts`:
- A helper `paint(page, x0, y0, x1, y1, slot)` writes weight 255 for `slot` and 0 elsewhere into every mask pixel of squares x0..x1 × y0..y1 (inclusive). It then calls `app.renderer.markGroundDirty()`.
- A helper `borders(page, on)` sets `doc.ground.borders` and calls `app.renderer.refresh()`.
- Before painting, use `resetView` and set slot 1 to `starter:water`.

- [ ] **Step 1: Write the failing e2e tests in `tests/e2e/borders.spec.ts`**

  Water is slot 1 on a grass base. Throughout, "water-ish" means `b > r`.

  - **`the higher texture spills past the square edge; off gives the straight cut`.** Paint water on squares 3..6 × 2..9.
    - With borders on, the pixels at (7.05, 3.5) and (7.05, 6.5) are water-ish.
    - With borders off, the same pixels are grass (`g > b`).
  - **`the border is ragged, not a straight line`.** Same water block, borders on.
    - Sample 40 points along x = 7.22 for y from 2.1 to 9.9 (one screenshot strip decoded with `decodePng` is fine).
    - At least 4 points are water-ish and at least 4 are not.
  - **`a soft shadow falls on the lower texture`.** Same block. At 20 points along x = 7.36, compare on against off.
    - Every point's `r+g+b` with borders on is ≤ the value with borders off, plus 3.
    - At least 3 points are darker by more than 8.
  - **`nothing changes away from texture edges`.** Paint water on 0..4 × 0..4, which touches the map's top-left edges.
    - Points (2.5, 2.5), (8.5, 8.5), (0.02, 2.5) and (2.5, 0.02) match within 2 per channel with borders on and off.
  - **`soft-brushed squares are left alone`.** Paint water on 3..6 × 2..9. Then make column 7 × 2..9 mixed: every mask pixel gets slot 0 = 128 and slot 1 = 127.
    - Points (6.95, 4.5), (7.05, 4.5) and (7.3, 4.5) match within 2 with borders on and off.
  - **`a one-square path stays visible`.** Paint water on 3..6 × 2..9 and 8..11 × 2..9; column 7 stays grass.
    - With borders on, the 8 points (7.5, 2.5 … 9.5) are all grass (`g > b`).
  - **`undoing a painted square removes its border`.**
    - Use the brush in Squares / Pencil mode, slot 1, and click the centre of square (5, 4) with the mouse, as `tools.spec.ts` does.
    - (6.05, 4.5) is water-ish.
    - Then `app.undo()`; (6.05, 4.5) is grass again.

  In `export.spec.ts`, add **`exported image includes the texture borders`**:
  - On a 12×12 map, with water painted on 3..6 × 2..9, export a PNG at ppg 70.
  - The pixel at (7.05·70, 4.5·70) is water-ish with borders on and grass with borders off.

- [ ] **Step 2: Run them to verify they fail**

  Run: `pkill -f "vite preview --mode test"; npx playwright test tests/e2e/borders.spec.ts tests/e2e/export.spec.ts --trace off`
  Expected:
  - FAIL: spill, ragged, shadow, undo and export.
  - PASS: nothing-changes, soft-brushed and one-square-path, because they hold today too and pin the behaviour.

- [ ] **Step 3: Implement `groundShader.ts`, the GroundLayer solid map and `uBorders`, `markDirty(rect?)`, and the renderer pass-through**

- [ ] **Step 4: Run the tests to verify they pass**

  Run: `pkill -f "vite preview --mode test"; npx playwright test tests/e2e/borders.spec.ts tests/e2e/export.spec.ts tests/e2e/tools.spec.ts tests/e2e/render.spec.ts --trace off`
  Expected: all pass.

- [ ] **Step 5: Add a speed check to `perf.spec.ts`**

  Add **`painting squares with borders on a 50x50 map stays responsive`**:
  - It is the same as the brush test, with setup `app.setTool('brush'); Object.assign(app.tools.brush, { mode: 'squares', shape: 'pencil', squareSize: 1, slot: 1 }); return [5, 5];` and 200 moves.
  - Same assertions: `avg - idle < ADDED_MS`, `avg < BUDGET_MS`.

  Run: `pkill -f "vite preview --mode test"; npx playwright test tests/e2e/perf.spec.ts --trace off`
  Expected: both perf tests pass. Note the logged numbers in the ledger.

- [ ] **Step 6: Commit**: "Ground: ragged edges with a soft shadow where textures meet"

### Task 4: Borders checkbox and README

**Files:**
- Modify: `src/ui/propertiesPanel.ts`, `README.md`
- Test: `tests/e2e/tools.spec.ts`

**Interfaces:**
- Consumes: `bordersOn`, `setBorders` (Task 1).
- Produces:
  - In the Paint section, in both Squares and Soft brush modes, right after the mode row, a `label.field` holding `input[type=checkbox][data-borders]` and the text `Borders between textures`.
  - `checked` comes from `bordersOn(app.doc)`, and `change` runs `apply(setBorders(input.checked))`.

- [ ] **Step 1: Write the failing e2e test and switch the hard-edges test to the checkbox**
  - New test **`the Borders checkbox switches texture borders and undo brings them back`**:
    1. Press `b`. `[data-borders]` is checked.
    2. Click it. It is unchecked and `doc.ground.borders === false`.
    3. Run `app.undo()`. It is checked again, because the panel re-renders on history change.
    4. Click `[data-paint-mode="soft"]`. `[data-borders]` is still present.
  - In "painting by squares through the panel gives hard edges on the grid", replace the Task 3 setup line with a click on `[data-borders]` after pressing `b`.

- [ ] **Step 2: Run it to verify it fails**

  Run: `pkill -f "vite preview --mode test"; npx playwright test tests/e2e/tools.spec.ts --trace off`
  Expected: FAIL. `[data-borders]` is not found.

- [ ] **Step 3: Implement the checkbox and update README.md**

  Add to the end of the Paint row in the README's tool table: "**Borders between textures** (on by default) gives a ragged edge with a soft shadow where squares of different textures meet; the texture lower in the list goes on top. It shows in the Roll20 export too."

- [ ] **Step 4: Run the full suite**

  Run: `npx tsc --noEmit && npx vitest run && pkill -f "vite preview --mode test"; npx playwright test --trace off`
  Expected: typecheck clean, all unit tests pass, all e2e tests pass.

- [ ] **Step 5: Commit**: "Paint panel: Borders between textures checkbox"
