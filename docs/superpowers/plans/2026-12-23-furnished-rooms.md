# Furnished Rooms (0.4.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship box select, copy/cut/paste/duplicate, 25 furniture props and a furnished manor template as version 0.4.0.

**Architecture:** What a box holds, what a copy holds and where a paste lands are pure functions over `MapDoc` in `src/model/`, tested without a browser. `SelectTool` draws the box and drags; `App` holds the copy, so it outlives a map switch, and is the one place that keys, the Edit menu and the system's clipboard events all call. The furniture goes through the existing art pipeline, with OpenArt supplying the raw pictures.

**Tech Stack:** TypeScript, PixiJS 8, Vite, Vitest (node environment), Playwright 1.63, sharp, OpenArt (Nano Banana Pro) through its connector.

**Spec:** `docs/superpowers/specs/2026-12-23-furnished-rooms-design.md`

## Global Constraints

- Work on branch `furnished-rooms` (app) and `changelog-0.4.0` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No session model names anywhere else.
- **OpenArt:** 40 credits a picture (Nano Banana Pro, 1K). Stop and ask the owner before the total spent on this pack passes **2,000** credits. No Gemini calls unless the owner agrees (132 of 300 used).
- Props are 256 px per square; the new art adds at most 3 MB.
- Map format stays version 2, unchanged. No new dependencies.
- Undo: every paste, cut, duplicate and drag is one step. Nothing on a hidden or locked layer is ever selected, copied, changed or added to.
- Playwright: `--trace off`, one run at a time. App test build: `npx vite build --mode test`, preview on 4173.

## The furniture

Kind names, labels and footprints, used by every task. All have `group: 'Furniture'` and one version.

| Kind | Label | w×h | Kind | Label | w×h |
|---|---|---|---|---|---|
| `hearth` | Hearth | 2×1 | `desk` | Desk | 2×1 |
| `stove` | Cooking stove | 1×1 | `armchair` | Armchair | 1×1 |
| `kitchen-counter` | Kitchen counter | 2×1 | `throne` | Throne | 1×1 |
| `cauldron` | Cauldron | 1×1 | `banner` | Banner on a stand | 1×1 |
| `larder-shelf` | Larder shelf | 2×1 | `large-rug` | Large rug | 3×2 |
| `bar-counter` | Bar counter | 3×1 | `round-rug` | Round rug | 2×2 |
| `keg-rack` | Keg rack | 2×1 | `carpet-runner` | Carpet runner | 1×3 |
| `long-table` | Long table | 4×1 | `anvil` | Anvil | 1×1 |
| `round-table` | Round table | 2×2 | `forge` | Forge | 2×2 |
| `bench` | Bench | 2×1 | `workbench` | Workbench | 2×1 |
| `stool` | Stool | 1×1 | `weapon-rack` | Weapon rack | 2×1 |
| `double-bed` | Double bed | 2×2 | `market-stall` | Market stall | 3×2 |
| `wardrobe` | Wardrobe | 2×1 | | | |

`table`, `chair`, `bed`, `bookshelf` and `chest` also get `group: 'Furniture'`; their ids and pictures stay.

## Review Focus

1. Ctrl+C with a page's text selected, or with a text box or dialog in use, must copy the text and leave the map alone. (Task 4)
2. On a Mac one press may arrive as a key press, as a clipboard event, or as both; it must act exactly once. (Task 4)
3. Pasting near an edge or corner, and pasting a river whose ends lie outside the map: the copy stays whole and usable. (Task 3)
4. A selection that mixes things that can and can't be copied: the GM is told what was left out, and Cut never deletes what it didn't copy. (Tasks 3 and 4)
5. Changing the original after copying it (moving, deleting, undoing) must not change what is pasted, and pasting twice must give two separate copies. (Task 3)

---

### Task 1: Groups drag as one, lights included

**Files:**
- Modify: `src/editor/tools/selectTool.ts`
- Test: `tests/unit/editor/selectTool.test.ts`

