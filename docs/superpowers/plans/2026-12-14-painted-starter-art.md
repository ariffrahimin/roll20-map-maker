# Painted Starter Art Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the code-drawn starter textures and props with a hand-painted, Gemini-generated set shipped as image files. Some props get several versions, and the app draws prop shadows that always fall down-right.

**Architecture:** A dev-only script (`tools/art/`) generates and cleans the images, which are committed under `src/assets/starter/` together with a manifest. The app reads them through a new `src/assets/starterArt.ts` (Vite glob plus manifest), in place of the code generators. Versions are resolved per placed object or scatter instance from a stable hash, or from a stored `variant`. A shadow layer under the object and scatter layers draws a pre-blurred silhouette per image.

**Tech Stack:** TypeScript, PixiJS 8 (WebGL2), Vite, Vitest, Playwright, Tauri 2; Node + `sharp` (devDependency) for the art script; Gemini `generateContent` API (model `gemini-3-pro-image`).

**Spec:** `docs/superpowers/specs/2026-12-14-painted-starter-art-design.md`

## Global Constraints

**Ids and footprints**
- Starter ids are unchanged: textures `starter:{grass,dirt,flagstone,cobblestone,wood-planks,sand,water,snow,cave-rock,mud}`; props `starter:{crate,barrel,table,chair,bed,rock,tree,bush,chest,door-frame,bookshelf,torch-stand,well,campfire,statue}`.
- Prop footprints (w×h squares) are unchanged: tree 2×2; table and bookshelf 2×1; bed 1×2; all others 1×1.
- Prop versions: tree 3, bush 3, rock 3, crate 2, barrel 2, every other prop 1. The count is read from the files present, never from code.

**Files and sizes**
- File names in `src/assets/starter/`:
  - texture `<kind>.webp`;
  - single-version prop `<kind>.webp`;
  - multi-version prop `<kind>-1.webp` … `<kind>-N.webp`.
- Plus `manifest.json`.
- Textures: opaque WebP, **1536 × 1536 px at 256 px per square** (a tile spans 6 × 6 squares), mipmapped on the GPU. This is the spec's allowed 1536 fallback, because 2048² plus mipmaps (21.3 MB) breaks the 16 MB-per-texture budget, while 1536² plus mipmaps is 12.6 MB.
- Ground detail scale matches the approved reference: a clover or flower patch is about the size of a 1×1 crate.
- Props: WebP with alpha, nominal 256 px per square (footprint × 256), no baked shadow, transparent at the image border. The door frame's left and right edges are exempt.

**Shadows**
- Starter props only, on screen and in export.
- Offset `(+0.04, +0.05) × max(w, h)` squares of the drawn footprint, in map space (down-right whatever the rotation or flip).
- Gaussian-like blur of radius `0.03 × max(w, h)` squares; black at 50% opacity.
- Imported or embedded art gets no shadow.

**Generation**
- Shared style prompt, verbatim: `Hand-painted digital illustration in the style of a premium fantasy tabletop RPG battle map asset: painterly brush strokes, rich but natural colours, soft top-left lighting, subtle texture detail.`
- Spending limit: at most **100 Gemini image calls** in total, counted in `tools/art/.calls.log` (gitignored). The script refuses call 101 unless `--allow-over` is passed, and the owner must approve going over.
- Key handling: send `x-goog-api-key` only if `GEMINI_API_KEY` is set (in cloud sessions the proxy injects it). Never write the key anywhere.

**Platform and docs**
- macOS minimum: `bundle.macOS.minimumSystemVersion = "11.0"` in `src-tauri/tauri.conf.json`.
- README credit line, verbatim: `The starter art is AI-generated with Google Gemini and painted to one style; your own art packs work alongside it.`

**Commits and E2E runs**
- Commit identity:
  `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit …`
- Every commit message ends with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`.
- E2E runs: `npx vite build --mode test`, then `pkill -f "vite preview --mode test"`, then `npx playwright test --trace off`.

## Review Focus

1. **An old map whose objects have no `variant`, including multi-version starter props.** Each shows its automatic version, never magenta, and the same version every time it opens. *(Task 5: `objects without a variant show a stable automatic version`.)*
2. **A file with a garbage `variant`** (`"2"`, `-1`, `1.5`, `99`, `null`). It loads without error and falls back to the automatic pick. *(Task 5: `a bad variant falls back to the automatic version`.)*
3. **Zoomed all the way out over a large painted area.** No shimmer when panning by a fraction of a pixel. *(Task 4: `zoomed-out painted ground doesn't shimmer`.)*
4. **Export at 175 px per square of a rotated, flipped forest.** Shadows fall down-right in the export exactly as on screen. *(Task 6: `export shadows match the screen`.)*
5. **A commissioned replacement with a different pixel size, or an extra version file.** The app picks up the size from the manifest and the count from the files, with no code change. *(Task 4: `sizes come from the manifest and version counts from the files`.)*

