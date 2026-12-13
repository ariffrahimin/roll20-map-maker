# Square Painting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an RPG Maker-style "Squares" mode to the Paint tool (pencil, rectangle, fill), next to the existing soft brush.

**Architecture:** Squares are written into the existing ground splat mask: painting a square sets its 16 × 16 block of mask points to 100% of one ground slot. Pure helpers in a new `src/model/squares.ts` do the geometry and mask writes; `BrushTool` gains a mode and delegates to them, recording one `paintGround` command per action exactly as the soft brush does; the properties panel gets the mode and shape switches. No file format, autosave or export change.

**Tech Stack:** TypeScript, PixiJS 8, Vitest, Playwright (existing project).

**Spec:** `docs/superpowers/specs/2026-12-13-square-painting-design.md`

## Global Constraints

- The Paint tool's panel shows a mode switch **Squares | Soft brush**; Squares is the default.
- Square shapes: **Pencil** (size 1, 2 or 3; N×N block with its top-left at the square under the pointer; Shift-click draws a straight line from the last square painted), **Rectangle** (drag a box, fills on release, outline preview while dragging), **Fill** (4-connected squares with the same texture, stopping at the map edge or a different texture; walls don't stop it).
- A painted square = its whole mask block set to 255 in the chosen slot and 0 in all others. Weights of each mask point sum to 255.
- The texture is the selected ground slot (`BrushTool.slot`), as for the soft brush.
- One pencil stroke, rectangle or fill = one undo step.
- Soft brush behaviour and settings unchanged.
- No map file format, autosave or export change. No new keyboard shortcuts.
- Clicks outside the map paint nothing; shapes that extend past the edge are clipped to the map.
- The existing speed check (move adds < 16 ms over an idle frame on 50 × 50) must still pass.
- UI copy, exactly: mode buttons `Squares`, `Soft brush`; shape buttons `Pencil`, `Rectangle`, `Fill`; size buttons `1`, `2`, `3` under the label `Size (squares)`.

## Review Focus

1. **Clicking or dragging partly or fully outside the map** (pencil size 3 at the right edge, a rectangle dragged from outside, Fill clicked in the margin): only in-map squares change, nothing throws. → tests in Tasks 1 and 2.
2. **Fill over a whole 100 × 100 map of one texture**: completes (no recursion depth failure) and is one undo step. → test in Task 1.
3. **Painting squares that already have that texture** (pencil over solid water with water, Fill with the same texture): no undo step is recorded and the map doesn't become "unsaved". → test in Task 2.
4. **Undo or Escape in the middle of a rectangle drag**: the rectangle and its outline are dropped, nothing is recorded, and that undo does not also undo the step before. → test in Task 2.
5. **Fill on ground the soft brush blended**: "same texture" means the slot with the most weight in the square (ties → lowest slot number); the filled squares become solid. → test in Task 1.

---

## File Structure

- Create `src/model/squares.ts` — square geometry and mask writes (pure, no rendering).
- Modify `src/editor/tools/brushTool.ts` — `mode`, `shape`, `squareSize`; square painting paths.
- Modify `src/editor/tools/tool.ts` — `ToolContext.setPreviewRect`.
- Modify `src/app.ts`, `src/render/mapRenderer.ts` — implement the rectangle preview.
- Modify `src/ui/propertiesPanel.ts` — mode / shape / size switches.
- Modify `README.md` — Paint tool row.
- Tests: `tests/unit/model/squares.test.ts` (new), `tests/unit/editor/brushTool.test.ts`, `tests/unit/editor/fakeCtx.ts`, `tests/e2e/tools.spec.ts`, `tests/e2e/perf.spec.ts`.

---

### Task 1: Square model helpers

**Files:**
- Create: `src/model/squares.ts`
- Test: `tests/unit/model/squares.test.ts`

**Interfaces:**
- Consumes: `MapDoc`, `MASK_PX_PER_SQUARE`, `GROUND_SLOTS` (`src/model/types.ts`); `maskSize`, `getWeight`, `GroundRect` (`src/model/mapDoc.ts`).
- Produces:
  - `type Square = { x: number; y: number }` (integer grid square; `x` = column).
  - `squareAt(p: Vec2): Square` — `Math.floor` of both coordinates.
  - `inMap(doc: MapDoc, s: Square): boolean`.
  - `blockSquares(s: Square, size: number): Square[]` — the size×size block with top-left `s`, row by row.
  - `rectSquares(a: Square, b: Square): Square[]` — every square of the inclusive box spanned by `a` and `b` (any corner order).
  - `lineSquares(a: Square, b: Square): Square[]` — Bresenham line, inclusive of both ends, starting at `a`.
  - `dominantSlot(doc: MapDoc, s: Square): number` — slot with the largest summed weight over the square's mask block; ties → lowest slot.
  - `floodSquares(doc: MapDoc, start: Square): Square[]` — 4-connected squares with `dominantSlot` equal to start's; `[]` if `start` is outside the map. Iterative (explicit stack/queue), never recursive.
  - `fillSquares(doc: MapDoc, squares: Square[], slot: number): GroundRect | null` — sets each in-map square's mask block to 255 in `slot`, 0 elsewhere; skips out-of-map squares; returns the mask-space bounding rect of the squares written, or `null` if none were in the map.

- [ ] **Step 1: Write the failing tests** in `tests/unit/model/squares.test.ts`:

```ts
test('fillSquares makes each square solid in the slot and returns its mask rect', () => {
  const d = createMap({ width: 4, height: 3 });           // all slot 0 (grass)
  const r = fillSquares(d, [{ x: 1, y: 1 }], 2);
  expect(r).toEqual({ mx: 16, my: 16, w: 16, h: 16 });
  expect(getWeight(d, 2, 16, 16)).toBe(255);
  expect(getWeight(d, 2, 31, 31)).toBe(255);
  expect(getWeight(d, 0, 31, 31)).toBe(0);
  expect(getWeight(d, 2, 32, 16)).toBe(0);                 // the next square is untouched
  expect(getWeight(d, 0, 15, 16)).toBe(255);
});

test('fillSquares skips squares outside the map and returns null when none are inside', () => {
  const d = createMap({ width: 4, height: 3 });
  expect(fillSquares(d, [{ x: -1, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }], 1)).toBeNull();
  expect(fillSquares(d, blockSquares({ x: 3, y: 2 }, 3), 1)).toEqual({ mx: 48, my: 32, w: 16, h: 16 });
});

test('blockSquares, rectSquares and lineSquares', () => {
  expect(blockSquares({ x: 2, y: 5 }, 2)).toEqual([{ x: 2, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 6 }, { x: 3, y: 6 }]);
  expect(rectSquares({ x: 3, y: 2 }, { x: 2, y: 3 })).toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }]);
  expect(lineSquares({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 1 }]);
  expect(lineSquares({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([{ x: 2, y: 2 }]);
  expect(squareAt({ x: 2.99, y: 0.01 })).toEqual({ x: 2, y: 0 });
});

test('floodSquares stops at a different texture and the map edge', () => {
  const d = createMap({ width: 5, height: 3 });
  fillSquares(d, rectSquares({ x: 2, y: 0 }, { x: 2, y: 2 }), 1);   // a column of slot 1 splits the map
  const left = floodSquares(d, { x: 0, y: 1 });
  expect(left).toHaveLength(6);
  expect(left.every((s) => s.x < 2)).toBe(true);
  expect(floodSquares(d, { x: -1, y: 0 })).toEqual([]);
});

test('dominantSlot picks the slot with the most weight in a blended square', () => {
  const d = createMap({ width: 2, height: 1 });
  for (let my = 0; my < 16; my++) for (let mx = 0; mx < 16; mx++) {
    setWeights(d, mx, my, mx < 10 ? [0, 0, 255, 0, 0, 0, 0, 0] : [255, 0, 0, 0, 0, 0, 0, 0]);
  }
  expect(dominantSlot(d, { x: 0, y: 0 })).toBe(2);
  expect(floodSquares(d, { x: 0, y: 0 })).toEqual([{ x: 0, y: 0 }]);
});

test('flood fill covers a whole 100 x 100 map', () => {
  const d = createMap({ width: 100, height: 100 });
  expect(floodSquares(d, { x: 50, y: 50 })).toHaveLength(10000);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model/squares.test.ts`. Expected: FAIL (module `src/model/squares` not found).
- [ ] **Step 3: Implement** the Interfaces functions in `src/model/squares.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/unit/model/squares.test.ts`. Expected: 6 passed.
- [ ] **Step 5: Commit** `git add src/model/squares.ts tests/unit/model/squares.test.ts && git commit -m "Add square painting helpers"`.

---

### Task 2: Squares mode in the Paint tool

**Files:**
- Modify: `src/editor/tools/brushTool.ts`, `src/editor/tools/tool.ts`, `src/app.ts`, `src/render/mapRenderer.ts`
- Test: `tests/unit/editor/brushTool.test.ts`, `tests/unit/editor/fakeCtx.ts`, `tests/e2e/tools.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: Task 1's `squareAt`, `inMap`, `blockSquares`, `rectSquares`, `lineSquares`, `floodSquares`, `fillSquares`, `Square`; existing `paintGround`, `readGroundRect`.
- Produces:
  - `export type PaintMode = 'squares' | 'soft'`, `export type SquareShape = 'pencil' | 'rect' | 'fill'` in `brushTool.ts`.
  - `BrushTool.mode: PaintMode = 'squares'`, `BrushTool.shape: SquareShape = 'pencil'`, `BrushTool.squareSize: 1 | 2 | 3 = 1`.
  - `ToolContext.setPreviewRect(r: { x: number; y: number; w: number; h: number } | null): void` — grid units; `App` forwards to `MapRenderer.setPreviewRect`, which draws a 2 px `pixelLine` outline (colour `0x4da3ff`) on its own `Graphics` added just below the grid layer.
- Behaviour rules not fixed by the spec (decided here):
  - Every square action uses the same record-and-commit path as the soft stroke (copy weights on pointer-down, grow mask bounds, one `paintGround` on commit). If the committed `before` and `after` patches are byte-identical, nothing is recorded.
  - Pencil: pointer-down paints `blockSquares(squareAt(p), squareSize)`; pointer-move paints the blocks along `lineSquares` from the previous pointer square to the new one (no gaps on fast drags). The last pencil square (top-left of the last block) is kept across strokes; Shift + pointer-down with a remembered last square paints the line from it instead of a single block. It is forgotten when the map changes: store the `MapDoc` it belongs to and ignore it when `ctx.doc` is a different object.
  - Rectangle: pointer-down remembers the start square and shows the preview; pointer-move updates it (clipped to the map); pointer-up fills `rectSquares(start, end)` and clears the preview. Escape (`onKey`) and `cancel()` drop it. `commitPending()` during a rectangle drag drops it and returns `true` (so App.undo stops there, as for walls); otherwise it commits as today and returns `false`.
  - Fill: pointer-down fills `floodSquares(doc, squareAt(p))` and commits immediately.
  - Only `button === 0` paints, as today.

- [ ] **Step 1: Write the failing tests.** In `fakeCtx.ts` add `previewRect: null as {x:number;y:number;w:number;h:number} | null` to `calls` and `setPreviewRect: (r) => void (calls.previewRect = r)`. Set `t.mode = 'soft'` in each existing soft-brush test in `brushTool.test.ts`. Add:

```ts
test('the Paint tool starts in Squares mode with the pencil at size 1', async () => {
  const t = new BrushTool(await fakeCtx());
  expect([t.mode, t.shape, t.squareSize]).toEqual(['squares', 'pencil', 1]);
});

test('pencil paints whole squares, one undo step per stroke', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 3;
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(5.9, 2.1));                  // fast drag: squares 3 and 4 must not be skipped
  t.onPointerUp(ptr(5.9, 2.1));
  for (const x of [2, 3, 4, 5]) expect(getWeight(ctx.doc, 3, x * 16 + 8, 2 * 16 + 8)).toBe(255);
  expect(getWeight(ctx.doc, 3, 6 * 16 + 8, 40)).toBe(0);
  expect(getWeight(ctx.doc, 3, 2 * 16, 2 * 16)).toBe(255);   // square corners are solid too: hard edges
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
  expect(getWeight(ctx.doc, 3, 40, 40)).toBe(0);
});

