# Buildings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Roofs over rooms on a hideable Roofs layer, painted buildings to place (with Roll20 outlines), and a Battlements wall style.

**Architecture:** Each room square stores a roof material in `RoomState.roofs`; touching squares of one material form a roof group. A pure geometry module turns a group into textured triangles (a hip roof: the straight skeleton of a grid-aligned outline, computed with the chessboard-distance rule below) plus ridge lines; a `RoofLayer` draws them inside the new `roofs` layer of the `LayerStack`. Buildings are starter props with outlines that the .uvtt export writes as walls.

**Tech Stack:** Tauri 2, TypeScript, PixiJS 8.23, Vite, Vitest (node), Playwright (production build on port 4173).

**Spec:** `docs/superpowers/specs/2026-12-19-buildings-design.md`

## Global Constraints

- Roof choices, in this order and with these labels: None, Thatch, Slate, Wood shingles, Flat stone. Default None.
- Materials and codes: `thatch` 1, `slate` 2, `wood` 3, `flat` 4; 0 = no roof. Texture ids `starter:roof-thatch`, `starter:roof-slate`, `starter:roof-wood`, `starter:roof-flat`.
- Overhang: a quarter of a square (`ROOF_OVERHANG = 0.25`). Shadow falls down and to the right.
- The Roofs layer: id `roofs`, kind `roofs`, name `Roofs`, exactly one per map, at the top by default; hide, lock, move, rename allowed; not deletable, no second one.
- Export hint copy, exactly: "Roofs are shown. Hide the Roofs layer to export the inside."
- Notices, exactly: "Roofs is hidden" (room made, roof recorded) and "Roofs is locked" (room change refused).
- Building pieces (id `starter:<name>`, label, footprint w×h squares): cottage Cottage 4×6; house House 6×8; tavern Tavern 8×12; barn Barn 6×10; windmill Windmill 4×4; windmill-sails Windmill sails 10×10; round-tower Round tower 6×6; square-tower Square tower 6×6; gatehouse Gatehouse 8×6. Library group `Buildings`.
- Outlines: rectangle for cottage, house, tavern, barn, square tower; octagon for windmill and round tower; gatehouse = two rectangles with a 2-square passage between them running through the 6-square depth; sails have none.
- Wall style `battlement`, label "Battlements", offered after Wood and before Plain.
- File format stays version 2. `rooms/roofs.bin` is optional; a map without a Roofs layer gets one added at the top on open.
- Gemini: 65 of 100 calls used. The art script refuses to pass 100; never pass `--allow-over`.
- Building images at 128 px per square; roof textures 1536 × 1536 seamless like the ground textures.
- No Pixi filters (WebKit on macOS 11); soft shadows are pre-blurred in JS as in `src/render/propShadows.ts`.
- Roofs are recomputed only when rooms change, never per frame.
- Commit identity and message trailers as in earlier plans; work on branch `buildings`.

## Review Focus

1. **A ring of rooms around an unroofed courtyard, or a U shape** → the roof slopes both ways and nothing covers the courtyard. Pinned in Task 3 (`a ring around a courtyard slopes into it`).
2. **Undo and redo across making a roofed room, erasing part of it and changing its material** → the roof matches the rooms after every step. Pinned in Task 5 (`roofs follow undo and redo`).
3. **An older v2 map (no Roofs layer, no roofs file) and a damaged roofs file** → the Roofs layer is added on top and nothing else changes; a wrong-length or out-of-range roofs file reports "The rooms in this file are damaged." Pinned in Tasks 1 and 2.
4. **A building rotated, flipped and scaled** → its exported outline lies on the drawn image. Pinned in Task 6 (`outlines follow rotation, flip and scale`).
5. **Drawing a roofed room while Roofs is hidden or locked** → hidden: made, roof recorded, "Roofs is hidden"; locked: refused with "Roofs is locked" when the change would alter any roof. Pinned in Task 5.

---

### Task 1: Roof materials in the rooms data