**Interfaces:**
- Produces: dragging any selected object, wall or path moves every selected object, wall, path and light. With two or more things all move by one shared step: half squares, whole squares when a wall is included, free with Alt. One object alone still snaps its own centre to the half-square grid, as now.

- [ ] **Step 1: Write the failing tests.**

```ts
const crate = (id: string, x: number, y: number) => ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 });

test('a dragged group keeps its arrangement and brings its lights', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push(crate('a', 2.5, 2.5), crate('b', 3.1, 3.45));
  ctx.doc.lights.push({ id: 'l', pos: { x: 2.2, y: 2.9 }, radius: 4, color: '#ffffff', intensity: 1 });
  const t = new SelectTool(ctx);
  ctx.select(['a', 'b', 'l']);
  t.onPointerDown(ptr(2.5, 2.5)); t.onPointerMove(ptr(4.6, 3.4)); t.onPointerUp(ptr(4.6, 3.4));
  expect(ctx.doc.objects.map((o) => o.pos)).toEqual([{ x: 4.5, y: 3.5 }, { x: 5.1, y: 4.45 }]);
  expect(ctx.doc.lights[0].pos.x).toBeCloseTo(4.2); expect(ctx.doc.lights[0].pos.y).toBeCloseTo(3.9);
  ctx.history.undo();
  expect(ctx.doc.objects[1].pos).toEqual({ x: 3.1, y: 3.45 });
  expect(ctx.doc.lights[0].pos).toEqual({ x: 2.2, y: 2.9 });
});

test('a group with a wall moves by whole squares and stops where the wall does', async () => {
  const ctx = await fakeCtx(); // 10 x 10
  ctx.doc.walls.push({ id: 'w', points: [{ x: 6, y: 1 }, { x: 8, y: 1 }], kinds: ['wall'] });
  ctx.doc.objects.push(crate('a', 6.5, 2.5));
  const t = new SelectTool(ctx);
  ctx.select(['w', 'a']);
  t.onPointerDown(ptr(6.5, 2.5)); t.onPointerMove(ptr(12, 2.8)); t.onPointerUp(ptr(12, 2.8));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 8, y: 1 }, { x: 10, y: 1 }]);
  expect(ctx.doc.objects[0].pos).toEqual({ x: 8.5, y: 2.5 });
});
```

  Also: `cancel()` mid-drag puts a light back; an off-grid object dragged alone still lands on the half-square grid.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor/selectTool.test.ts` — Expected: the new tests FAIL (each object snaps by itself, the light stays).
- [ ] **Step 3: Implement.** `grab` also stores the selected lights' positions. `onPointerMove` works out one delta for the whole drag (`clampDelta` over the walls' points applies to all of it) and `commitPending` adds `updateLight` commands to the same batch.
- [ ] **Step 4: Run** the same command — Expected: PASS. If an older test expected separate snapping for a group, change it only where the spec's new rule says so, and record that.
- [ ] **Step 5: Commit** (`feat: a dragged group keeps its arrangement and brings its lights`).

### Task 2: Box select

**Files:**
- Create: `src/model/boxSelect.ts`, `src/model/deleteItems.ts`
- Modify: `src/editor/tools/selectTool.ts`, `src/editor/tools/tool.ts`, `src/render/mapRenderer.ts`, `src/app.ts`, `src/ui/propertiesPanel.ts`, `tests/unit/editor/fakeCtx.ts`
- Test: `tests/unit/model/boxSelect.test.ts`, `tests/unit/model/deleteItems.test.ts`, `tests/unit/editor/selectTool.test.ts`, `tests/e2e/boxSelect.spec.ts`

**Interfaces:**
- Produces:
  - `type Box = { x: number; y: number; w: number; h: number }`
  - `itemsInBox(doc: MapDoc, box: Box): string[]`: ids in the order objects, paths, walls, lights.
  - `deleteItems(doc: MapDoc, ids: string[]): Command | null`: the batch the Delete key builds today (roof change first), moved out of `SelectTool`.
  - `setPreviewRect(r, look?: 'paint' | 'select')`; `'select'` is a thin outline with a light fill, `'paint'` (default) stays as it is.

- [ ] **Step 1: Write the failing unit tests.**

```ts
test('a box takes objects and lights by their centre, walls and paths only whole', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.objects.push(crate('in', 3, 3), crate('edge', 5.9, 3), crate('out', 6.1, 3));
  doc.lights.push(light('l-in', 4, 4), light('l-out', 9, 9));
  doc.walls.push(wall('w-in', [2, 2], [5, 2]), wall('w-half', [2, 2], [9, 2]));
  doc.paths = [path('p-in', [2, 5], [5, 5]), path('p-half', [2, 5], [9, 5])];
  expect(itemsInBox(doc, { x: 1, y: 1, w: 5, h: 5 })).toEqual(['in', 'edge', 'p-in', 'w-in', 'l-in']);
});
test('a box inside a room takes the furniture and not the walls', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(4, 4, 11, 9).obj('table', 7, 7).light(8, 8, 4).doc;
  expect(itemsInBox(doc, { x: 4.2, y: 4.2, w: 7.6, h: 5.6 }).sort()).toEqual([doc.objects[0].id, doc.lights[0].id].sort());
});
```

  Also: hidden and locked layers give nothing; roofs and Scatter areas are never returned. `deleteItems`: one undo brings back a mixed selection of every kind, roof included, and it is null when nothing matches.
  In `selectTool.test.ts`: dragging from empty ground in any of the four directions selects what is inside; Shift adds to the earlier selection; Escape while dragging clears the preview and restores the selection from before the press; a press and release within 4 screen pixels only clears; `cancel()` clears the preview; undo history is untouched by all of it.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/editor` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the two model files, the box in `SelectTool` (started where today's code reaches `if (!e.shift) this.ctx.select([])`), and the preview look.
- [ ] **Step 4: The panel for mixed selections.** When the selection holds two or more kinds, `selectionSection()` shows `h2` "N things selected", a line such as "8 objects, 1 wall, 2 lights" (`[data-selection-summary]`; plural forms objects, walls, lights, paths, areas, roofs), and one Delete button using `deleteItems` on the whole selection. One kind alone keeps today's panel.
- [ ] **Step 5: Write `boxSelect.spec.ts`:** a real mouse drag on a furnished room selects the furniture; dragging one of them moves all; the summary text and its Delete work. Rebuild for test, then run `npx playwright test boxSelect selectDrag tools layerTargets layersPanel --trace off` — Expected: PASS. Look at the box in light and dark.
- [ ] **Step 6: Run** `npx vitest run` and `npx tsc --noEmit` — Expected: PASS. **Commit** (`feat: drag a box to select`).

### Task 3: What a copy holds and where it lands

**Files:**
- Create: `src/model/clipboard.ts`
- Test: `tests/unit/model/clipboard.test.ts`

**Interfaces:**
- Consumes: `clampDelta`, `clampPathPoint`, `pruneSelection`, `itemLayer`, `blockedReason`, the add commands, `batch`.
- Produces:

```ts
export interface Clip {
  /** The map it was copied from, to tell a paste on the same map. */
  from: MapDoc;
  objects: PlacedObject[]; walls: Wall[]; paths: MapPath[]; lights: Light[];
}
/** Deep copies of the open items among `ids`, and whether areas or roofs were left out. `clip` is null when nothing can be copied. */
export function copyItems(doc: MapDoc, ids: string[]): { clip: Clip | null; leftOut: boolean };
/** Ids of what a clip holds, in its source map. */
export function clipIds(clip: Clip): string[];
/** Commands that add a copy, or why not. `objectLayer` is where objects and paths go when their own layer can't be used. */
export type Paste = { command: Command; ids: string[] } | { notice: string };
export function pasteAt(doc: MapDoc, clip: Clip, at: Vec2, objectLayer: string, newId: () => string): Paste;
export function duplicateItems(doc: MapDoc, clip: Clip, newId: () => string): Paste;
```

Rules:
- **Where:** the middle of the clip's bounds goes to `at`, by a step of half squares (whole squares when it holds walls), so nothing changes its place within a grid square. Bounds are object and light centres and wall points. Paths don't count, because rivers run off the map on purpose, unless the clip holds only paths; path points then go through `clampPathPoint`, as in a drag.
- **Edges:** the step is limited to keep the bounds on the map, rounding inward to the same step where one fits. Bounds larger than the map give the notice "The copy is bigger than this map".
- **Duplicate:** the first of (1,1), (-1,-1), (1,-1), (-1,1), (1,0), (-1,0), (0,1), (0,-1) that keeps the bounds on the map; if none, the notice "There is no room for a copy on this map".
- **Layers:** on the same map each object and path keeps its layer when that layer still exists; otherwise `objectLayer`. If any layer it needs is hidden or locked, the notice is `blockedReason(layer)` and nothing is added.
- **Order:** copies go above everything else, in the order they had among themselves.
- Copied walls lose `room`. Every copy gets a new id.

- [ ] **Step 1: Write the failing tests.** One per rule above, and:

```ts
test('a copy is independent of the original and of other copies', () => {
  const doc = furnished(); // a table, two chairs, a wall with a door, a path, a light
  const before = structuredClone(doc.objects);
  const { clip } = copyItems(doc, allIds(doc));
  doc.objects[0].pos.x += 3; doc.walls[0].points[0].x += 1; doc.lights.length = 0;
  const a = run(doc, pasteAt(doc, clip!, { x: 12, y: 12 }, 'objects', ids())), b = run(doc, pasteAt(doc, clip!, { x: 12, y: 12 }, 'objects', ids()));
  expect(new Set([...a.ids, ...b.ids]).size).toBe(a.ids.length + b.ids.length);
  const pasted = a.ids.map((id) => doc.objects.find((o) => o.id === id)).filter((o) => !!o);
  const d = { x: pasted[0].pos.x - before[0].pos.x, y: pasted[0].pos.y - before[0].pos.y };
  pasted.forEach((o, i) => { expect(o.pos.x - before[i].pos.x).toBeCloseTo(d.x); expect(o.pos.y - before[i].pos.y).toBeCloseTo(d.y); });
});
test('a pasted map saves and reopens the same', () => { /* pasteAt on every kind, then loadProject(saveProject(doc)) equals doc */ });
```

  Also: turn, size, flip, version, wall look, door kinds, light and path settings all survive; undo of a paste restores the map exactly, including a missing `paths`; `leftOut` for a selection with an area or a roof, and `clip` null for only those; near each corner of the map; walls stay on whole squares; a river running from -1 to 25 on a 24-square map can be duplicated and pasted.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/clipboard.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement `src/model/clipboard.ts`.**
- [ ] **Step 4: Run** the same command and `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: copy and paste rules`).