test('pencil size 3 at the map edge paints only the squares inside the map', async () => {
  const ctx = await fakeCtx();                     // 10 x 10
  const t = new BrushTool(ctx);
  t.slot = 1; t.squareSize = 3;
  t.onPointerDown(ptr(9.5, 9.5));
  t.onPointerUp(ptr(9.5, 9.5));
  expect(getWeight(ctx.doc, 1, 9 * 16 + 8, 9 * 16 + 8)).toBe(255);
  expect(ctx.history.canUndo()).toBe(true);
  t.onPointerDown(ptr(-3, 4));                     // in the margin
  t.onPointerUp(ptr(-3, 4));
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);       // the margin click recorded nothing
});

test('shift-click draws a straight line of squares from the last square painted', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 1;
  t.onPointerDown(ptr(1.5, 1.5)); t.onPointerUp(ptr(1.5, 1.5));
  t.onPointerDown(ptr(4.5, 1.5, { shift: true })); t.onPointerUp(ptr(4.5, 1.5, { shift: true }));
  for (const x of [1, 2, 3, 4]) expect(getWeight(ctx.doc, 1, x * 16 + 8, 24)).toBe(255);
});

test('rectangle shows a preview while dragging and fills on release', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 2; t.shape = 'rect';
  t.onPointerDown(ptr(1.2, 1.2));
  t.onPointerMove(ptr(3.7, 2.4));
  expect(ctx.calls.previewRect).toEqual({ x: 1, y: 1, w: 3, h: 2 });
  expect(getWeight(ctx.doc, 2, 24, 24)).toBe(0);  // nothing painted until release
  t.onPointerUp(ptr(3.7, 2.4));
  expect(ctx.calls.previewRect).toBeNull();
  for (const [x, y] of [[1, 1], [3, 1], [1, 2], [3, 2]]) expect(getWeight(ctx.doc, 2, x * 16 + 8, y * 16 + 8)).toBe(255);
  expect(getWeight(ctx.doc, 2, 4 * 16 + 8, 24)).toBe(0);
});