---

### Task 1: Rendering tests stop depending on starter-art colours

**Files:**
- Modify: `tests/e2e/paths.spec.ts`, `tests/e2e/borders.spec.ts`, `tests/e2e/export.spec.ts`, `tests/e2e/render.spec.ts`, `tests/e2e/helpers.ts`, and any other e2e spec that compares rendered colours of a `starter:` texture or prop.

**Interfaces:**
- Produces: `addSolidGround(page, id: string, color: string): Promise<void>` in `tests/e2e/helpers.ts`. It is like `addSolidAsset`, but with category `'ground'`, a 256 × 256 image at `pxPerSquare: 128`, and repeat addressing (the existing cache path already sets repeat).

- [ ] **Step 1:** List every e2e assertion that depends on what a starter image looks like: colour equality or difference, "darker" or "between" comparisons, magenta checks on starter props. Write the list into the task report.

- [ ] **Step 2:** Rewrite each one that tests rendering logic to use solid assets made with `addSolidGround` / `addSolidAsset`. Use distinct, saturated colours (for example `#2f7d32` for "grass", `#8d5a2b` for "dirt", `#2b5d8d` for "water", `#9e9e9e` for "cobblestone") and keep each test's original intent and thresholds. Tests whose point is starter art itself (that it loads, isn't magenta, has the right ids) keep `starter:` ids.

- [ ] **Step 3: Prove the rewritten tests still fail when their logic breaks.** For two of them (the soft-edge test and the river-bank test), temporarily break the behaviour they guard and confirm they fail. Record the evidence, then revert.

- [ ] **Step 4:** Run the full suite (`npx tsc --noEmit && npx vitest run`, then the e2e command). Expected: all pass, same counts as before (322 unit / 106 e2e).

- [ ] **Step 5:** Commit: "Tests: check rendering with solid test colours, not starter art".

---

### Task 2: The art generation script

**Files:**
- Create: `tools/art/generate.ts`, `tools/art/pieces.ts`, `tools/art/clean.ts`, `tools/art/sheet.ts`, `tools/art/README.md`
- Modify: `package.json` (devDependency `sharp`; script `"art": "tsx tools/art/generate.ts"`), `.gitignore` (`tools/art/.calls.log`, `tools/art/out/`)
- Test: `tests/unit/art/clean.test.ts`

**Interfaces:**
- Produces, in `tools/art/pieces.ts`:
  - `type Piece = { name: string; kind: 'texture' | 'prop'; footprint: { w: number; h: number }; versions: number; key?: 'magenta' | 'green'; prompt: string; edgeToEdge?: boolean }`;
  - `PIECES: Piece[]`, with the 10 textures and 15 props. The versions and footprints are as in Global Constraints. `door-frame` has `edgeToEdge: true`. `key` is `'green'` for any prop with purple or pink in it, otherwise `'magenta'`. Crate, barrel and chest prompts say closed lid.
- Produces, in `tools/art/clean.ts` (pure functions over `{ width, height, data: Uint8Array /* RGBA */ }`):
  - `makeSeamless(img): Img`
  - `evenOut(img): Img`
  - `seamScore(img): { edge: number; interior: number }`: mean absolute RGB difference across the wrap seam (last column to first column, and last row to first row) versus the mean across adjacent interior columns and rows.
  - `patchScore(img): number`: the largest |block mean luminance − tile mean luminance| / tile mean, over an 8 × 8 grid of blocks.
  - `keyOut(img, key: 'magenta' | 'green'): Img`: alpha from distance to the key colour, with colour spill removed on edge pixels.
  - `fitToFootprint(img, footprint, edgeToEdge: boolean): Img`: trims transparent margins and scales to `footprint × 256` px, centred. With `edgeToEdge`, it stretches horizontally to touch the left and right edges.
- Produces, as script behaviour:
  - `npm run art -- [--only name,name] [--allow-over]` calls Gemini once per missing or re-rolled piece and version, and logs each call to `.calls.log`;
  - it writes cleaned output to `tools/art/out/`, `tools/art/out/sheet.png` (each texture 3 × 3, each prop and version on a grass tile, and a sample map), and `tools/art/out/manifest.json`;
  - manifest entries are `{ file, id, version, width, height, source: 'generated', model, prompt, key? }`.