### Task 4: Copy, cut, paste and duplicate in the app

**Files:**
- Modify: `src/app.ts`, `src/editor/shortcuts.ts`, `src/ui/topBar.ts`, `src/ui/projectActions.ts`, `README.md`
- Test: `tests/unit/editor/shortcuts.test.ts`, `tests/unit/ui/projectActions.test.ts`, `tests/e2e/clipboard.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: Task 2's `deleteItems`; everything from Task 3.
- Produces: `ShortcutAction` gains `'copy' | 'cut' | 'paste' | 'duplicate'` (mod + C, X, V, D). `App` gains `copySelection()`, `cutSelection()`, `pasteCopy()`, `duplicateSelection()`, `canCopy(): boolean`, `canPaste(): boolean`, `clearCopy()`.

Behaviour:
- `pasteCopy` aims at the last pointer position over the canvas; when the pointer has left the canvas or is off the map, at the middle of the view. The object layer comes from `useLayer('objects')`, asked for only when the clip needs it.
- Copy and Cut keep the current tool. Paste and Duplicate first call `commitPending()`, then switch to Select with the copy selected. With nothing to act on, all four do nothing and don't disturb a half-drawn wall. Duplicate leaves the stored copy alone.
- Notices: areas or roofs left out of a mixed copy, "Copied. Scatter areas and roofs can't be copied."; when nothing else was selected, "Scatter areas and roofs can't be copied". Cut deletes only `clipIds`.
- The copy is kept when the map is switched, and cleared by `projectActions` whenever the session is replaced or closed.
- **Keys and clipboard events.** The key press acts and is `preventDefault`ed. The window also listens for `copy`, `cut` and `paste` events, which is how a Mac's own Edit menu arrives, and does the same; `beforecopy`, `beforecut` and `beforepaste` are prevented when there is something to act on, so WebKit keeps those menu items enabled. An event for the same action within 100 ms of a key press that acted is ignored. Keys and events are left to the browser when the target is a text field, when text is selected on the page, when a dialog is open, or while the start screen shows.
- Edit menu, below Undo and Redo after a divider: Cut, Copy, Paste, Duplicate, with shortcut hints; disabled by `canCopy()` and `canPaste()`.

- [ ] **Step 1: Write the failing unit tests:** the four shortcuts on Mac and Windows, plain `c`/`x`/`d` still not shortcuts and `v` still Select; `projectActions` calls `clearCopy` on close, open and new, and not on a map switch.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor/shortcuts.test.ts tests/unit/ui` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Write `clipboard.spec.ts`** with real key presses:
  1. Copy a table and two chairs, move the pointer, paste: the copy is centred there, selected, the tool is Select, one undo removes it.
  2. Duplicate twice from the Edit menu: three sets, one square apart.
  3. Cut on one map, switch map, paste: it is there, and undo on each map works on its own.
  4. Copy with the map-rename box focused and its text selected, then paste into it: the text is doubled and the map is unchanged. The same with a dialog open.
  5. Dispatch `keydown` Ctrl+V and a `paste` event together: one copy. Dispatch only a `paste` event: one copy.
  6. A locked object layer: nothing is pasted and the notice shows. An area and a crate cut together: the crate goes, the area stays, the notice shows.
  7. Close the project and open a new one: Paste is disabled.
  8. A half-drawn wall survives Ctrl+C with nothing selected.
