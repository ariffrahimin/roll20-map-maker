# Map Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eight finished, editable battle-map templates a GM picks in the New map window.

**Architecture:** A pure `MapBuilder` (no Pixi, no DOM) builds maps with the same model operations the Rooms, Walls, Paths and Scatter tools use. Each template is a builder function in `src/templates/`; the New map window shows them as cards with pre-rendered pictures shipped in `src/assets/templates/`, and Create builds the chosen template into a new map.

**Tech Stack:** TypeScript, Vite, Vitest (node environment), Playwright 1.63, PixiJS 8 (only for the picture script, via the test build).

**Spec:** `docs/superpowers/specs/2026-12-20-templates-design.md`

## Global Constraints

- Work on branch `templates`. Never commit to main.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No model names anywhere else.
- Templates use starter art only (`starter:*` ids that exist in `STARTER_TEXTURES`, `STARTER_ROOF_TEXTURES` or `STARTER_PROPS`). No new art, no Gemini calls.
- Template ids, names and order, exactly: `millbrook` "Millbrook", `greywatch-keep` "Greywatch Keep", `crossing-inn` "The Crossing Inn", `under-hollow` "The Under-Hollow", `forest-crossroads` "Forest Crossroads", `snowbound-watchtower` "Snowbound Watchtower", `oasis-ruins` "Oasis Ruins", `bog-hut` "Bog Hut".
- Template sizes between 24 and 32 squares a side.
- Building a template is deterministic: two builds of one template are deep-equal (ids included).
- A new map, blank or template, starts with an empty undo history.
- Playwright runs use `--trace off`; only one Playwright run at a time.

## Review Focus