**Files:**
- Modify: `src/model/types.ts`, `src/model/rooms.ts`, `src/model/commands.ts`, `src/project/projectFile.ts`
- Create: `src/model/roofs.ts`
- Test: `tests/unit/model/roofs.test.ts`, `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Produces:
  - `RoomState.roofs?: Uint8Array` (width×height, row-major, codes above; nonzero only where `ids` is nonzero; absent when all zero).
  - `type RoofMaterial = 'thatch' | 'slate' | 'wood' | 'flat'`; `ROOF_MATERIALS: readonly RoofMaterial[]` in that order; `ROOF_LABELS: Record<RoofMaterial, string>`; `roofCode(m: RoofMaterial | null): number`; `roofMaterial(code: number): RoofMaterial | null` (in `src/model/roofs.ts`).
  - `planRoomChange(doc, squares, mode, roof: RoofMaterial | null = null)`: `add` sets every covered square's code to `roofCode(roof)`; `erase` sets them to 0.
  - `interface RoofGroup { id: string; material: RoofMaterial; squares: number[] }`; `roofGroups(doc: MapDoc): RoofGroup[]` (4-connected squares of one material; `id` is `roof:<smallest square index>`; ordered by id).
  - `ROOF_OVERHANG = 0.25` (here, so Task 3 imports it).
  - `roofGroupById(doc, id): RoofGroup | null`; `roofAt(doc, p: Vec2): RoofGroup | null` (the group whose squares, grown by `ROOF_OVERHANG` in chessboard distance, contain `p`).
  - `setRoofMaterial(doc: MapDoc, groupId: string, material: RoofMaterial | null): Command | null` (in `commands.ts`; built on `setRooms(next, doc.walls)`; null when the group doesn't exist; label "Change roof" or "Remove roof").

- [ ] **Step 1: Write the failing tests** in `tests/unit/model/roofs.test.ts`:
  - `making a room with a roof records it on every square`: a 3×2 box with `'slate'` → those 6 codes are 2, others 0.
  - `a room with no roof leaves no roofs data`: `doc.rooms.roofs` is `undefined`.
  - `None over a roofed room clears those squares`; `erasing clears roofs`; when every square ends at 0, `roofs` is `undefined`.
  - `touching squares of one material make one group, different materials two`: a thatch 2×2 beside a slate 2×2 → 2 groups; two thatch boxes joined by an unroofed corridor → 2 groups.
  - `roofAt covers the overhang`: a group at squares (2..3, 2..3) is hit at (1.8, 2.5) and missed at (1.7, 2.5).
  - `setRoofMaterial changes the whole group and undoes`.
  - In `projectFile.test.ts`: `roofs survive save and open`; `a roofs file of the wrong length or with a value above 4, or a roof outside any room, is damaged` → "The rooms in this file are damaged."; `a map without a roofs file opens with no roofs`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/roofs.test.ts tests/unit/project/projectFile.test.ts` — Expected: FAIL (module missing / roofs undefined).
- [ ] **Step 3: Implement** the interfaces above. Save writes `rooms/roofs.bin` only when `rooms.roofs` exists; load validates length, range 0–4 and the "only inside rooms" rule.
- [ ] **Step 4: Run** the same command — Expected: PASS. Then `npx vitest run` — Expected: all pass.
- [ ] **Step 5: Commit** `feat: rooms remember a roof material per square`.

### Task 2: The Roofs layer

**Files:**
- Modify: `src/model/types.ts`, `src/model/layers.ts`, `src/model/layerCommands.ts`, `src/model/selection.ts`, `src/project/projectFile.ts`, `src/editor/layerTargets.ts`, `src/app.ts`, `src/ui/layersPanel.ts`, `src/ui/icons.ts`, `src/render/layerStack.ts`
- Test: `tests/unit/model/layers.test.ts`, `tests/unit/model/layerCommands.test.ts`, `tests/unit/project/projectFile.test.ts`, `tests/e2e/layersPanel.spec.ts`; update layer-list expectations in `tests/unit/editor/layerTargets.test.ts`, `tests/e2e/layerTargets.spec.ts` and the files listed by `grep -rn "'lights', 'walls'\]\|'walls', 'lights'" tests`