- [ ] **Step 5: Add the speed check** to `perf.spec.ts` in its style: on a 100×100 map with 500 objects, box-selecting all, pasting all, and one drag move of all. Limits enforced locally: select and paste each under 200 ms, a move adding under 16 ms to an idle frame. If a move is over, first look at `drawSelection`'s and the drag's per-id lookups.
- [ ] **Step 6: Run** `npx vitest run`, `npx tsc --noEmit`, rebuild for test, `npx playwright test clipboard ui maps mapSwitcher projects paths --trace off`, then `npx playwright test perf --workers=1 --trace off` — Expected: PASS.
- [ ] **Step 7: README:** the Select row and the keys list name box select and the four shortcuts. **Commit** (`feat: copy, cut, paste and duplicate`).

### Task 5: Three test pieces

**Files:**
- Modify: `tools/art/pieces.ts`, `tools/art/generate.ts`, `tools/art/README.md`
- Test: `tests/unit/art/plan.test.ts`; create `tests/unit/art/furnitureSet.ts`

**Interfaces:**
- Produces: `FURNITURE: Record<string, [w: number, h: number]>` (the table above); 25 entries in `PIECES`; `Piece.service?: 'openart'`, written to the manifest entry as `service`; the flag `npm run art -- --prompts a,b`, which prints `[{ stem, aspect, prompt }]` as JSON and makes no call.

