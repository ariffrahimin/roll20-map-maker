# Roll20 Map Maker v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a desktop battle-map painter (Tauri) whose maps export as a single Universal VTT file that drops into Roll20 aligned to the grid, with walls, doors, windows and lights included.

**Architecture:** The map is a plain, serializable data model with all positions in grid units, kept separate from rendering. A PixiJS (WebGL) renderer draws the model. Editor tools change it through undoable commands. Exporters (image and UVTT) read the model, never the screen. All platform access (dialogs, files, folders) sits behind one `Platform` interface: there is a browser implementation for development and tests, and a Tauri implementation for the desktop app.

**Tech Stack:** TypeScript 5, Vite 8, PixiJS 8, Vitest 5, Playwright (pre-installed), fflate (zip), Tauri 2 with `@tauri-apps/plugin-dialog` and `@tauri-apps/plugin-fs`, and GitHub Actions with `tauri-apps/tauri-action` for the Mac and Windows installers.

**Spec:** `docs/specs/2026-12-12-roll20-map-maker-design.md`

## Global Constraints

- Square grid only. Every stored coordinate is in **grid units**, where 1.0 is one square. Pixels exist only at render and export time.
- Export resolutions are 70, 140 and 175 pixels per square. The default is **70**.
- Export warnings fire for an encoded file **> 20 MB** (20 × 1024 × 1024 bytes, Roll20's Free limit) and for any side **> 10,000 px**. Any side **> 16,384 px** is blocked, because that is the canvas limit.
- New-map default is **30 × 20** squares. The minimum is 1 × 1 and the maximum **100 × 100**.
- The grid overlay is never baked into exported images. Lights are exported as data only, not painted into the image.
- Built-in assets are original and generated in code. No third-party art is bundled.
- No monetization, accounts or licence code. No Android work, but core code (`src/model`, `src/export`, `src/render`, `src/editor`) must not import Tauri or Node APIs directly. Only `src/platform/tauri.ts` may.
- Installers are unsigned for v1.
- The app's display name stays a placeholder: "Map Maker" (window title "Map Maker — <map name>"). Do not use "Roll20" in the product name, file extension or icon. Roll20 is a trademark, so mention it only as the export target.
- Project file extension: `.battlemap` (a zip).

## Review Focus

1. **A user folder holding non-images, corrupt images or images over 8192 px on a side** (beyond the WebGL texture limit). Import skips them and reports "N files skipped" without crashing. → test in Task 6.
2. **Opening a project whose embedded asset is missing or unreadable.** The map still opens, the object shows a magenta placeholder square, and a warning lists the missing assets. → test in Task 5.
3. **Exporting a 100 × 100 map at 175 px per square** (17,500 px). This is blocked, with an offer to export at 140 instead. A 100 × 100 map at 140 (14,000 px) warns but is allowed. → tests in Tasks 2 and 11.
4. **Wall points clicked outside the map** are clamped to the map's edge, so the UVTT file never contains walls outside `map_size`. → test in Task 2.
5. **Pressing undo mid-stroke or mid-wall.** An in-progress brush stroke is committed first, then undone. An in-progress wall is cancelled, with no history entry. → tests in Tasks 4 and 9.

---

## File Structure

```
package.json, tsconfig.json, vite.config.ts, vitest.config.ts, playwright.config.ts, index.html
src/main.ts                      app bootstrap: picks platform, builds App
src/app.ts                       App: owns doc, history, renderer, tools, UI; exposes window.__app in dev/test
src/model/types.ts               MapDoc, PlacedObject, Wall, Light, GroundState, AssetId, Vec2
src/model/mapDoc.ts              createMap(), cloneDoc(), ground weight helpers
src/model/geometry.ts            snapping, clamping, wall segment helpers
src/model/history.ts             Command, History
src/model/commands.ts            concrete commands (add/move/delete object, walls, lights, paint)
src/export/sizing.ts             export pixel size, checks
src/export/uvtt.ts               buildUvtt()
src/export/imageExport.ts        renderMapImage(), encodeImage()  (browser only)
src/export/exportFlow.ts         orchestrates checks + dialogs + save
src/project/projectFile.ts       saveProject()/loadProject() zip
src/project/autosave.ts          Autosaver
src/assets/types.ts              AssetMeta, AssetCategory
src/assets/noise.ts              seeded tileable value noise
src/assets/starterTextures.ts    generateTexture()
src/assets/starterProps.ts       drawProp()  (canvas 2D)
src/assets/library.ts            AssetLibrary
src/platform/types.ts            Platform interface
src/platform/web.ts              browser implementation
src/platform/tauri.ts            Tauri implementation
src/render/mapRenderer.ts        MapRenderer (owns Pixi app + layer containers)
src/render/viewport.ts           pan/zoom, screen↔grid transforms
src/render/groundLayer.ts        splat-map blending shader
src/render/objectLayer.ts, wallLayer.ts, lightLayer.ts, gridOverlay.ts
src/editor/tools/*.ts            BrushTool, SelectTool, WallTool, LightTool, PanTool
src/editor/shortcuts.ts          key → action map, isModKey()
src/ui/*.ts                      toolbar, assetPanel, propertiesPanel, dialogs
tools/make-sample-uvtt.ts        generates samples/roll20-test.uvtt
src-tauri/                       Tauri shell
.github/workflows/ci.yml, build.yml
tests/unit/**  (Vitest, node)    tests/e2e/** (Playwright against `vite preview`)
```

### Shared types (Task 1 defines; everything else consumes)

```ts
export type Vec2 = { x: number; y: number };            // grid units
export type AssetId = string;                           // "starter:<kind>" | "user:<sha256-hex>"
export const MASK_PX_PER_SQUARE = 16;
export const GROUND_SLOTS = 8;                          // two RGBA splat maps
export interface GroundState {
  slots: (AssetId | null)[];                            // length 8; slot 0 = base texture, never null
  weights: [Uint8ClampedArray, Uint8ClampedArray];      // each width*16 * height*16 * 4; channel i of map j = slot j*4+i
}
export interface PlacedObject { id: string; asset: AssetId; pos: Vec2 /*centre*/; rotation: number /*deg*/; scale: number; flipX: boolean; z: number; }
export type WallKind = 'wall' | 'door' | 'window';
export interface Wall { id: string; points: Vec2[]; kinds: WallKind[] /* length points.length-1 */ }
export interface Light { id: string; pos: Vec2; radius: number /*squares*/; color: string /*'#rrggbb'*/; intensity: number /*0..1*/ }
export interface MapDoc { version: 1; name: string; width: number; height: number; ground: GroundState; objects: PlacedObject[]; walls: Wall[]; lights: Light[]; }
```

Invariant: at every mask pixel, the 8 slot weights sum to 255 (±1 for rounding).

---

### Task 1: Project scaffold and map model

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `index.html`, `src/main.ts`, `src/model/types.ts`, `src/model/mapDoc.ts`, `.gitignore`, `.github/workflows/ci.yml`
- Create: `src-tauri/` via `npx tauri init` (app name "Map Maker", identifier `app.mapmaker.desktop`, frontend dist `../dist`, dev URL `http://localhost:5173`)
- Test: `tests/unit/model/mapDoc.test.ts`

**Interfaces:**
- Produces: the shared types above; `createMap(opts: { name?: string; width?: number; height?: number; baseTexture?: AssetId }): MapDoc`, which throws `RangeError` outside 1..100; `maskSize(doc): { w: number; h: number }` (in mask pixels); `getWeight(doc, slot, mx, my): number`; `setWeights(doc, mx, my, weights: number[8]): void`.
- npm scripts: `dev`, `build`, `preview`, `test` (vitest run), `test:e2e` (playwright test --trace off), `typecheck` (tsc --noEmit).

- [ ] **Step 1: Scaffold.** Vite vanilla-ts, then add `pixi.js@^8`, `fflate`, `@tauri-apps/api@^2`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, and dev deps `vitest`, `@playwright/test` (use the version matching the pre-installed Playwright; do not run `playwright install`), `@tauri-apps/cli@^2`, `pngjs`, `@types/pngjs`. Run `npx tauri init` and add the dialog and fs plugins to `src-tauri/Cargo.toml` and `lib.rs`. Set `"strict": true` in tsconfig.
- [ ] **Step 2: Write failing tests** in `tests/unit/model/mapDoc.test.ts`:

```ts
test('createMap defaults to 30x20 with base texture filling slot 0', () => {
  const d = createMap({});
  expect([d.width, d.height]).toEqual([30, 20]);
  expect(d.ground.slots[0]).toBe('starter:grass');
  expect(d.ground.slots.slice(1).every(s => s === null)).toBe(true);
  expect(d.ground.weights[0].length).toBe(30 * 16 * 20 * 16 * 4);
  expect(getWeight(d, 0, 0, 0)).toBe(255);
  expect(getWeight(d, 3, 5, 5)).toBe(0);
});
test('createMap rejects sizes outside 1..100', () => {
  expect(() => createMap({ width: 0 })).toThrow(RangeError);
  expect(() => createMap({ height: 101 })).toThrow(RangeError);
  expect(createMap({ width: 100, height: 100 }).width).toBe(100);
});
test('setWeights writes across both splat maps', () => {
  const d = createMap({ width: 2, height: 2 });
  setWeights(d, 1, 1, [0, 0, 0, 0, 0, 255, 0, 0]);
  expect(getWeight(d, 5, 1, 1)).toBe(255);
  expect(getWeight(d, 0, 1, 1)).toBe(0);
});
```

- [ ] **Step 3: Run** `npm test`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement** `src/model/types.ts` and `src/model/mapDoc.ts`.
- [ ] **Step 5: Run** `npm test && npm run typecheck && npm run build`. Expected: all pass, and `dist/` is created.
- [ ] **Step 6: Add CI.** `.github/workflows/ci.yml` runs on push and PR (ubuntu-latest): `npm ci`, `npm run typecheck`, `npm test`, `npx playwright install --with-deps chromium`, `npm run build`, `npm run test:e2e`. (The e2e step is allowed to find no tests until Task 7.)
- [ ] **Step 7: Commit** with the message `scaffold project and map model`.

---

### Task 2: Geometry and export sizing (pure)

**Files:**
- Create: `src/model/geometry.ts`, `src/export/sizing.ts`
- Test: `tests/unit/model/geometry.test.ts`, `tests/unit/export/sizing.test.ts`

**Interfaces:**
- Consumes: `MapDoc`, `Vec2`.
- Produces:
  - `snapPoint(p: Vec2, opts: { free: boolean }): Vec2`. If `free` is set, the point is returned as-is. Otherwise it snaps to the nearest grid vertex when within 0.2 squares, else to the nearest point on the nearest grid line.
  - `clampToMap(p: Vec2, doc: MapDoc): Vec2`
  - `segmentsOf(w: Wall): { a: Vec2; b: Vec2; kind: WallKind }[]`
  - `PPG_OPTIONS = [70, 140, 175] as const`, `DEFAULT_PPG = 70`, `FREE_UPLOAD_LIMIT_BYTES = 20 * 1024 * 1024`, `ROLL20_SIDE_WARN_PX = 10000`, `CANVAS_SIDE_MAX_PX = 16384`
  - `exportPixelSize(doc, ppg): { width: number; height: number }`, which is exactly `doc.width*ppg` × `doc.height*ppg`
  - `checkDimensions(size): ExportIssue[]`
  - `checkFileSize(bytes: number): ExportIssue[]`
  - `largestAllowedPpg(doc): number | null`, the largest option whose sides are ≤ 16,384
  - `type ExportIssue = { kind: 'side-over-roll20-limit' | 'side-over-canvas-limit' | 'file-over-free-limit'; blocking: boolean; message: string }`

- [ ] **Step 1: Write failing tests:**

```ts
test('snaps near a vertex to the vertex', () => expect(snapPoint({ x: 3.1, y: 4.15 }, { free: false })).toEqual({ x: 3, y: 4 }));
test('snaps elsewhere to nearest grid line', () => expect(snapPoint({ x: 3.5, y: 4.3 }, { free: false })).toEqual({ x: 3.5, y: 4 }));
test('free mode leaves point alone', () => expect(snapPoint({ x: 3.5, y: 4.3 }, { free: true })).toEqual({ x: 3.5, y: 4.3 }));
test('clampToMap clamps outside points to the edge', () => {
  const d = createMap({ width: 10, height: 5 });
  expect(clampToMap({ x: -2, y: 7 }, d)).toEqual({ x: 0, y: 5 });
});
test('segmentsOf pairs points with kinds', () => {
  const w = { id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], kinds: ['wall', 'door'] as WallKind[] };
  expect(segmentsOf(w).map(s => s.kind)).toEqual(['wall', 'door']);
});
test('export size is exact multiple of ppg', () => expect(exportPixelSize(createMap({}), 70)).toEqual({ width: 2100, height: 1400 }));
test('100x100 at 175 is blocked, at 140 warns only', () => {
  const d = createMap({ width: 100, height: 100 });
  expect(checkDimensions(exportPixelSize(d, 175)).some(i => i.blocking)).toBe(true);
  const at140 = checkDimensions(exportPixelSize(d, 140));
  expect(at140.map(i => i.kind)).toEqual(['side-over-roll20-limit']);
  expect(at140[0].blocking).toBe(false);
  expect(largestAllowedPpg(d)).toBe(140);
});
test('file over 20 MB warns', () => {
  expect(checkFileSize(20 * 1024 * 1024)).toEqual([]);
  expect(checkFileSize(20 * 1024 * 1024 + 1)[0].kind).toBe('file-over-free-limit');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model/geometry.test.ts tests/unit/export/sizing.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. The messages are user-facing and should be plain English, for example: "This image is 14000 px wide. Roll20 shrinks images over 10000 px; 70 px per square keeps it sharp."
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** with the message `add snapping, clamping and export sizing`.

---

### Task 3: UVTT writer and Roll20 sample file → **USER GATE**

**Files:**
- Create: `src/export/uvtt.ts`, `tools/make-sample-uvtt.ts`, `samples/README.md`
- Test: `tests/unit/export/uvtt.test.ts`

**Interfaces:**
- Consumes: `MapDoc`, `segmentsOf`.
- Produces: `buildUvtt(doc: MapDoc, imageBase64: string, ppg: number): UvttFile` and `serializeUvtt(f: UvttFile): string`, where `UvttFile` is:

```ts
interface UvttFile {
  format: 0.3;
  resolution: { map_origin: Vec2; map_size: Vec2; pixels_per_grid: number };
  line_of_sight: Vec2[][];          // consecutive 'wall' segments merged into polylines
  objects_line_of_sight: Vec2[][];  // always []
  portals: { position: Vec2; bounds: [Vec2, Vec2]; rotation: number /*radians*/; closed: boolean; freestanding: false }[];
  environment: { baked_lighting: false; ambient_light: 'ffffffff' };
  lights: { position: Vec2; range: number; intensity: number; color: string /*'ff'+rrggbb*/; shadows: true }[];
  image: string;                    // base64 without data: prefix
}
```

Mapping rules: a door is `closed: true` and a window is `closed: false`. A portal's `position` is its segment's midpoint, and `rotation = atan2(b.y-a.y, b.x-a.x)`. A light's `range` is its `radius`, and its `color` is `'ff' + hex.slice(1).toLowerCase()`. All coordinates are in grid units, with `map_origin` {0,0}.

- [ ] **Step 1: Write failing tests:**

```ts
test('walls become line_of_sight polylines, doors/windows become portals', () => {
  const d = createMap({ width: 4, height: 4 });
  d.walls.push({ id: 'w', points: [{x:0,y:0},{x:2,y:0},{x:3,y:0},{x:4,y:0},{x:4,y:2}], kinds: ['wall','door','wall','wall'] });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([[{x:0,y:0},{x:2,y:0}], [{x:3,y:0},{x:4,y:0},{x:4,y:2}]]);
  expect(u.portals).toEqual([{ position: {x:2.5,y:0}, bounds: [{x:2,y:0},{x:3,y:0}], rotation: 0, closed: true, freestanding: false }]);
});
test('window is an open portal', () => { /* one-segment wall of kind 'window' → portals[0].closed === false */ });
test('resolution and lights', () => {
  const d = createMap({ width: 30, height: 20 });
  d.lights.push({ id: 'l', pos: {x:5,y:5}, radius: 6, color: '#FFCC88', intensity: 0.8 });
  const u = buildUvtt(d, 'AAAA', 140);
  expect(u.resolution).toEqual({ map_origin: {x:0,y:0}, map_size: {x:30,y:20}, pixels_per_grid: 140 });
  expect(u.lights[0]).toEqual({ position: {x:5,y:5}, range: 6, intensity: 0.8, color: 'ffffcc88', shadows: true });
});
test('serializeUvtt round-trips through JSON.parse', () => { /* JSON.parse(serializeUvtt(u)) deep-equals u */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/export/uvtt.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/export/uvtt.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Write** `tools/make-sample-uvtt.ts` (run with `npx tsx`). It builds a 10 × 8 map and draws a 700 × 560 PNG with pngjs: a light floor, a dark 1-square checker in the top-left square so the grid alignment is visible, and a dark band along each wall. It adds a rectangular room with walls on x=2, x=8, y=2 and y=6, a door on the south wall from (4,6) to (5,6), a window on the north wall from (5,2) to (6,2), and one light at (5,4) with radius 4 and colour `#ffd9a0`. It writes `samples/roll20-test.uvtt` and `samples/roll20-test.dd2vtt` (the same content under both extensions). Add an npm script `sample:uvtt`.
- [ ] **Step 6: Run** `npm run sample:uvtt`. Expected: both files exist and `JSON.parse` succeeds on each.
- [ ] **Step 7: Write** `samples/README.md`. It holds step-by-step instructions for a Free Roll20 account: create a game, open a page, use the Page Menu's UVTT upload, try the `.uvtt` file first and then `.dd2vtt`, and report back on six things: (1) whether the upload was accepted, (2) whether the image lines up with the grid, (3) whether the walls appear on the Dynamic Lighting layer on the dark bands, (4) whether the door is a door, (5) whether the window is a window, (6) whether the light appears.
- [ ] **Step 8: Commit and push** with the message `add UVTT writer and Roll20 sample file`.
- [ ] **Step 9: USER GATE.** Stop and ask the user to run the Roll20 test from `samples/README.md`, then record the results in `samples/README.md` under "Results". Adjust `buildUvtt` if Roll20 needs a different extension or fields, and add a test for each adjustment. If UVTT upload is not available on Free, tell the user and stop for a decision, because the export plan changes. Tasks 4–8 do not depend on this result and may proceed while waiting.

---

### Task 4: Commands and undo/redo

**Files:**
- Create: `src/model/history.ts`, `src/model/commands.ts`
- Test: `tests/unit/model/history.test.ts`, `tests/unit/model/commands.test.ts`

**Interfaces:**
- Consumes: `MapDoc` and the types.
- Produces:
  - `interface Command { label: string; do(doc: MapDoc): void; undo(doc: MapDoc): void }`
  - `class History { constructor(doc: MapDoc, limit = 200); apply(c: Command): void; undo(): boolean; redo(): boolean; canUndo(): boolean; canRedo(): boolean; onChange(cb: () => void): () => void; readonly dirty: boolean; markSaved(): void }`
  - Commands: `addObject(o)`, `updateObject(id, patch: Partial<PlacedObject>)`, `deleteObjects(ids)`, `reorderObject(id, dir: 'up'|'down'|'top'|'bottom')`, `addWall(w)`, `setSegmentKind(wallId, index, kind)`, `deleteWall(id)`, `addLight(l)`, `updateLight(id, patch)`, `deleteLight(id)`, `paintGround(rect: {mx,my,w,h}, before: [Uint8ClampedArray, Uint8ClampedArray], after: same)` (holds only the dirty rect).
  - `paintWeights(px: number[8], slot: number, amount: number /*0..1*/): number[8]`. This is pure; the brush calls it per mask pixel.

`paintWeights` algorithm (keep the sum at 255): `t = px[slot] + amount*(255 - px[slot])`. If `px[slot] === 255`, return unchanged. Otherwise multiply every other slot by `(255 - t)/(255 - px[slot])`, set the slot to `t`, round, then add the rounding remainder to the largest slot so the sum is exactly 255.

- [ ] **Step 1: Write failing tests:**

```ts
test('undo/redo add object', () => { const d = createMap({}); const h = new History(d);
  h.apply(addObject(obj('a'))); expect(d.objects).toHaveLength(1);
  h.undo(); expect(d.objects).toHaveLength(0); h.redo(); expect(d.objects).toHaveLength(1); });
test('new command clears redo stack', () => { /* apply, undo, apply other → canRedo() false */ });
test('history limit drops oldest', () => { /* limit 3, apply 5, undo 3 times → 4th undo returns false */ });
test('dirty tracks markSaved', () => { /* apply → dirty true; markSaved → false; undo → true */ });
test('paintWeights keeps sum 255 and moves toward slot', () => {
  const r = paintWeights([255,0,0,0,0,0,0,0], 2, 0.5);
  expect(r.reduce((a, b) => a + b)).toBe(255); expect(r[2]).toBe(128); expect(r[0]).toBe(127);
  expect(paintWeights([0,0,255,0,0,0,0,0], 2, 1)).toEqual([0,0,255,0,0,0,0,0]);
});
test('paintGround undo restores exact bytes', () => { /* snapshot weights, paint rect, undo, expect equal */ });
test('setSegmentKind changes one segment', () => { /* wall with 3 segments, set index 1 to door, undo restores */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** with the message `add undoable commands and ground weight painting`.

---

### Task 5: Project file save/load

**Files:**
- Create: `src/project/projectFile.ts`, `src/assets/types.ts`
- Test: `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Consumes: `MapDoc`, `fflate` (`zipSync`, `unzipSync`, `strToU8`, `strFromU8`).
- Produces:
  - `type AssetCategory = 'ground' | 'object'`
  - `interface AssetMeta { id: AssetId; name: string; category: AssetCategory; group: string; pxPerSquare: number; width: number; height: number }`
  - `saveProject(doc: MapDoc, userAssets: Map<AssetId, { meta: AssetMeta; bytes: Uint8Array }>): Uint8Array`
  - `loadProject(zip: Uint8Array): { doc: MapDoc; userAssets: Map<AssetId, { meta: AssetMeta; bytes: Uint8Array }>; missing: AssetId[] }`, which throws `ProjectFormatError` when `map.json` is absent or the version is not 1.

Zip layout: `map.json` (the doc with `ground.weights` omitted), `ground/weights-0.bin`, `ground/weights-1.bin` (raw bytes; the zip deflates them), `assets/index.json` (an `AssetMeta[]`), `assets/<sha256-hex>.<png|webp>`. Embed only the `user:` assets the doc references in `objects` or `ground.slots`. Starter assets are never embedded.

- [ ] **Step 1: Write failing tests:**

```ts
test('round-trips doc, weights and referenced user assets only', () => {
  const d = createMap({ width: 3, height: 2 }); setWeights(d, 1, 1, [0,0,0,0,0,0,0,255]);
  d.objects.push(obj('o1', 'user:aaa'));
  const assets = new Map([[ 'user:aaa', ua('aaa') ], [ 'user:bbb', ua('bbb') ]]);
  const out = loadProject(saveProject(d, assets));
  expect(out.doc).toEqual(d); expect([...out.userAssets.keys()]).toEqual(['user:aaa']); expect(out.missing).toEqual([]);
});
test('missing embedded asset is reported, not thrown', () => {
  /* build zip, delete assets/aaa.png from the unzipped map, rezip → loadProject(...).missing === ['user:aaa'] */
});
test('rejects non-project zip', () => expect(() => loadProject(zipSync({ 'x.txt': strToU8('hi') }))).toThrow(ProjectFormatError));
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the code.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message `add .battlemap project save and load`.

---

### Task 6: Starter assets, asset library and folder import

**Files:**
- Create: `src/assets/noise.ts`, `src/assets/starterTextures.ts`, `src/assets/starterProps.ts`, `src/assets/library.ts`, `src/platform/types.ts`, `src/platform/web.ts`
- Test: `tests/unit/assets/noise.test.ts`, `tests/unit/assets/starterTextures.test.ts`, `tests/unit/assets/library.test.ts`

**Interfaces:**
- Produces:
  - `tileableNoise(seed: number, period: number, octaves: number): (x: number, y: number) => number`, returning values in 0..1 with `f(x+period, y) === f(x, y)` and `f(x, y+period) === f(x, y)`.
  - `STARTER_TEXTURES = ['grass','dirt','flagstone','cobblestone','wood-planks','sand','water','snow','cave-rock','mud'] as const`, and `generateTexture(kind, size = 256): Uint8ClampedArray` (RGBA, deterministic, tileable).
  - `STARTER_PROPS`: crate, barrel, table (2×1), chair, bed (1×2), rock, tree (2×2), bush, chest, door-frame, bookshelf (2×1), torch-stand, well, campfire, statue. `drawProp(ctx: CanvasRenderingContext2D, kind): void` draws at 256 px per square on a transparent canvas sized to the footprint. Each is a few vector shapes with a soft drop shadow. Plain and readable at 70 px; no fine detail.
  - `interface Platform { readonly isMac: boolean; pickFolder(): Promise<FolderRef | null>; listImages(f: FolderRef): Promise<{ path: string; group: string; name: string }[]>; readFile(path: string): Promise<Uint8Array>; saveFile(suggestedName: string, data: Uint8Array, filter: { name: string; extensions: string[] }): Promise<string | null>; openFile(filter): Promise<{ name: string; data: Uint8Array } | null>; appDataWrite(key: string, data: Uint8Array): Promise<void>; appDataRead(key: string): Promise<Uint8Array | null> }`, with `type FolderRef = { id: string; label: string }`.
  - `WebPlatform implements Platform`: `<input type=file webkitdirectory>` for folders, `<input type=file>` and anchor downloads for files, IndexedDB for app data.
  - `class AssetLibrary { constructor(platform: Platform, decode: (bytes: Uint8Array) => Promise<{ width: number; height: number } | null>); loadStarter(): Promise<void>; importFolder(f: FolderRef, category: AssetCategory, pxPerSquare = 256): Promise<{ added: number; skipped: number }>; list(category): AssetMeta[]; groups(category): string[]; get(id): AssetMeta | undefined; bytes(id): Uint8Array | undefined; addEmbedded(id, meta, bytes): void; rememberedFolders(): Promise<{ folder: FolderRef; category; pxPerSquare }[]> }`. User asset ids are `'user:' + sha256hex(bytes)` (via `crypto.subtle.digest`). Imports skip files that `decode` rejects or whose width or height is > 8192 (Review Focus 1). `group` is the subfolder path relative to the chosen folder, or `''`.

- [ ] **Step 1: Write failing tests:**

```ts
test('noise tiles on both axes', () => { const f = tileableNoise(1, 64, 4);
  for (const [x, y] of [[0,0],[3.3,7.1],[63.9,12]]) { expect(f(x+64, y)).toBeCloseTo(f(x, y), 10); expect(f(x, y+64)).toBeCloseTo(f(x, y), 10); } });
test('generateTexture is deterministic and opaque', () => { const a = generateTexture('grass'), b = generateTexture('grass');
  expect(a).toEqual(b); expect(a.length).toBe(256*256*4); for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255); });
test('textures differ by kind', () => expect(generateTexture('grass')).not.toEqual(generateTexture('water')));
test('importFolder skips bad and oversized images and groups by subfolder', async () => {
  /* fake platform listing: ok.png (group ''), sub/ok2.png (group 'sub'), notes.txt, huge.png (9000x10), broken.png;
     decode returns null for notes.txt/broken.png → result { added: 2, skipped: 3 }; groups('object') → ['', 'sub'] */ });
test('identical bytes dedupe to one asset id', async () => { /* two files same bytes → list length 1 */ });
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the code. Props are verified visually in Task 7's e2e run, not by unit tests.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message `add starter assets, asset library and web platform`.

---

### Task 7: Renderer — viewport, grid and ground blending

**Files:**
- Create: `src/render/mapRenderer.ts`, `src/render/viewport.ts`, `src/render/gridOverlay.ts`, `src/render/groundLayer.ts`, `src/app.ts`, update `src/main.ts`
- Test: `tests/unit/render/viewport.test.ts`, `tests/e2e/render.spec.ts`

**Interfaces:**
- Consumes: `MapDoc`, `AssetLibrary`, `GROUND_SLOTS`, `MASK_PX_PER_SQUARE`.
- Produces:
  - `class Viewport { constructor(screenPxPerSquare = 70); zoom: number /*0.1..8*/; offset: Vec2 /*screen px*/; screenToGrid(p: Vec2): Vec2; gridToScreen(p: Vec2): Vec2; zoomAt(screen: Vec2, factor: number): void /*keeps the grid point under the cursor fixed*/; panBy(dx, dy): void; fit(doc, screenW, screenH): void }`
  - `class MapRenderer { static create(host: HTMLElement, doc: MapDoc, lib: AssetLibrary): Promise<MapRenderer>; viewport: Viewport; setDoc(doc): void; markGroundDirty(rect?: {mx,my,w,h}): void; refresh(): void; setGridVisible(v: boolean): void; destroy(): void }`
  - `GroundLayer`: two `Texture`s built from the splat `weights` arrays (linear filtering; `markGroundDirty` re-uploads only the rect), up to eight tiled ground textures, and a fragment shader computing `Σ w_i · tex_i(uv · repeat)`. The repeat is one texture tile per 2 squares.
  - `class App { platform: Platform; library: AssetLibrary; doc: MapDoc; history: History; renderer: MapRenderer; activeTool: Tool | null; static create(host: HTMLElement, platform: Platform): Promise<App>; setDoc(doc: MapDoc): void; undo(): void; redo(): void }`. `undo` and `redo` are completed in Task 9 (pending-action handling). Expose `window.__app = app` when `import.meta.env.DEV || import.meta.env.MODE === 'test'`. Tests use it to read state and inject data.

- [ ] **Step 1: Write failing unit tests** for `Viewport`: the round trip `screenToGrid(gridToScreen(p)) ≈ p` at zoom 0.5, 1 and 3; `zoomAt` keeps the grid point under the cursor fixed; the zoom clamps to 0.1..8.
- [ ] **Step 2: Write failing e2e** `tests/e2e/render.spec.ts` (Playwright runs against `vite preview --mode test`, Chromium; the config's `webServer` starts it):
  - "fresh app shows a grass map": the canvas exists, and the screen pixel at the map centre is green-dominant (g > r and g > b).
  - "painted weights show the slot texture": via `__app`, set slot 1 = `starter:water`, set every mask pixel in squares (0..4, 0..4) to slot 1 = 255, call `markGroundDirty()`, and check the screen pixel at square (2,2) is blue-dominant.
  - "grid toggles": with `setGridVisible(false)` versus `true`, a screenshot of a grid-line pixel differs.
- [ ] **Step 3: Run** `npx vitest run tests/unit/render && npm run test:e2e -- render`. Expected: FAIL.
- [ ] **Step 4: Implement** the code.
- [ ] **Step 5: Run** again. Expected: PASS. Save a screenshot (deviceScaleFactor 1) to the scratchpad and look at it. The ground blend should look soft, not blocky.
- [ ] **Step 6: Commit** with the message `add viewport, grid overlay and blended ground renderer`.

---

### Task 8: Renderer — objects, walls, lights

**Files:**
- Create: `src/render/objectLayer.ts`, `src/render/wallLayer.ts`, `src/render/lightLayer.ts`; modify `src/render/mapRenderer.ts`
- Test: `tests/e2e/layers.spec.ts`

**Interfaces:**
- Consumes: `PlacedObject`, `Wall`, `Light`, `AssetLibrary.get/bytes`.
- Produces: `MapRenderer.setSelection(ids: string[]): void`, `MapRenderer.setPreviewWall(points: Vec2[] | null, kind: WallKind): void`, and `MapRenderer.setLightsVisible(v: boolean)`. The layer order is ground, objects (sorted by `z`), lights (additive glow), walls, selection handles, grid.
- Object size in squares = `(meta.width / meta.pxPerSquare) * scale`, centred on `pos`, rotated about its centre, mirrored when `flipX` is set. A missing asset draws a magenta square with a 1-square footprint (Review Focus 2).
- Walls are drawn as a dark 0.12-square line. Doors are a brown bar with a gap marker. Windows are a light-blue dashed line. Lights are an additive radial gradient (colour × intensity, fading to 0 at `radius`) plus a small handle icon.

- [ ] **Step 1: Write failing e2e tests:**
  - "object renders at its square": register a solid red 256 × 256 test asset via `__app.library.addEmbedded`, add an object at pos (3.5, 3.5), scale 1, set zoom so 1 square = 70 screen px with the origin at (0,0), and check that the pixel at square (3.5, 3.5) is red and the pixel at (2.5, 3.5) is not.
  - "missing asset shows placeholder": an object with asset `user:nope` gives a magenta pixel at its centre.
  - "walls and lights draw": add a wall and a light, and check a dark pixel on the wall and a brightened pixel near the light compared with before.
- [ ] **Step 2: Run** `npm run test:e2e -- layers`. Expected: FAIL.
- [ ] **Step 3: Implement** the code.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with the message `render objects, walls and lights`.

---

### Task 9: Editor tools and shortcuts

**Files:**
- Create: `src/editor/tools/tool.ts`, `brushTool.ts`, `selectTool.ts`, `wallTool.ts`, `lightTool.ts`, `panTool.ts`, `src/editor/shortcuts.ts`; modify `src/app.ts`
- Test: `tests/unit/editor/shortcuts.test.ts`, `tests/unit/editor/wallTool.test.ts`, `tests/unit/editor/brushTool.test.ts`, `tests/e2e/tools.spec.ts`

**Interfaces:**
- Consumes: `History` and the commands, `paintWeights`, `snapPoint`, `clampToMap`, `MapRenderer`, `Viewport`.
- Produces:
  - `interface Tool { id: 'brush'|'select'|'wall'|'light'|'pan'; onPointerDown(e: ToolPointer): void; onPointerMove(e: ToolPointer): void; onPointerUp(e: ToolPointer): void; onKey?(k: KeyboardEvent): boolean; cancel(): void; commitPending(): void }`, with `type ToolPointer = { grid: Vec2; button: number; shift: boolean; alt: boolean; mod: boolean }`.
  - `BrushTool { slot: number; radius: number /*squares 0.25..10, default 1.5*/; strength: number /*0..1, default 0.5*/; hardness: number /*0..1, default 0.3*/ }`. One stroke from pointer-down to pointer-up becomes exactly one `paintGround` command. Falloff is 1 inside `radius*hardness`, then smoothstep to 0 at `radius`.
  - `WallTool { kind: WallKind }`: each click adds a snapped, clamped point; Alt sets free placement; double-click or Enter finishes (needs ≥ 2 points); Esc cancels. Clicking an existing segment while the kind is door or window applies `setSegmentKind`.
  - `SelectTool`: clicking an object on the objects panel enters place mode, where a click places it. In select mode it supports click-select, Shift-click to add to the selection, drag to move (snapping the centre to half-squares unless Alt), R / Shift+R to rotate ±15°, [ and ] to scale by ×0.9 / ×1.1, F to flip, Delete/Backspace to delete, and mod+] / mod+[ to change z-order.
  - `LightTool`: a click adds a light (radius 6, `#ffd9a0`, intensity 0.8) or selects an existing one; dragging moves it.
  - `isModKey(e, isMac): boolean`, which is `metaKey` on Mac and `ctrlKey` elsewhere.
  - `SHORTCUTS`: B brush, V select, W wall, L light, Space-hold pan, G grid, mod+Z undo, mod+Shift+Z and mod+Y redo, mod+S save, mod+O open, mod+N new, mod+E export. The mouse wheel zooms at the cursor and a middle-drag pans.
  - **Undo during an action** (Review Focus 5): the App calls `tool.commitPending()` for the brush (commit the stroke, then undo it) and `tool.cancel()` for the wall tool before `history.undo()`.

- [ ] **Step 1: Write failing unit tests:**

```ts
test('mod key is meta on mac, ctrl elsewhere', () => {
  expect(isModKey({ metaKey: true, ctrlKey: false } as KeyboardEvent, true)).toBe(true);
  expect(isModKey({ metaKey: true, ctrlKey: false } as KeyboardEvent, false)).toBe(false); });
test('wall tool: two clicks + Enter adds one snapped wall', () => { /* clicks at (1.05,1.1),(4.4,1.02) → wall points [(1,1),(4.4,1)] */ });
test('wall tool: clicks outside map are clamped', () => { /* 10x10 map, click (12,3) → point (10,3) */ });
test('wall tool: Esc / undo mid-wall leaves no history entry', () => { /* 1 click, cancel → history.canUndo() false */ });
test('brush: one stroke = one undo step, undo mid-stroke commits then undoes', () => {
  /* down, 5 moves, (no up) app.undo() → weights equal original, canRedo() true */ });
test('brush paints only within radius', () => { /* radius 1 at (5,5): mask pixel at (5,5) changed, at (7,5) unchanged */ });
```

- [ ] **Step 2: Write failing e2e** `tests/e2e/tools.spec.ts`: drag-painting water turns the centre pixel blue, and mod+Z reverts it; drawing a wall by clicks then Enter gives `__app.doc.walls.length === 1`; placing an object from the panel, pressing R and dragging changes `pos` and `rotation`.
- [ ] **Step 3: Run** the unit and e2e tests. Expected: FAIL.
- [ ] **Step 4: Implement** the code.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** with the message `add brush, select, wall, light and pan tools with shortcuts`.

---

### Task 10: UI shell, new-map dialog, save/open and autosave

**Files:**
- Create: `src/ui/toolbar.ts`, `src/ui/assetPanel.ts`, `src/ui/propertiesPanel.ts`, `src/ui/dialogs.ts`, `src/ui/styles.css`, `src/project/autosave.ts`; modify `src/app.ts`, `index.html`
- Test: `tests/unit/project/autosave.test.ts`, `tests/e2e/ui.spec.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - **Layout:** a top toolbar (New, Open, Save, Export, Undo, Redo, tool buttons, grid toggle), a left asset panel (Ground / Objects tabs, group list, thumbnails, and an "Add folder…" button that asks for the category and the art's pixels per square, default 256), a right properties panel showing the active tool's settings or the selection's properties, and the canvas in the centre. Plain DOM and CSS, no framework.
  - **Ground tab:** shows the 8 slots. Clicking a ground asset assigns it to the selected slot. A slot that is in use and gets reassigned shows a confirmation, because it repaints the map.
  - `showNewMapDialog(): Promise<{ name: string; width: number; height: number } | null>` (defaults "Untitled map", 30, 20; inputs limited to 1..100).
  - `class Autosaver { constructor(platform: Platform, getSnapshot: () => Uint8Array, isDirty: () => boolean, intervalMs = 60_000); start(): void; stop(): void; tick(): Promise<boolean>; static restore(platform): Promise<Uint8Array | null>; clear(): Promise<void> }`. It writes key `autosave.battlemap`. On launch, if an autosave exists, the app asks "Restore unsaved map?".
  - Window title: `Map Maker — <name>`, with ` •` when dirty. Leaving with unsaved changes prompts first.

- [ ] **Step 1: Write failing unit tests** for `Autosaver`: `tick()` writes only when dirty, `restore` returns the last write, and `clear` removes it (using a fake platform).
- [ ] **Step 2: Write failing e2e** `tests/e2e/ui.spec.ts`: New map 12 × 9 gives a doc of 12 × 9; Save then Open (WebPlatform with downloads intercepted via Playwright's `download` event, then the file uploaded back) restores an identical doc; the asset panel lists 10 starter ground textures and 15 starter props.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** the code.
- [ ] **Step 5: Run.** Expected: PASS. Take a screenshot of the full UI (deviceScaleFactor 2) to show the user.
- [ ] **Step 6: Commit** with the message `add UI shell, dialogs, save/open and autosave`.

---

### Task 11: Export pipeline

**Files:**
- Create: `src/export/imageExport.ts`, `src/export/exportFlow.ts`; modify `src/ui/dialogs.ts`, `src/app.ts`
- Test: `tests/e2e/export.spec.ts`

**Interfaces:**
- Consumes: `MapRenderer` internals (ground and object layers only), `exportPixelSize`, `checkDimensions`, `checkFileSize`, `largestAllowedPpg`, `buildUvtt`, `serializeUvtt`, `Platform.saveFile`.
- Produces:
  - `renderMapImage(doc, lib, ppg): Promise<HTMLCanvasElement>`. It renders the ground and objects only (no grid, lights, walls or selection) in tiles of ≤ 4096 px through an offscreen Pixi renderer, composited into one 2D canvas of exactly `exportPixelSize`.
  - `encodeImage(canvas, format: 'png' | 'webp', quality = 0.9): Promise<Uint8Array>`.
  - `runExport(app, opts: { kind: 'uvtt' | 'image'; ppg: number; format: 'png' | 'webp' }): Promise<ExportResult>`, with `type ExportResult = { saved: string | null; issues: ExportIssue[]; width: number; height: number; bytes: number }`.
  - **Export dialog:** a choice of "Roll20 file (.uvtt) — image + walls + lights" (default) or "Image only", plus the ppg (70 default / 140 / 175) and the format (PNG default / WebP). It shows the pixel size live; blocking issues disable Export and offer "Use 140 px". After encoding, a non-blocking file-size warning offers "Switch to WebP" or "Use 70 px" or "Export anyway". For image-only exports, the success message shows "In Roll20, set the page size to W × H squares".

- [ ] **Step 1: Write failing e2e** `tests/e2e/export.spec.ts`:
  - "exported image is exactly width×ppg by height×ppg" for 70, 140 and 175 on a 6 × 4 map (decode the PNG in the test with `pngjs`).
  - "object lands on its exact pixels": a red 256 px asset at pos (3.5, 2.5); at each ppg, pixel `(3*ppg + 2, 2*ppg + 2)` is red and `(3*ppg - 2, 2*ppg + 2)` is not.
  - "grid, walls and lights are not baked": add a wall and a light; the export's pixels along the wall equal those from an export without them.
  - "uvtt export embeds the same image and walls in grid units": parse the saved .uvtt, check that `resolution.pixels_per_grid === ppg`, that the decoded `image` dimensions match, and that `line_of_sight` equals the doc's walls.
  - "100×100 at 175 is blocked with offer of 140" (Review Focus 3), checked through the dialog state via `__app`.
- [ ] **Step 2: Run** `npm run test:e2e -- export`. Expected: FAIL.
- [ ] **Step 3: Implement** the code.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Regenerate the Roll20 sample from the real app.** Export a small map (one room, door, window, light) to `samples/app-export.uvtt`, commit it, and ask the user to upload it to Roll20 Free and confirm alignment, as in Task 3.
- [ ] **Step 6: Commit** with the message `add image and Roll20 UVTT export with size checks`.

---

### Task 12: Tauri desktop platform and installers

**Files:**
- Create: `src/platform/tauri.ts`, `.github/workflows/build.yml`; modify `src/main.ts`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`
- Test: `tests/unit/platform/tauri.test.ts` (with mocked `@tauri-apps/*` modules)

**Interfaces:**
- Consumes: `Platform`.
- Produces: `TauriPlatform implements Platform` using `plugin-dialog` (`open({ directory: true })` and `save()`) and `plugin-fs` (`readDir` recursive walk, `readFile`, `writeFile`, with `BaseDirectory.AppData` for app data). `isMac` comes from `navigator.userAgent`. `main.ts` picks `TauriPlatform` when `'__TAURI_INTERNALS__' in window`, else `WebPlatform`. The capabilities grant dialog plus fs read on user-picked paths, and fs write on save paths and AppData. Window: 1400 × 900, minimum 1024 × 700, title "Map Maker".

- [ ] **Step 1: Write failing unit tests:** `listImages` walks subfolders and returns only `.png`, `.webp`, `.jpg` and `.jpeg` (case-insensitive) with the right `group`; `pickFolder` returns `null` when the dialog is cancelled.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the code.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Add `build.yml`.** It runs on `workflow_dispatch` and `v*` tags. The matrix is `macos-latest` (`--target universal-apple-darwin`) and `windows-latest`, using `tauri-apps/tauri-action@v0` with no signing secrets. It uploads the `.dmg` and the `.msi`/`.exe` as workflow artifacts; on tags it creates a draft GitHub Release.
- [ ] **Step 6: Push and trigger** with `gh workflow run build.yml`, then check `gh run list --workflow build.yml`. Expected: both jobs succeed and the artifacts are listed. Fix and repeat until they are green.
- [ ] **Step 7: Commit** with the message `add Tauri platform and Mac/Windows installer builds`.

---

### Task 13: End-to-end smoke test, performance check and handoff

**Files:**
- Create: `tests/e2e/smoke.spec.ts`, `tests/e2e/perf.spec.ts`, `README.md`

- [ ] **Step 1: Write** `smoke.spec.ts`: new map → paint two textures → place 3 props → draw a room with a door and a window → add a light → save → reopen → export .uvtt → parse it and check 1 door, 1 window, 1 light, the walls, and the image size.
- [ ] **Step 2: Write** `perf.spec.ts`: on a 50 × 50 map, 200 brush pointer moves give an average handler + render time < 16 ms per move, measured with `performance.now()` around dispatch plus `requestAnimationFrame`. Dragging an object with 300 objects placed gives an average < 16 ms. If headless CI cannot meet this, log the numbers and loosen the threshold to 33 ms with a comment, and report the numbers to the user.
- [ ] **Step 3: Run** `npm run test:e2e`. Expected: all PASS.
- [ ] **Step 4: Write** `README.md`: what the app is, how to run it (`npm run dev`, `npm run tauri dev`), how to get the installers (the Actions artifacts), how to bypass the unsigned-app warning on Mac (right-click → Open) and Windows (More info → Run anyway), how to import into Roll20 (the Page Menu UVTT upload, per the Task 3 results), and how to add your own art folders.
- [ ] **Step 5: Commit and push** with the message `add smoke and performance tests, README`.