- [ ] **Step 1: Write failing tests** in `clean.test.ts` on synthetic images (no network):
  - `makeSeamless removes a hard seam`: on a horizontal gradient tile, `seamScore(out).edge <= 1.5 * seamScore(out).interior`, and the input fails that.
  - `evenOut flattens a bright patch`: an image with one block +40% brighter has `patchScore > 0.12` before and `<= 0.12` after.
  - `keyOut leaves no key colour and no fringe`: a red disc on magenta. After `keyOut`, no pixel with alpha > 0 is within RGB distance 60 of `#ff00ff`, and the disc centre keeps alpha 255.
  - `keyOut with green spares purple`: a purple disc on green keeps its hue.
  - `fitToFootprint centres and keeps the border clear`: a 2 × 1 footprint gives 512 × 256 with alpha 0 on every border pixel.
  - `edgeToEdge touches left and right only`: alpha > 0 in column 0 and the last column, 0 in the first and last rows.
- [ ] **Step 2:** Run `npx vitest run tests/unit/art/clean.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `clean.ts`, `pieces.ts`, `sheet.ts` and `generate.ts`.
  - Gemini request: `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent` with body `{contents:[{parts:[{text}]}], generationConfig:{responseModalities:["IMAGE"], imageConfig:{aspectRatio, imageSize?}}}`. The image is the first `inlineData` part.
  - Use aspect `1:1` for 1 × 1 and 2 × 2 pieces and `16:9` for 2 × 1 / 1 × 2 (crop to fit). Textures use `imageSize: "2K"`, then downscale to 1536.
  - Prompts are the style prompt, then the piece prompt, then for textures: `Seamless tileable top-down ground texture … fills the square edge to edge, even lighting, the area shown is about six by six battle-map squares` (tune the area wording to hit the detail scale). For props: `… seen from directly above (top-down orthographic view, as on a battle map), centred, on a flat solid <key> background, no cast shadow, nothing else in the image`.
  - The script fails a texture whose `seamScore`/`patchScore` misses the Step 1 bounds after cleaning, and a prop that still has key colour, rather than writing it.
- [ ] **Step 4:** Run `npx tsc --noEmit && npx vitest run`. Expected: all pass.
- [ ] **Step 5:** Commit: "Art: generation and clean-up script for the starter set".

---

### Task 3: Generate the set, owner approval, commit the art

**Files:**
- Create: `src/assets/starter/*.webp` (10 textures + 25 prop images) and `src/assets/starter/manifest.json`
- Test: `tests/unit/art/starterFiles.test.ts`

**Interfaces:**
- Consumes: Task 2's script, `PIECES` and the score functions.
- Produces: the committed files and manifest, in the exact shape of Task 2's manifest, with `file` relative to `src/assets/starter/`.

- [ ] **Step 1: Write failing tests** in `starterFiles.test.ts`. They read the folder with `sharp`.
  - `every starter piece has its files`: each `PIECES` entry has one file, or `versions` numbered files.
  - `manifest sizes match the files`: every entry's width and height equal the real image size.
  - `props fit their footprint`: width/height equals w/h, and width/w ≥ 256.
  - `textures are 1536 square and tile`: 1536 × 1536, `seamScore.edge <= 1.5 × interior`, and `patchScore <= 0.12`.
  - `props are clean cut-outs`: alpha 0 on the border (door frame: top and bottom rows only), and no pixel with alpha > 0 within RGB distance 60 of its manifest key colour.
  - `the set stays under 30 MB`: the folder's total size is ≤ 30 MB.
- [ ] **Step 2:** Run it. Expected: FAIL (no files).
- [ ] **Step 3:** Run `npm run art` and re-roll named pieces (`--only`) until every piece passes the checks and, by eye against `tools/art/reference/preview.png`, matches the approved style, camera angle and detail scale. Stay within 100 calls; if more are needed, stop and report BLOCKED with the call count.
- [ ] **Step 4: OWNER APPROVAL CHECKPOINT.** Report with status `NEEDS_CONTEXT`, giving the path of `tools/art/out/sheet.png` and the number of calls used. Do not copy anything into `src/assets/starter/` until the controller relays the owner's approval, or a list of pieces to re-roll; re-roll those, then repeat this step.
- [ ] **Step 5:** After approval, copy the output and manifest into `src/assets/starter/`, and run `npx vitest run tests/unit/art/starterFiles.test.ts`. Expected: PASS.
- [ ] **Step 6:** Commit: "Art: painted starter set (approved)".

---

### Task 4: The app loads the painted art

**Files:**
- Create: `src/assets/starterArt.ts`
- Modify: `src/assets/library.ts`, `src/render/textures.ts`, `src/ui/thumbnails.ts`, `src/render/groundShader.ts`, `src/render/pathShader.ts`, `src/render/groundLayer.ts`, `src/render/pathLayer.ts` (only if the sampling change needs it), `src-tauri/tauri.conf.json`, `README.md`
- Delete: `src/assets/starterTextures.ts`, `src/assets/starterProps.ts`, `tests/unit/assets/starterTextures.test.ts`; also `src/assets/noise.ts` and `tests/unit/assets/noise.test.ts` if nothing else imports them.
- Test: `tests/unit/assets/starterArt.test.ts`, `tests/unit/assets/library.test.ts`, `tests/e2e/starterArt.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: Task 3's files and manifest.
- Produces, in `src/assets/starterArt.ts`:
  - `STARTER_TEXTURES: readonly string[]` (the 10 kinds);
  - `STARTER_PROPS: Record<string, { w: number; h: number; label: string }>` (labels as today);
  - `starterVersions(id: AssetId): number` (0 for a non-starter id);
  - `starterImageUrl(id: AssetId, version: number): string | undefined` (version is 0-based);
  - `starterSize(id: AssetId, version: number): { width: number; height: number } | undefined` (from the manifest).
  - Counts come from `import.meta.glob('./starter/*.webp', { eager: true, query: '?url', import: 'default' })`.
- Produces, in `src/render/textures.ts`: `TextureCache.get(id: AssetId, version = 0): Promise<Texture>` and `peek(id, version = 0)`. The cache key is `${id}#${version}`. Starter textures load from their URL with repeat addressing and mipmaps; starter props load from their URL.
- Produces, in `AssetLibrary.loadStarter`:
  - texture meta `{ pxPerSquare: 256, width: 1536, height: 1536 }`, both values from the manifest;
  - prop meta `{ width, height }` from version 1 in the manifest, and `pxPerSquare = width / footprint.w`.

- [ ] **Step 1: Write failing tests:**
  - `starterArt.test.ts`:
    - `sizes come from the manifest and version counts from the files`: `starterVersions('starter:tree') === 3`, `'starter:crate' === 2` and `'starter:well' === 1`; `starterSize('starter:table', 0)` matches the manifest; unknown ids give 0/undefined.
    - `every starter id has a url for each version`.
  - `library.test.ts`: `starter metas keep footprints`, i.e. `width/pxPerSquare` and `height/pxPerSquare` equal the footprint for all 15 props, and textures give 6 squares per tile.
  - `tests/e2e/starterArt.spec.ts`:
    - `every starter texture and prop draws, none magenta`: paint each texture and place each prop, then read pixels.
    - `zoomed-out painted ground doesn't shimmer`: on a 100 × 100 grass map at minimum zoom, pan by 0.5 screen px. The mean absolute RGB difference over a 200 × 200 px region is < 8. Record the value measured with mipmaps disabled, which must exceed 8, as evidence the test can fail.
  - `perf.spec.ts`: `painted textures in all 8 slots keep painting responsive`, using the existing measure pattern, with an added time per move < `ADDED_MS`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Mipmaps: set `autoGenerateMipmaps: true` on starter texture sources.
  - The ground and path shaders must sample with `textureGrad(tex, uv, dFdx(uv), dFdy(uv))`, using derivatives of the tile coordinate computed in uniform control flow (before any branch), so mipmapped sampling is defined inside branches. Update the comment in `pathShader.ts` that says textures have no mipmaps.
  - Thumbnails use the first version's URL.
  - Set the macOS minimum to 11.0.
  - README: replace the "all drawn by the app itself" wording with a description of the painted set, and add the credit line.
  - Remove the generators.
- [ ] **Step 4:** Run the full suite: tsc, vitest, then the e2e command. Expected: all pass.
- [ ] **Step 5:** Commit: "Starter art: load the painted set".

---

### Task 5: Prop versions

**Files:**
- Create: `src/model/variants.ts`
- Modify: `src/model/types.ts` (`PlacedObject.variant?: number`), `src/render/objectLayer.ts`, `src/render/scatterLayer.ts`, `src/editor/tools/scatterTool.ts` (`breakApart`), `src/ui/propertiesPanel.ts`, `src/project/projectFile.ts` (drop an invalid `variant` on load)
- Test: `tests/unit/model/variants.test.ts`, `tests/unit/project/projectFile.test.ts`, `tests/unit/editor/scatterTool.test.ts`, `tests/e2e/versions.spec.ts`

**Interfaces:**
- Consumes: `starterVersions` (Task 4); `TextureCache.get/peek(id, version)` (Task 4).
- Produces, in `src/model/variants.ts`: `versionOf(asset: AssetId, owner: string, stored?: unknown): number`. It returns the 0-based version to draw:
  - `stored` when it is an integer with `0 ≤ stored < starterVersions(asset)`;
  - otherwise `hashString(owner) % count`, where `count = max(1, starterVersions(asset))`.
- `owner` is the object id for placed objects, and `` `${areaId}:${key}` `` for scatter instances.
- `variant` on a `PlacedObject` is the 0-based version. The panel shows it 1-based.
- `dressSprite` gains a `version` parameter, and callers pass `versionOf(...)`.
- Panel: when exactly one starter object with more than one version is selected, a row shows `Version {n} of {count}` with buttons `[data-object-version="prev"]` and `[data-object-version="next"]`. They wrap around, and each click is one `updateObject` step `{ variant }`.

- [ ] **Step 1: Write failing tests:**
  - `variants.test.ts`:
    - `objects without a variant show a stable automatic version`: same owner → same result; 100 owners spread over all 3 tree versions.
    - `a bad variant falls back to the automatic version`: `"2"`, `-1`, `1.5`, `99` and `null` all equal the automatic pick.
    - `a stored variant wins`.
    - `single-version and imported assets are version 0`.
  - `projectFile.test.ts`: `variant round-trips`, and `an invalid variant is dropped on load` (the object loads without the key).
  - `scatterTool.test.ts`: `break apart keeps each prop's version`. Each new object's `variant` equals `versionOf(asset, \`${areaId}:${key}\`)` of the instance it came from.
  - `versions.spec.ts`:
    - `the version arrows change the drawn image as one undo step`;
    - `reshuffle-free edits keep scatter versions`: cutting a clearing leaves the versions of the props that stay unchanged.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `hashString` is a small stable string hash (FNV-1a, 32-bit). Use it, not `Math.random`.
- [ ] **Step 4:** Run the full suite. Expected: all pass.
- [ ] **Step 5:** Commit: "Starter art: prop versions".

---

### Task 6: Shadows drawn by the app

**Files:**
- Create: `src/render/propShadows.ts`
- Modify: `src/render/objectLayer.ts`, `src/render/scatterLayer.ts`, `src/render/mapRenderer.ts`, `src/export/imageExport.ts`, `src/render/textures.ts`
- Test: `tests/unit/render/propShadows.test.ts`, `tests/e2e/shadows.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: `TextureCache` (Task 4), `versionOf` (Task 5), `objectFootprint`.
- Produces, in `src/render/propShadows.ts`:
  - `blurAlpha(alpha: Uint8Array, w: number, h: number, radiusPx: number): Uint8Array`: separable box blur, 3 passes, in JS. Don't use canvas `ctx.filter`, because WebKit on macOS 11 lacks it.
  - `shadowPlacement(o: { pos: Vec2; rotation: number; flipX: boolean }, footprint: { w: number; h: number }): { x: number; y: number; rotation: number; flipX: boolean }`: the prop's own rotation and flip, with the position offset by `(0.04, 0.05) × max(w, h)` squares in map space.
- `TextureCache.shadow(id, version): Promise<Texture>` returns a cached black-at-50% silhouette texture, with padding equal to the blur radius. It returns `null` for non-starter assets.
- Each of ObjectLayer and ScatterLayer owns a shadow `Container` drawn beneath its props. Shadows are hidden whenever their prop sprite is hidden. Export builds the same layers, so it gets shadows unchanged.

- [ ] **Step 1: Write failing tests:**
  - `propShadows.test.ts`:
    - `the shadow offset is down-right at any rotation or flip`: at 0°, 90°, 180°, 270° and flipped, `x − pos.x ≈ 0.04 × size` and `y − pos.y ≈ 0.05 × size`.
    - `blurAlpha spreads a hard edge over the radius and keeps the total`.
  - `shadows.spec.ts`:
    - `a starter prop casts a shadow down-right, an imported one doesn't`: compare pixels just beyond the bottom-right and top-left of a lone crate on a solid ground. Down-right is darker than the ground and top-left is not. A solid imported asset has neither.
    - `a rotated prop's shadow still falls down-right` (90° and 270°).
    - `export shadows match the screen`: a small rotated and flipped forest exported at 175 px/square matches the screen within the existing export comparison tolerance.
  - `perf.spec.ts`: the existing forest idle and drag checks still pass with shadows (no new test; they must stay green locally).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the full suite. Expected: all pass, including the forest perf checks under `ADDED_MS` locally.
- [ ] **Step 5:** Commit: "Starter art: shadows drawn by the app".