- [ ] **Step 1: Write the failing test:** every kind in `FURNITURE` is in `PIECES` as a prop with that footprint, one version and `service: 'openart'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/art/plan.test.ts` — Expected: FAIL.
- [ ] **Step 3: Add the pieces and the flag.** Prompts follow the set's wording ("seen from directly overhead like a floor plan", "no sides visible") and the lessons in the existing ones. Fixed points:
  - Wood is the brown of `table` and `bookshelf`; iron is dark grey; cloth is muted wine red and gold, on a **green** key background for anything red, pink or purple.
  - Furniture that stands against a wall has its back along the top edge: hearth, stove, counters, shelf, keg rack, wardrobe, desk, throne, forge, workbench, weapon rack.
  - The hearth, stove and forge show glowing embers, with no light spilling past their edge. The banner is seen from above on its stand, cloth laid towards the viewer. Rugs are flat, fill their footprint and have a simple woven border, with no lettering.
- [ ] **Step 4: Ask where to save.** The owner was asked with this plan; use that project and folder. If they have not answered, ask before the first picture.
- [ ] **Step 5: Make `bar-counter`, `large-rug`, `armchair`** with `openart_generate_image` (`nano-banana-pro`, `text2image`, `1K`, the printed aspect and exact prompt, `autoEnhancePrompt: false`). Download each into `tools/art/out/raw/<stem>.<ext>`, then `npm run art -- --clean-only --only bar-counter,large-rug,armchair`. Expected: three cleaned files.
  - If the network refuses the download, stop and ask the owner to allow that host, or to use the Gemini budget.
  - Note the credits before and after with `openart_account_get`; log every picture made in the plan's ledger.