test('Escape or undo during a rectangle drag drops it without recording anything', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 2; t.shape = 'rect';
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(3, 3));
  expect(t.onKey!(key('Escape'))).toBe(true);
  expect(ctx.calls.previewRect).toBeNull();
  t.onPointerUp(ptr(3, 3));
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(1, 1)); t.onPointerMove(ptr(3, 3));
  expect(t.commitPending()).toBe(true);
  expect(ctx.history.canUndo()).toBe(false);
});

test('fill changes the connected area of the same texture in one step', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 1; t.shape = 'fill';
  t.onPointerDown(ptr(4.5, 4.5)); t.onPointerUp(ptr(4.5, 4.5));
  expect(getWeight(ctx.doc, 1, 8, 8)).toBe(255);
  expect(getWeight(ctx.doc, 1, 159 - 8, 159 - 8)).toBe(255);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('painting squares that already have the texture records no undo step', async () => {
  const ctx = await fakeCtx();
  const t = new BrushTool(ctx);
  t.slot = 0;                                      // the map is already all slot 0
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  t.shape = 'fill';
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.history.dirty).toBe(false);
});
```

  (Import `key` from `./fakeCtx` alongside `ptr`.) In `tests/e2e/tools.spec.ts` "drag-painting water…" and the painting test of `tests/e2e/perf.spec.ts`, add `mode: 'soft'` to the brush settings so they keep testing the soft brush.

- [ ] **Step 2: Run** `npx vitest run tests/unit/editor/brushTool.test.ts`. Expected: the 8 new tests FAIL (unknown `mode`/`shape`/`squareSize`, no square painting); the existing soft tests pass.
- [ ] **Step 3: Implement** in the files listed, following the Interfaces and behaviour rules. Keep the soft-brush code path unchanged; share the record/commit code between both modes.
- [ ] **Step 4: Run** `npx vitest run` then `npm run typecheck`. Expected: all unit tests pass; no type errors.
- [ ] **Step 5: Run** `npx playwright test --trace off tools perf`. Expected: all pass (perf added time < 16 ms).
- [ ] **Step 6: Commit** `git add -A src tests && git commit -m "Paint tool: Squares mode with pencil, rectangle and fill"`.

---

### Task 3: Panel switches, browser test and README

**Files:**
- Modify: `src/ui/propertiesPanel.ts`, `README.md`
- Test: `tests/e2e/tools.spec.ts`

**Interfaces:**
- Consumes: Task 2's `BrushTool.mode`, `.shape`, `.squareSize`, `PaintMode`, `SquareShape`.
- Produces: in the Paint section of the properties panel, three `div.segmented` button rows (the same markup as the wall-kind switch):
  - mode: buttons with `data-paint-mode="squares"` / `"soft"`, text `Squares` / `Soft brush`;
  - shown only in Squares mode: shape buttons `data-square-shape="pencil" | "rect" | "fill"`, text `Pencil` / `Rectangle` / `Fill`;
  - shown only for Pencil: a field labelled `Size (squares)` with buttons `data-square-size="1" | "2" | "3"`;
  - Soft brush mode shows the existing Size / Strength / Hardness sliders and nothing else new.
  The active button of each row has class `active`. Clicking sets the property and re-renders the panel. The existing "Painting: … (slot N)" line stays in both modes.

- [ ] **Step 1: Write the failing browser test** in `tests/e2e/tools.spec.ts`:

```ts
test('painting by squares through the panel gives hard edges on the grid', async ({ page }) => {
  await openApp(page);
  await resetView(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.ground.slots[1] = 'starter:water';
    app.renderer.refresh();
    app.tools.brush.slot = 1;
  });
  await page.keyboard.press('b');
  await expect(page.locator('[data-paint-mode="squares"]')).toHaveClass(/active/);
  await expect(page.locator('[data-paint-mode="soft"]')).toHaveText('Soft brush');
  await page.click('[data-square-shape="rect"]');
  await expect(page.locator('[data-square-size="1"]')).toHaveCount(0);   // size is pencil-only
  const a = await screenOf(page, 3.5, 3.5), b = await screenOf(page, 6.5, 5.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  const inside = await pixelAtGrid(page, 6.9, 4.5), outside = await pixelAtGrid(page, 7.1, 4.5);
  expect(inside.b).toBeGreaterThan(inside.r);      // water up to the square's edge
  expect(outside.g).toBeGreaterThan(outside.b);    // grass right after it
  await page.click('[data-paint-mode="soft"]');
  await expect(page.locator('[data-square-shape="pencil"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.tools.brush.mode)).toBe('soft');
});
```

- [ ] **Step 2: Run** `npx playwright test --trace off tools -g "squares through the panel"`. Expected: FAIL (no `[data-paint-mode]` buttons).
- [ ] **Step 3: Implement** the panel rows in `src/ui/propertiesPanel.ts` per Interfaces.
- [ ] **Step 4: Run** `npm run test:e2e`. Expected: all pass.
- [ ] **Step 5: Update `README.md`**: the Paint row of the tools table becomes: `| Paint | B | Paint the ground. Pick a ground slot on the left, then a texture for it. **Squares** (the default) paints whole grid squares like RPG Maker: **Pencil** (size 1–3, Shift-click for a straight line), **Rectangle** (drag a box) or **Fill** (click an area of one texture). **Soft brush** paints with soft, blended edges |`.
- [ ] **Step 6: Run** `npm run typecheck && npx vitest run`. Expected: clean, all pass.
- [ ] **Step 7: Commit** `git add -A src tests README.md && git commit -m "Paint panel: Squares / Soft brush switch, square shapes and sizes"` and push the branch: `git push -u origin square-painting`.