**Interfaces:**
- Consumes: `roofGroups`, `roofGroupById` (Task 1).
- Produces:
  - `LayerKind` gains `'roofs'`; `interface RoofsLayer extends LayerBase { kind: 'roofs' }`; `roofsLayer(doc): RoofsLayer`.
  - `defaultLayers` ends with `{ id: 'roofs', kind: 'roofs', name: 'Roofs' }` after walls.
  - `layerOfItem(doc, id)` returns the Roofs layer for an existing roof group id; `pruneSelection` keeps a roof id only while the Roofs layer is open and the group exists.
  - `layerSummary` for roofs: "1 roof" / "N roofs" / "Empty"; hidden: "Hidden · left out of export".
  - `LayerStack` view `{ kind: 'roofs'; holder: Container }` holding a `RoofLayer` placeholder (Task 4 fills it).
  - `App`'s `itemExists` (the moved-onto-closed-layer prune) also knows roof ids.

- [ ] **Step 1: Write the failing tests:**
  - `layers.test.ts`: `a new map has the Roofs layer on top` (ids `['base','objects','lights','walls','roofs']`); `the roofs summary counts groups`.
  - `layerCommands.test.ts`: `the Roofs layer can't be deleted or doubled` (throws "The Roofs layer can't be deleted" and "A map has one roofs layer"); it can be moved, hidden and locked.
  - `projectFile.test.ts`: `a v2 map without a Roofs layer gets one on top`; `two Roofs layers are damaged`.
  - `layersPanel.spec.ts`: `the Roofs row sits on top and has no Delete` (rows `['roofs','walls','lights','objects','base']`, the ⋯ menu's Delete disabled).
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/project` and `npx playwright test tests/e2e/layersPanel.spec.ts --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The roofs icon is a simple pitched-roof outline in the style of `icons.ts`. In `layerTargets.resolveTarget`, `'roofs'` resolves to the Roofs layer like walls and lights. Update existing layer-list expectations to include `roofs` at the end (ledger the list of files changed).
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, and the full e2e in the background — Expected: all pass.
- [ ] **Step 5: Commit** `feat: a Roofs layer on every map`.

### Task 3: Roof geometry

**Files:**
- Create: `src/model/roofGeometry.ts`
- Test: `tests/unit/model/roofGeometry.test.ts`

**Interfaces:**
- Consumes: `RoofGroup` (Task 1).
- Consumes also: `ROOF_OVERHANG` (Task 1).
- Produces:
  - `type Down = 'n' | 'e' | 's' | 'w'` (the way a slope falls: its eave's outward side).
  - `interface RoofEdge { a: Vec2; b: Vec2; down: Down }`; `roofEdges(squares: number[], width: number): RoofEdge[]` — maximal straight runs of the group's outline, holes included.
  - `roofHeight(edges: RoofEdge[], p: Vec2): number` and `facetAt(edges: RoofEdge[], p: Vec2): number` (edge index).
  - `interface RoofTriangle { pts: [Vec2, Vec2, Vec2]; edge: number }`; `roofTriangles(group: RoofGroup, width: number): { edges: RoofEdge[]; triangles: RoofTriangle[]; lines: [Vec2, Vec2][] }` — triangles cover the squares plus the overhang; `lines` are the ridges, hips and valleys (triangle sides between different facets, collinear pieces merged; eaves excluded).

**The rule** (the spec leaves the method open; this one is exact for grid-aligned outlines):
- Height: `h(p)` = the smallest chessboard distance (`max(|dx|, |dy|)`) from `p` to any edge segment.
- Facet: among edges with chessboard distance `h(p)` whose perpendicular distance to their own line is also `h(p)`, the lowest index. (At a reflex corner both edges are at distance `h`; only the one whose plane is at that height owns the point. This is what makes the valley.)
- Outside the outline (the overhang): the same rule with distances measured outward; points farther than `ROOF_OVERHANG` are not roof.
- Every ridge, hip and valley vertex lies on a multiple of 0.5 and every line runs straight or at 45°, so splitting each 0.25 × 0.25 cell of the group's bounds into four triangles by both diagonals and labelling each by `facetAt` of its centroid is exact.

- [ ] **Step 1: Write the failing tests:**
  - `a rectangle has four slopes and a ridge`: 4×2 box at the origin → 4 edges; `facetAt((2, 0.4))` is the top edge (`down: 'n'`); `roofHeight((2, 1)) === 1`; `lines` are exactly the ridge (1,1)–(3,1) and four hips running out to the overhang corners, such as (−0.25,−0.25)–(1,1).
  - `a square comes to a point`: 2×2 → `lines` are exactly the four hips from the overhang corners to (1,1).
  - `an L shape has a valley`: the squares of [0,2]×[0,2] minus [1,2]×[1,2] → `lines` contains the valley (1,1)–(0.5,0.5); `facetAt((0.9, 0.5))` is the edge from (1,1) to (2,1), `down: 's'` (at a reflex corner the point is at distance 0.5 from both edges; only this one's plane is at that height).
  - `a ring around a courtyard slopes into it`: a 4×4 ring around a 2×2 hole → 8 edges; a point next to the hole's left side belongs to that hole edge (`down: 'e'`); no triangle centroid lies inside the hole.
  - `the overhang reaches a quarter square`: total triangle area of a 3×2 box = (3.5 × 2.5).
  - `every facet is a plane at the roof's height` (property): for 40 seeded random grid shapes up to 8×8, at every triangle centroid inside the outline, the perpendicular distance to the facet edge's line equals `roofHeight` within 1e-9.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/roofGeometry.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** per the rule above.
- [ ] **Step 4: Run** — Expected: PASS; and a 50×50 group builds in under 150 ms (`roofTriangles builds a 50x50 roof quickly`, timed with `performance.now()`).
- [ ] **Step 5: Commit** `feat: hip roof geometry for grid outlines`.

### Task 4: Drawing roofs

**Files:**
- Create: `src/render/roofLayer.ts`
- Modify: `src/render/layerStack.ts`, `src/assets/starterArt.ts`, `src/assets/library.ts`, `src/assets/types.ts`
- Test: `tests/e2e/roofs.spec.ts`

**Interfaces:**
- Consumes: `roofGroups`, `ROOF_OVERHANG` (Task 1), `roofTriangles` (Task 3), the `roofs` view (Task 2).
- Produces: `class RoofLayer extends Container { sync(doc: MapDoc): void; settled(): Promise<void> }`; `AssetCategory` gains `'roof'` (registered from `STARTER_ROOF_TEXTURES = ['roof-thatch','roof-slate','roof-wood','roof-flat']`, never listed in the Library's tabs).

Drawing, per group (rebuilt only when that group's squares or material change; cache by material + squares):
- Pitched: one Pixi `Mesh` per slope direction, the material's texture repeating every 3 squares, laid so its rows run along each slope's eave (for `n`/`s` slopes u = x, v = y; for `e`/`w` slopes u = y, v = x). Tints by slope: `n` 0xffffff, `w` 0xeeeeee, `e` 0xb4b4b4, `s` 0x9c9c9c. `lines` stroked 0.035 squares, 0x2a1f17 at 60%.
- Flat: one untinted mesh, plus a parapet inside the outline (0.2 squares wide, 0.1 in from the eave) with merlons 0.2 × 0.2 every 0.5 squares, stone grey 0x8c867c with a 0x1d1a17 outline.
- Shadow: the grown outline, offset (0.15, 0.2), black at 35%, pre-blurred in JS (reuse the box blur in `propShadows.ts`), drawn under the roof.
- Before a texture loads, slopes draw in flat fallback colours: thatch 0xb08a4a, slate 0x5d6470, wood 0x8a5a36, flat 0x8c867c.

- [ ] **Step 1: Write the failing e2e tests** in `tests/e2e/roofs.spec.ts`. They make roofed rooms through a new dev/test hook, `window.__roomCommands = { planRoomChange, setRooms }` (exposed like `__layerCommands`), then `app.history.apply(...)`:
  - `a roofed room is covered`: the pixel at the room's centre differs from the floor colour and is not the clear colour.
  - `hiding Roofs shows the floor`: after `setLayerHidden('roofs', true)` the centre pixel matches the floor again.
  - `an export leaves out hidden roofs and keeps shown ones` (render through `prepareExport`, compare centre pixels).
  - `roofs reshape when the rooms change`: extending the room by a box moves the covered area.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/roofs.spec.ts --trace off` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec — Expected: PASS. Look check: screenshot a 4×6 thatch, an L slate and a ring of wood at 1280×800 in both themes and inspect them.
- [ ] **Step 5: Commit** `feat: draw roofs over rooms`.

### Task 5: Roofs in the Rooms and Select tools

**Files:**
- Modify: `src/editor/tools/roomTool.ts`, `src/editor/tools/selectTool.ts`, `src/ui/propertiesPanel.ts`, `src/app.ts`
- Test: `tests/unit/editor/roomTool.test.ts`, `tests/e2e/roofs.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `RoomTool.roof: RoofMaterial | null = null`; Rooms panel `select[data-room-roof]` (None + the four labels); roof selection section with `select[data-roof-material]` and `button[data-action="remove-roof"]` ("Remove roof").

Rules:
- `RoomTool.apply` passes `this.roof` to `planRoomChange`. If the change alters any roof code: Roofs locked → no change, notice "Roofs is locked"; Roofs hidden → made, notice "Roofs is hidden".
- Select: when the Roofs layer is open, `roofAt` is checked before everything else; a hit selects the group id (Shift toggles), with no drag. Delete/Backspace on selected roofs removes them in one step (`setRoofMaterial(…, null)` batched).

- [ ] **Step 1: Write the failing tests:**
  - Unit: `a roofed box records its roof`; `a None box over a roof clears it`; `a locked Roofs layer refuses a change that alters roofs` (no history entry; notice "Roofs is locked"); `a hidden Roofs layer still records the roof` (notice "Roofs is hidden").
  - E2e: `choosing Thatch in the Rooms panel roofs the next room`; `clicking a roof selects it and the panel changes its material`; `Delete removes a selected roof but keeps the rooms`; `roofs follow undo and redo` (make roofed room → erase a corner → change to Slate → undo ×3 → redo ×3, checking `roofGroups` after each).
- [ ] **Step 2: Run** them — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and the full e2e in the background — Expected: all pass.
- [ ] **Step 5: Commit** `feat: roofs from the Rooms tool, selectable and removable`.

### Task 6: Buildings to place, with Roll20 outlines

**Files:**
- Create: `src/model/buildingOutlines.ts`
- Modify: `src/assets/starterArt.ts`, `src/assets/library.ts`, `src/editor/tools/selectTool.ts`, `src/export/uvtt.ts`
- Test: `tests/unit/model/buildingOutlines.test.ts`, `tests/unit/export/uvtt.test.ts`, `tests/e2e/buildings.spec.ts`

**Interfaces:**
- Produces:
  - `STARTER_PROPS` entries for the nine pieces in Global Constraints, each with `group: 'Buildings'` (other props default to `'Starter'`).
  - `STARTER_COMPANIONS: Record<AssetId, AssetId> = { 'starter:windmill': 'starter:windmill-sails' }`.
  - `BUILDING_OUTLINES: Record<AssetId, Vec2[][]>` — loops in squares, centred on the piece: rectangles of the footprint; octagons with corners cut by 0.29 × the side; gatehouse `[[-4,-3],[-1,-3],[-1,3],[-4,3]]` and `[[1,-3],[4,-3],[4,3],[1,3]]`.
  - `objectOutlines(doc: MapDoc): Vec2[][]` — closed loops (first point repeated) for objects on visible object layers, scaled by `scale`, mirrored by `flipX`, turned by `rotation` degrees about `pos`.
  - `buildUvtt` appends `objectOutlines(doc)` to `line_of_sight`.

- [ ] **Step 1: Write the failing tests:**
  - `outlines follow rotation, flip and scale`: a cottage (4×6) at (10,10), rotation 90, scale 2, flipX → its loop's corners are (4,6),(16,6),(16,14),(4,14) in some order and the loop is closed.
  - `the gatehouse leaves a passage`: (0, 0) relative to its centre is in neither loop.
  - `sails and props have no outline`; `objects on hidden layers have no outline`.
  - `uvtt carries building outlines as walls`.
  - E2e: `the Library's Buildings chip lists the nine pieces`; `placing a windmill places its sails on top, both selected`.
- [ ] **Step 2: Run** them — Expected: FAIL.
- [ ] **Step 3: Implement.** Placing with a companion is one undo step (`batch('Place', [addObject(body), addObject(sails)])`, sails `z` = body `z` + 1, same `pos` and layer).
- [ ] **Step 4: Run** `npx vitest run` and the touched e2e specs — Expected: PASS.
- [ ] **Step 5: Commit** `feat: placeable buildings that block in Roll20`.

### Task 7: Battlement walls

**Files:**
- Modify: `src/model/types.ts`, `src/model/wallLook.ts`, `src/render/wallLayer.ts`, `src/ui/propertiesPanel.ts`
- Test: `tests/unit/model/wallLook.test.ts`, `tests/e2e/wallStyles.spec.ts`

**Interfaces:**
- Produces: `WallStyle` gains `'battlement'`; `WALL_STYLE_LABELS.battlement = 'Battlements'`; style lists read `['masonry','rough','wood','battlement','plain']`. Drawn as masonry (`starter:flagstone`, tile 1.4, tint 0xa9a49a, outline 0x1d1a17, fallback 0x6f685e) with merlons along both edges: squares 0.35 × the wall's width, every 0.5 squares, colour 0x8c867c with the outline colour. Widths as the other textured styles.

- [ ] **Step 1: Write the failing tests:** `battlements are a textured style with textured widths`; e2e `the Walls, Rooms and selection panels offer Battlements after Wood` and `a battlement wall draws merlons` (pixels at a merlon and between two differ).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx playwright test tests/e2e/wallStyles.spec.ts --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: Battlements wall style`.

### Task 8: The new art

**Files:**
- Modify: `tools/art/pieces.ts`, `tools/art/clean.ts`, `tools/art/generate.ts` (only as the new pixel density needs), `tools/art/README.md`
- Create: `src/assets/starter/roof-*.webp`, `src/assets/starter/<building>.webp`; update `src/assets/starter/manifest.json`
- Test: `tests/unit/art/plan.test.ts`, `tests/unit/art/clean.test.ts`, `tests/unit/art/starterFiles.test.ts`

**Interfaces:**
- Consumes: the ids in Global Constraints (Tasks 4 and 6 already reference them; before this task they draw fallback colours / the missing texture).
- Produces: `Piece.pxPerSquare?: number` (default 256; buildings 128), used by `fitToFootprint`.

Prompts follow `STYLE_PROMPT` and the existing wording. Roof textures: "…roof covering of <thatch / grey slate tiles / wooden shingles>, laid in straight rows that run horizontally across the image…"; flat stone: "flat stone roof slabs with lead seams". Buildings: "the roof of a <…> seen from directly above", towers as their crenellated tops, the gatehouse as two towers joined over a central archway passage running top to bottom, the windmill body as a round thatched cap, the sails as four lattice sails in an X.

- [ ] **Step 1: Write the failing test:** `pieces include the roof textures and buildings at their footprints` (names, footprints and `pxPerSquare: 128` for buildings) and `fitToFootprint uses the piece's pixel density`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/art` — Expected: FAIL.
- [ ] **Step 3: Implement**, then `npm run art -- --dry-run` — Expected: 13 calls (4 textures, 9 pieces), total after the run 78 of 100.
- [ ] **Step 4: Generate** with `npm run art` (the default run makes only pieces with no output: these 13, 65 → 78 calls). Regenerate a failed piece with `--only <name>` at most twice; stop and ask the owner before the total would pass 90. Copy the cleaned files and `out/manifest.json` into `src/assets/starter/`. Send `out/sheet.png` to the user.
- [ ] **Step 5: Run** `npx vitest run` and `npx playwright test tests/e2e/roofs.spec.ts tests/e2e/buildings.spec.ts --trace off` — Expected: PASS. Commit `art: roof textures and buildings`.

### Task 9: Export hint, speed, final look

**Files:**
- Modify: `src/ui/exportDialog.ts`, `tests/e2e/perf.spec.ts`, `tests/e2e/export.spec.ts`

- [ ] **Step 1: Write the failing tests:** `the export dialog hints about shown roofs` (text "Roofs are shown. Hide the Roofs layer to export the inside." only when the map has a roof and Roofs is visible); perf `painting on a 50x50 map full of roofed rooms stays responsive` and `making a room on a 50x50 roofed map takes under 200 ms` (asserted when `TIMING_CHECKED`).
- [ ] **Step 2: Run** them — Expected: the hint test FAILS; record the perf numbers.
- [ ] **Step 3: Implement** the hint (`p.hint[data-roof-hint]`). If a perf test fails, profile and fix the roof rebuild path (cache per group), not the threshold.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, full e2e in the background — Expected: all pass. Look check: a village (tavern with rooms and a thatch roof, three placed houses, windmill) and a castle (four towers, gatehouse, battlement walls, flat-roofed keep) at 1280×800, both themes, roofs shown and hidden.
- [ ] **Step 5: Commit** `feat: roof export hint and speed checks`.