- [ ] **Step 6: Show the owner** one picture of the three beside the existing table, bed, chest and bookshelf on wood planks. **Wait for their yes.** Tasks 1 to 4 don't depend on it; if still waiting, everything before this is finished and pushed.
- [ ] **Step 7: Commit** the script changes and the test table (`art: furniture prompts`), but no pictures yet.

### Task 6: The rest of the furniture, in the Library

**Files:**
- Modify: `src/assets/starterArt.ts`, `src/editor/tools/selectTool.ts`, `src/model/clipboard.ts`, `src/assets/starter/manifest.json`; add 25 `.webp` files to `src/assets/starter/`
- Test: `tests/unit/art/starterFiles.test.ts`, `tests/unit/assets/starterArt.test.ts`, `tests/unit/model/buildingOutlines.test.ts`, `tests/unit/editor/selectTool.test.ts`, `tests/unit/model/clipboard.test.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Consumes: Task 5's pieces and the owner's yes.
- Produces: `starter:<kind>` for the table; `STARTER_RUGS: ReadonlySet<AssetId>` (`large-rug`, `round-rug`, `carpet-runner`), whose members are also in `STARTER_FLAT`; `rugZ(doc: MapDoc, layerId: string): number` in `src/model/rugs.ts`.

- [ ] **Step 1: Write the failing tests.**
  - Counts: starter ids 59 → 84; images `+ 25`; prop files and keyed entries 62 → 87; the furniture files total at most 3 MB; every `FURNITURE` kind has `{ w, h, group: 'Furniture' }`; the five moved kinds are in `Furniture`.
  - No furniture gives an outline in `objectOutlines`.
  - Library e2e: Starter chip `all - 9 - 19 - 30`; Furniture chip 30.
  - Rugs: placed on a layer with a table on it, a rug is below the table; a second rug is above the first and below the table; on an empty layer it is placed as usual; other layers don't matter. Pasting a table with its rug over existing furniture puts the rug below that furniture and the table above it.
- [ ] **Step 2: Run** `npx vitest run tests/unit` — Expected: FAIL.
- [ ] **Step 3: Paint the other 22** in batches by use (kitchen, hall, bedroom, rugs, workshop), looking at each batch before the next. Redo a picture drawn from the side, off the set's colours, badly cut out, or not recognisable at 70 px per square; at most three tries each. Check the total before each batch against the 2,000 limit. If a piece has no good picture after three tries, tell the owner rather than ship it.
- [ ] **Step 4: Install the art:** copy the 25 files and the manifest. `git diff --stat` shows only new `.webp` files and `manifest.json`, whose older entries are unchanged.
- [ ] **Step 5: Implement** the props, groups and rugs. `rugZ`: with no other object on the layer that isn't a rug, one above the highest `z`; else halfway between the highest rug that is below all of them and the lowest of them, or one below the lowest when there is no such rug.
- [ ] **Step 6: Run** `npx vitest run`, `npx tsc --noEmit`, rebuild for test, `npx playwright test library buildings starterArt shadows versions --trace off` — Expected: PASS. Send the owner the furniture sheet; don't wait.
- [ ] **Step 7: Commit** (`feat: 25 pieces of furniture`).

### Task 7: Ashdown Manor

**Files:**
- Create: `src/templates/maps/ashdownManor.ts`, `src/assets/templates/ashdown-manor.webp`
- Modify: `src/templates/templates.ts` (added last)
- Test: `tests/unit/templates/templates.test.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Produces: `ashdownManor: MapTemplate`, id `ashdown-manor`, name "Ashdown Manor", blurb "A furnished manor: great hall, kitchen, study, bedrooms and a forge in the yard.", 30×22.