1. A template door or window that is not a portal in the .uvtt export (segment not converted, or converted on the wrong wall) — Tasks 2 and 3 test portals = door/window segments for every template.
2. Template walls or objects outside the map, which Roll20 shows as walls in the void — Task 2/3 bounds test over every template.
3. Picking a template while the size fields hold an invalid value: Create must still work (sizes don't apply) — Task 5 e2e.
4. The Name field: the template's name by default, the GM's text if they changed it, and switching back to Blank restores "Untitled map" only if the GM never typed — Task 5 unit test of the dialog's `read()` result through projectActions, e2e for typed name.
5. Undo right after creating a template map does nothing (does not empty it) — Task 5 e2e.

---

### Task 1: MapBuilder

**Files:**
- Create: `src/templates/builder.ts`
- Test: `tests/unit/templates/builder.test.ts`

**Interfaces:**
- Consumes: `createMap` (`src/model/mapDoc.ts`), `baseGround`, `ensureGround` (`src/model/layers.ts`), `fillSquares`, `rectSquares` (`src/model/squares.ts`), `planRoomChange` (`src/model/rooms.ts`), `applyEdgeChanges` (`src/model/roomWalls.ts`), `setRooms`, `placeOpening`, `setSegmentKind`, `setGroundSlot` (`src/model/commands.ts`, applied with `.do(doc)`), `floorSlotFor` (`src/editor/tools/roomTool.ts`), `segmentsOf`, `openingSpan`, `distToSegment` (`src/model/geometry.ts`), `SEGMENT_HIT` (`src/editor/tools/wallTool.ts`).
- Produces:
  ```ts
  export type Pt = [number, number];
  export class MapBuilder {
    readonly doc: MapDoc;
    constructor(name: string, width: number, height: number, base: string /* starter texture, e.g. 'grass' */);
    /** Paints squares x0..x1-1, y0..y1-1 of the base layer solid with a starter texture. */
    paint(x0: number, y0: number, x1: number, y1: number, texture: string): this;
    /** Paints every square whose centre satisfies inside(cx, cy). */
    paintWhere(texture: string, inside: (x: number, y: number) => boolean): this;
    /** A room over squares x0..x1, y0..y1 inclusive, exactly as the Rooms tool makes it. */
    room(x0: number, y0: number, x1: number, y1: number, opts?: { floor?: string | null; style?: WallStyle; thickness?: WallThickness; roof?: RoofMaterial | null }): this;
    /** Turns the wall segment within SEGMENT_HIT of (x, y) into a door or window, as the Walls tool does; throws if no wall is there. */
    opening(kind: 'door' | 'window', x: number, y: number): this;
    wall(points: Pt[], style?: WallStyle, thickness?: WallThickness): this;
    obj(asset: string, x: number, y: number, rotation?: number, scale?: number, variant?: number): this;
    light(x: number, y: number, radius: number, color?: string): this;
    scatter(picks: [asset: string, more: boolean][], inside: (x: number, y: number) => boolean, opts?: { preset?: ScatterPreset; density?: number; sizeMin?: number; sizeMax?: number; seed?: number }): this;
    path(style: Exclude<PathStyle, 'custom'>, points: Pt[], opts?: { width?: number; edges?: number; texture?: string; bank?: boolean }): this;
  }
  ```
  Asset and texture arguments are bare starter names (`'tavern'`, `'grass'`); the builder adds `starter:`. Ids come from a per-builder counter (`w0`, `o1`, …) so builds are deterministic; `room()` passes that counter to `applyEdgeChanges` as `newId`. `path` defaults come from `PATH_STYLES[style]` (`src/model/pathStyles.ts`); `scatter` defaults: preset `'custom'`, density 1, sizes 0.8–1.25, seed 7.

- [ ] **Step 1: Write the failing tests** in `tests/unit/templates/builder.test.ts`:
  - `room makes floors, walls and a roof like the Rooms tool`: `new MapBuilder('T', 12, 10, 'grass').room(2, 2, 5, 4, { floor: 'flagstone', style: 'masonry', roof: 'slate' })` → `doc.rooms` defined; `roofGroups(doc)` has one group with material `'slate'` and 12 squares; every wall has `room: true` and `style: 'masonry'`; the base layer's slot holding `'starter:flagstone'` has weight 255 at the centre mask pixel of square (3, 3) and 0 at square (0, 0).
  - `opening turns the wall under the point into a door`: after the room above, `.opening('door', 3.5, 5)` → exactly one segment of kind `'door'` across all walls, lying on y = 5 between x 3 and 4; `.opening('door', 9, 9)` throws.
  - `two builds are identical`: a builder sequence of `room`, `opening`, `obj`, `light`, `scatter`, `path` run twice gives `toEqual` docs.
  - `scatter marks the mask where inside holds`: mask length `width*8*height*8`; cell centre (0.5/8, 0.5/8) set when `inside = (x) => x < 1`, cell at x = 5 not set.

- [ ] **Step 2: Run** `npx vitest run tests/unit/templates/builder.test.ts` — Expected: FAIL, cannot find module `src/templates/builder`.
- [ ] **Step 3: Implement `MapBuilder`** in `src/templates/builder.ts`. `room()` follows `RoomTool.apply` for mode `'add'`: plan with `planRoomChange(doc, squares, 'add', roof)`, paint the floor into `ensureGround(doc, doc.layers[0])` via `floorSlotFor` + `fillSquares` (assigning the slot with `setGroundSlot` when needed), then `setRooms(next, applyEdgeChanges(doc.walls, added, removed, newId, { style, thickness })).do(doc)`. `opening()` follows `WallTool.convertSegment`.
- [ ] **Step 4: Run** the same command — Expected: 4 passed. Then `npx tsc --noEmit` — Expected: no output.
- [ ] **Step 5: Commit** `feat: MapBuilder for building maps in code`.

### Task 2: Templates 1–4 and the template list

**Files:**
- Create: `src/templates/templates.ts`, `src/templates/maps/millbrook.ts`, `greywatchKeep.ts`, `crossingInn.ts`, `underHollow.ts`
- Test: `tests/unit/templates/templates.test.ts`

**Interfaces:**
- Consumes: `MapBuilder` (Task 1); `buildUvtt` (`src/export/uvtt.ts`); `roofGroups` (`src/model/roofs.ts`); `STARTER_PROPS`, `STARTER_TEXTURES` (`src/assets/starterArt.ts`).
- Produces:
  ```ts
  export interface MapTemplate { id: string; name: string; blurb: string; width: number; height: number; build(): MapDoc }
  export const TEMPLATES: readonly MapTemplate[];
  export function templateById(id: string): MapTemplate | undefined;
  ```
  Each `maps/*.ts` exports one `MapTemplate`. Layouts 1–4 are the website's example maps: port them from `tools/make-showcase.mjs` in the `ariffrahimin/map-maker-site` repo (functions `village`, `castle`, `inn`, `cave`), keeping coordinates. Sizes: millbrook 32×22, greywatch-keep 32×22, crossing-inn 24×16, under-hollow 26×16. Blurbs (exact):
  - millbrook: "A village on a river: tavern, barn, windmill, cottages and two roofed houses."
  - greywatch-keep: "A walled keep: battlements, four towers, a gatehouse and a flat-roofed hall."
  - crossing-inn: "An inn shown inside, by a river, a forest and a road."
  - under-hollow: "Stone chambers cut into a cave, with passages, torches and a stream."

- [ ] **Step 1: Write the failing tests** in `tests/unit/templates/templates.test.ts`, one `describe.each(TEMPLATES)` block so Task 3's maps are covered automatically:
  - `ids and names`: `TEMPLATES.map((t) => t.id)` equals the first four ids from Global Constraints (Task 3 extends the expected list to all eight).
  - `builds a map of its stated size and name`: `doc.width/height` equal the template's; `doc.name === t.name`.
  - `everything is on the map`: every object `pos`, light `pos`, wall point and path point satisfies `0 <= x <= width` and `0 <= y <= height` (path points may lie up to 1 square outside, as roads run off the edge).
  - `uses only starter art`: every object asset is `starter:<k>` with `k` in `STARTER_PROPS`; every ground slot is null or `starter:<k>` with `k` in `STARTER_TEXTURES`.
  - `Roll20 gets its doors, windows and lights`: `const u = buildUvtt(doc, '', 70)`; `u.portals.length` equals the number of segments of kind `door` or `window`; `u.lights.length === doc.lights.length`; `u.line_of_sight.length > 0`.
  - `is the same map every time`: `expect(t.build()).toEqual(t.build())`.
  - Extra for millbrook: `roofGroups(doc).map(g => g.material).sort()` equals `['slate', 'thatch']`. Extra for greywatch-keep: contains materials `'flat'` and `'wood'`, and a wall with `style: 'battlement'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates/templates.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `templates.ts` and the four maps.
- [ ] **Step 4: Run** the same command — Expected: all pass. `npx tsc --noEmit` — no output.
- [ ] **Step 5: Commit** `feat: Millbrook, Greywatch Keep, Crossing Inn and Under-Hollow templates`.

### Task 3: Templates 5–8

**Files:**
- Create: `src/templates/maps/forestCrossroads.ts`, `snowboundWatchtower.ts`, `oasisRuins.ts`, `bogHut.ts`
- Modify: `src/templates/templates.ts`, `tests/unit/templates/templates.test.ts` (expected id list → all eight)

**Interfaces:**
- Consumes: `MapBuilder`, `MapTemplate` (Tasks 1–2).
- Produces: four `MapTemplate`s appended to `TEMPLATES` in the Global Constraints order. Required content (layout is the implementer's call):
  - forest-crossroads, 28×20, grass: a dirt road and a trail crossing; dense forest scatter (tree more, bush, rock) in all four corners leaving a clearing at the crossing; a statue as a waystone at the crossing; spilled cargo (crates, barrels) by the road; a campfire with a light; rocks as cover. Blurb: "Two roads cross in thick woods: cover, spilled cargo and a campfire. Good for an ambush."
  - snowbound-watchtower, 24×24, snow: a square tower; a hut built as a room (masonry walls, flagstone floor, slate roof, one door); a stream with banks; scattered trees and rocks; a campfire with a light; crates. Blurb: "A lone tower and a hut in the snow, by a cold stream."
  - oasis-ruins, 28×20, sand: a pool of painted water squares ringed with grass, bushes and rocks; broken masonry walls (several `wall()` pieces with gaps) on a flagstone floor patch; a statue; a cobblestone road. Blurb: "Broken walls of an old temple beside a desert pool."
  - bog-hut, 26×18, mud: grass painted as a rise in the middle; a hut built as a room (wood walls, wood-planks floor, thatch roof, one door, one window); two streams; a trail to the hut; bushes scattered as reeds; barrels; a campfire with a light. Blurb: "A timber hut on a rise of dry ground in a misty bog."
- [ ] **Step 1: Update the test**: expected ids = all eight in order; extra checks: snowbound-watchtower and bog-hut each have exactly one roof group and at least one `door` segment; bog-hut has a `window` segment; oasis-ruins has walls with `style: 'masonry'` and no rooms.
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates/templates.test.ts` — Expected: FAIL on the id list.
- [ ] **Step 3: Implement** the four maps.
- [ ] **Step 4: Run** — Expected: all pass (the per-template checks now run for eight). `npx tsc --noEmit` — no output.
- [ ] **Step 5: Commit** `feat: Forest Crossroads, Snowbound Watchtower, Oasis Ruins and Bog Hut templates`.

### Task 4: Template pictures

**Files:**
- Modify: `src/app.ts` (test hook: add `__templates: { TEMPLATES }` to the existing dev/test `Object.assign(window, …)`)
- Create: `tools/templates/thumbs.mjs`, `src/assets/templates/<id>.webp` (8 files), `src/templates/thumbs.ts`
- Test: `tests/unit/templates/thumbs.test.ts`

**Interfaces:**
- Consumes: `TEMPLATES` (Task 2–3); `window.__export.prepareExport(app, { kind: 'image', ppg, format: 'png' })`; `window.__app.setDoc`.
- Produces: `export function templateThumb(id: string): string | undefined` — the URL of `src/assets/templates/<id>.webp`, via `import.meta.glob('../assets/templates/*.webp', { eager: true, query: '?url', import: 'default' })`.
- Picture spec: each template exported at `ppg` = 20, scaled to 360 px wide, WebP quality 80, encoded with `sharp` (already a dev dependency). The script runs against the test preview on port 4173, like `tests/e2e`, and is documented at its top with the exact commands.

- [ ] **Step 1: Write the failing test** `thumbs.test.ts`: for every template, `templateThumb(t.id)` is a non-empty string; `templateThumb('nope')` is undefined. (Vitest resolves `?url` imports to strings.)
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates/thumbs.test.ts` — Expected: FAIL.
- [ ] **Step 3: Add the hook, write the script, generate the eight pictures, implement `templateThumb`.**
- [ ] **Step 4: Look at all eight full-size renders** (the script can also save `ppg` 70 PNGs to the scratchpad on request) and fix any template whose walls cross buildings, objects overlap badly, or art is cut off. Re-run Task 2/3 tests after any change.
- [ ] **Step 5: Run** the thumbs test and `npx vitest run` — Expected: all pass.
- [ ] **Step 6: Commit** `feat: pictures of the templates for the New map window`.

### Task 5: Templates in the New map window

**Files:**
- Modify: `src/ui/dialogs.ts` (`showNewMapDialog`), `src/ui/projectActions.ts` (`newProject`, `newMap`), `src/ui/styles.css`
- Test: `tests/unit/ui/projectActions.test.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Consumes: `TEMPLATES`, `templateById`, `templateThumb`.
- Produces: `showNewMapDialog(): Promise<NewMapChoice | null>` with `export type NewMapChoice = { name: string; width: number; height: number; template?: string }`, and `export function mapFromChoice(c: NewMapChoice): MapDoc` in `src/templates/templates.ts` (template: `templateById(c.template)!.build()` renamed to `c.name`; else `createMap(c)`).
- Dialog: a radio group `input[type=radio][name=template]` with values `'blank'` and each template id, each inside a `label.template-card[data-template=<id>]` showing (for templates) `img` (`templateThumb`), the name, `W × H squares`, and the blurb; Blank card first and checked. Width/height fields are disabled while a template is checked and validation skips them. The Name field follows the checked template's name until the GM types in it; after typing it keeps their text.

- [ ] **Step 1: Write the failing tests.**
  - Unit (`projectActions.test.ts`): mock `showNewMapDialog` once to resolve `{ name: 'Ambush', width: 30, height: 20, template: 'forest-crossroads' }`; after `actions.newMap()`, the host's doc has `name === 'Ambush'`, `width === 28`, `height === 20`, `objects.length > 0`, and `host.history.canUndo()` is false.
  - E2E `tests/e2e/templates.spec.ts` (use `openApp` from `./helpers`):
    - `the New map window offers Blank and the eight templates, each with a picture`: open via the map switcher's New map button; 9 `label.template-card`; every card `img` has `naturalWidth > 0`.
    - `Create with a template makes that map, named after it, with nothing to undo`: check `greywatch-keep`, press Create; `__app.doc.name === 'Greywatch Keep'`, walls > 0; Edit → Undo (or `__app.undo()`) leaves the walls count unchanged.
    - `a typed name is kept and sizes don't apply`: type "My Keep" in Name, set Width to 0, check `millbrook`, Create → doc name "My Keep", width 32, no error shown.
    - `Blank still uses the size fields`: Blank, 12 × 9 → doc 12 × 9 with no objects.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/projectActions.test.ts` and `npx playwright test templates --trace off` — Expected: FAIL.
- [ ] **Step 3: Implement** the dialog, `mapFromChoice`, the two call sites and the card styles (grid of cards, 3 across in a dialog about 760 px wide, scrolling inside the dialog if taller than the window, both themes via the existing theme variables).
- [ ] **Step 4: Run** both commands again — Expected: pass. Then the full suites: `npx vitest run` and `npx playwright test --trace off` — Expected: all pass; record counts.
- [ ] **Step 5: Look check** of the New map window in light and dark at 1440 × 900 (screenshot to the scratchpad and view it).
- [ ] **Step 6: Commit** `feat: pick a template in the New map window`.