- [ ] **Step 1: Write the failing tests.** Add the id to `IDS`, and test that: at least 20 of the 25 kinds are used; there is a throne, a long table, a double bed, a stove and a forge; no roofs; at least 7 doors, 6 windows and 5 lights; every room can be reached from the throne with `reaches`; no two solid (not rug) objects have centres closer than 0.6 squares. E2e: 12 cards, 11 pictures, "eleven templates".
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates` — Expected: FAIL.
- [ ] **Step 3: Build the map** as the spec describes: great hall (runner, throne, banners, long table, benches, hearth), kitchen with larder, study, two bedrooms, servants' room, and the forge, anvil and weapon rack under the open sky in the yard. Rugs first, then furniture.
- [ ] **Step 4: Make its picture** with `node tools/templates/thumbs.mjs --full <scratch folder>`. Look at it full size and fix what looks wrong. Commit only `ashdown-manor.webp`; the other pictures must look unchanged.
- [ ] **Step 5: Run** `npx vitest run`, then `npx playwright test templates --trace off` — Expected: PASS. Look at the New map window with twelve cards in light and dark.
- [ ] **Step 6: Commit** (`feat: Ashdown Manor template`).

### Task 8: Release 0.4.0

**Files:**
- Modify (app): `README.md` (prop counts, the Furniture group), `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry only)
- Create (site, branch `changelog-0.4.0`): `content/changelog/0.4.0.md`, `public/img/changelog-manor.webp`

- [ ] **Step 1: Set the version** to 0.4.0 and update the README. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 2: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, `npx playwright test --trace off` (perf alone with one worker) — Expected: all pass. Commit and push; CI must be green.
- [ ] **Step 3: Whole-branch review** as the chosen execution method says, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 4: Write the change log page** in the form of `0.3.0.md`, with a picture of the manor and the note that 0.3 and older don't show the new furniture. Run the site's unit tests, type check and e2e — Expected: pass. Push.
- [ ] **Step 5: Write for the owner** the plain-text release description and the Discord tester note. The note asks a tester with a **Mac** to try copy, cut and paste with the keys and from the Mac's own Edit menu.
- [ ] **Step 6: Ask the owner** to approve merging `furnished-rooms` to the app's main, and `changelog-0.4.0` to the site's main once 0.4.0 is out.
- [ ] **Step 7: Only when main says 0.4.0,** tell the owner "publish now". (0.3.0 was first published before its merge and had to be redone.)
- [ ] **Step 8: After they publish:** check that the tag points at the merged commit, watch the build, check `latest.json` for Windows and Mac entries and notes, merge the change log page, and look at the live page.
