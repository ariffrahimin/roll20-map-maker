# Painted starter art — design

## Intent

Map Maker's starter art (10 ground textures, 15 props) is drawn by the app's own code from shapes and noise. It is clean but flat, and the owner's verdict is that it doesn't look good enough. The goal is a hand-painted look in the spirit of Canvas of Kings, so a GM can make a good-looking map out of the box without hunting for art first.

This round raises the **quality** of the existing set. It does not add new kinds of things.

The art is generated with Google's Gemini image model (Nano Banana Pro) and treated as a **replaceable placeholder**: the owner may later commission an artist, whose images must drop into the same places with no code changes.

The style was approved from three test pieces: a meadow-grass tile, a top-down oak tree and a wooden crate. They were generated with the style prompt in "Generating the art" and are kept as the style reference in `tools/art/reference/` (`grass.png`, `tree.png`, `crate.png`, and `preview.png` showing them placed together).

## Goals

- Every starter texture and prop is replaced by a painted image in one consistent style. The ids stay the same (`starter:grass`, `starter:tree`, …), so existing maps, Scatter presets, path styles, the Rooms floor default and saved files upgrade automatically.
- Ground textures tile seamlessly, with no visible edges and no obvious repeating bright or dark spots.
- Props are clean cut-outs. The app draws their soft drop shadow, always toward the bottom-right, matching the look of the test pieces placed on grass.
- Some props come in several **versions**, so forests, rock fields and stacks of crates don't look stamped.
- The art ships inside the app. It works offline, needs no key, and is never embedded in saved `.battlemap` files.
- The art can be regenerated or replaced piece by piece: by re-running the generation script for named pieces, or by dropping in a commissioned image with the same name.

## Non-goals

- New kinds of textures or props (towns, ruins, walls-as-art, …).
- Generating art inside the app, or any GM-facing use of Gemini.
- Sharing or downloading art packs.
- Changing how user-imported art works.

## Anti-goals (failure even if it "works")

- Visible tile seams or an obvious repeating pattern on large grass, dirt or water areas.
- Halos, fringes or leftover background colour around props (the test tree's pale fringe came from cutting it off white).
- A mixed set where some pieces clearly look like a different style or a different camera angle. Every prop must be straight top-down, as on a battle map.
- Shimmer or sparkle on painted ground when zoomed out, or blurry art when exported at 175 px per square.
- A Gemini API key, or any credential, committed to the repository.

## Constraints

- The app is Tauri 2 + TypeScript + PixiJS 8. Starter art is loaded through `AssetLibrary.loadStarter` (`src/assets/library.ts`), `TextureCache.load` (`src/render/textures.ts`) and `src/ui/thumbnails.ts`. All three currently call the code generators in `src/assets/starterTextures.ts` and `src/assets/starterProps.ts`; those generators are removed.
- **Footprints stay the same:**
  - tree 2×2;
  - table, bookshelf 2×1;
  - bed 1×2;
  - every other prop 1×1.

  Placed objects in existing maps must keep their size on the grid.
- **Ground textures tile in map space.** The ground and path shaders repeat a texture every `meta.width / meta.pxPerSquare` squares. Today that is 256 px at 128 px per square, so 2 squares per tile.
- **Export goes up to 175 px per square**, so art must hold up at that density.
- **Installer growth:** aim for at most about 30 MB added.
- **GPU memory:** a map can use up to 8 ground slots plus path textures. Painted textures must not push GPU memory into trouble on a laptop. Aim for at most 16 MB per texture on the GPU, including any mipmaps.
- **Gemini key handling:** in cloud sessions the key is injected by the environment's network proxy on requests to `generativelanguage.googleapis.com`. Locally, the generation script reads it from an environment variable (`GEMINI_API_KEY`) and sends it as `x-goog-api-key`. It is never written to disk by the script.
- **Licensing note:** the README credits the starter art as AI-generated with Google Gemini. The owner checks Google's terms before selling the app. This is not a build step.

## Approaches considered

1. **Generate once ahead of time, ship the images in the app (chosen).** A generation script in the repository makes and cleans the images; the results are committed and bundled.
   - Pros: offline, no key for GMs, and later commissioned art drops in.
   - Cost: a larger installer.
2. **Generate inside the app on demand.** Every GM would need their own Gemini key and pay per image. This is a possible later feature, not a starter set.
3. **Download the art on first launch.** This needs a server, and breaks the app's fully-offline behaviour.

The owner chose approach 1. They also chose Gemini-generated art over commissioning an artist for now, and approved the style from the test pieces.

## The set

**Ground textures (10):** grass, dirt, flagstone, cobblestone, wood-planks, sand, water, snow, cave-rock, mud. Same names, same meaning as today.
- Grass is a meadow with sparse small flowers, as in the test piece.
- Water reads as calm, shallow-to-medium water seen from above.
- Flagstone and cobblestone are distinct: large irregular slabs versus small rounded stones.

**Props (15), with versions:**

| Prop | Footprint | Versions |
|---|---|---|
| Tree | 2×2 | 3 (different canopy shapes; one may be a darker conifer-like tree) |
| Bush | 1×1 | 3 |
| Rock | 1×1 | 3 |
| Crate | 1×1 | 2 (closed lid) |
| Barrel | 1×1 | 2 (closed lid) |
| Table, Chair, Bed, Chest, Door frame, Bookshelf, Torch stand, Well, Campfire, Statue | as today | 1 each |

That makes 10 textures and 25 prop images.

## Versions

- A prop with several images is still **one asset** with one id and one tile in the asset panel. The tile shows version 1.
- A placed object gets a version **automatically**, from a stable hash of its object id. Placing several trees by hand therefore gives a mix without any extra step.
- The selected object's panel shows the version, for example "Version 2 of 3", with previous/next arrows. Choosing a version stores it on the object as an optional `variant` number, saved in the file. A missing or out-of-range `variant` falls back to the automatic pick.
- **Scatter instances** take their version from the same kind of stable hash of the instance's candidate key. Re-placing, cutting or reshuffling never changes the version of a prop that stays.
- **Break apart** keeps each prop's look: the new objects get the version the instance showed.
- **Existing maps:** objects with no `variant` show the automatic pick. A map made before this change may therefore show tree version 2 or 3 where it showed "the" tree. That is accepted.
- **User-imported art** has exactly one version. Versions exist only for starter art. A commissioned replacement may supply any number of versions per prop.

## Where the art lives

- The finished images are committed under one folder, `src/assets/starter/`, and bundled by Vite so they ship inside the Tauri app.
  - Textures: `<name>.webp`.
  - Props: `<name>.webp`, or `<name>-1.webp`, `<name>-2.webp`, … when a prop has versions.
- **Version counts come from the files present (my call).** The app counts `<name>-1.webp`, `<name>-2.webp`, … found in the folder (for example with a Vite glob). A commissioned artist can add or remove versions without code changes. Footprints stay fixed in code.
  - Adding or removing a version changes the automatic pick of objects that have no stored `variant`. That is accepted.
- A manifest in the same folder lists, for each piece, the source (generated or commissioned), and for generated pieces the model and the exact prompt. A commissioned replacement is a file swap plus a manifest edit.
- Textures are opaque. Props have alpha and **no baked shadow**.
- **Shadows are drawn by the app (owner's decision).** Scatter turns props to random angles, so a baked shadow would point every way across a forest.
  - The app draws each starter prop's shadow at runtime: offset down-right, blurred, about 50% opacity, as in the test preview. The shadow points down-right whatever the prop's rotation or flip.
  - This applies on screen and in export.
  - Scatter keeps its random rotation and flips. The painted light inside a prop turns with it; that is accepted.
  - User-imported art gets no app shadow and looks exactly as before.
- **Detail size (my call):** ground detail matches the approved test: a clover or flower patch about the size of a 1×1 crate, flagstone slabs about 1 square across, cobbles and planks to match. Prompts (and output resolution, 2K where needed) are tuned until a texture shows that scale.
- **Texture size (my call):** each texture tile is 2048 × 2048 px at 256 px per square, so a tile spans 8 × 8 squares instead of today's 2 × 2. That makes repetition far less visible and keeps detail at 175 px per square. 2048² × 4 bytes is 16 MB, which meets the GPU budget only if the builder's anti-shimmer approach adds no full mipmap chain on top. If it can't, the builder may use 1536 px tiles (6 × 6 squares) and say so.
- **Props** are stored at 256 px per square: 512 × 512 for the tree, 512 × 256 for the table. That matches today's `PROP_PX_PER_SQUARE`.

## Generating the art

A script under `tools/art/` (Node + TypeScript; dev-only dependencies such as an image library are fine) does the following for each named piece, or for all pieces:

1. **Asks Gemini (Nano Banana Pro) for the image** with the shared style prompt plus that piece's own prompt.
   - Shared style prompt, as approved: *"Hand-painted digital illustration in the style of a premium fantasy tabletop RPG battle map asset: painterly brush strokes, rich but natural colours, soft top-left lighting, subtle texture detail."*
   - Textures ask for a seamless top-down ground texture that fills the square edge to edge, with even lighting.
   - Props ask for a single object seen from directly above (top-down orthographic, as on a battle map), centred, on a flat solid key colour, with no cast shadow and nothing else in the image. Crates, barrels and the chest are drawn closed.
   - The key colour is chosen per prop so it never appears in the prop: magenta for most, green for anything purple or pink.
2. **Cleans up a texture:**
   - Makes it seamless: no visible edge when the tile is repeated.
   - Evens out large bright or dark patches, so repetition doesn't show.
   - Scales it to the tile size and saves it as WebP.
3. **Cleans up a prop:**
   - Removes the key colour with no fringe, including colour spill on edges.
   - Trims and fits it to its footprint at 256 px per square, centred. No shadow is added (the app draws it).
   - Exception: the door frame's posts reach the left and right edges of its square, so it meets walls. Its alpha may touch those two edges.
   - Saves it as WebP with alpha.
4. **Writes a review sheet:**
   - each texture repeated 3×3;
   - each prop and version shown on a grass texture;
   - a sample map mixing them.
5. **Records the prompt and model in the manifest.**

Generation is a step a person runs; it is not part of the app build or CI.
- **During implementation**, Claude runs it in the cloud session as the first step, and re-rolls named pieces until they meet the anti-goals.
- **Approval comes before anything is committed.** Claude sends the review sheet in the chat, and the owner approves it before the images are committed. That approval is a checkpoint in the plan, not something the builder decides.
- **The app changes come after** the approved images exist, so their tests run against the real art.

**Spending limit (owner's decision):** at most **100 Gemini image calls** for the whole set, including retries and any 2K outputs. Before going past 100, stop and ask the owner. The owner pays for these on their Google account.

## App changes

- `loadStarter` registers each starter asset with its real image size and px per square, and its version count. The meta for a prop keeps today's footprint.
- **Loading:** `TextureCache` loads starter images from the bundled files. Textures use repeat addressing. A prop's version is chosen where its sprite is created: hand-placed objects in the object layer, scatter instances in the scatter layer, and both in export.
- **Thumbnails:** show the first version of each prop, and the texture image.
- **Runtime shadows:** drawn for starter props by the object layer, the scatter layer and export. How they are drawn is the builder's choice (a tinted, blurred copy of the sprite's alpha, a shared shadow texture per image, or a filter). They must keep the existing performance limits with a full-map density-1 forest; per-sprite filters are unlikely to.
- **Anti-shimmer:** the painted ground must not shimmer when zoomed out. The ground and path shaders currently sample textures without mipmaps (a comment in `src/render/pathShader.ts` relies on that). The builder decides how: mipmaps that fit the GPU budget, a pre-filtered smaller copy for zoomed-out views, or similar. It must work for both the ground and the path ribbons.
- **Removed:** the code generators and their unit tests.
- **Rooms, paths and Scatter presets** keep their current starter ids.
- **Minimum macOS 11 (my call).** The images are WebP to keep the installer small, and macOS's web view decodes WebP only from macOS 11 (Big Sur, 2020). Set the Tauri bundle's minimum macOS version to 11.0.
- **README:** the "15 starter props, all drawn by the app itself" line becomes a short description of the painted set, plus the AI-generated credit.

## Tests

- **E2E tests currently depend on starter-texture colours.** For example: "dirt and cobblestone differ", river bank darkness, soft edges between grass and dirt, and water in border tests.
  - Tests that check rendering logic should use solid test assets (`addSolidAsset` in `tests/e2e/helpers.ts`) or measure relative to the texture itself, not rely on the colour of a painted image.
  - Tests that exist to check starter art (for example, that it loads and isn't magenta) keep using starter ids.
- **New checks:**
  - every starter id resolves to a bundled image whose aspect matches its footprint, at 256 px per square or more;
  - every prop's alpha is fully clear at the image border (the door frame's left and right edges excepted) and has no key colour anywhere;
  - every texture's opposite edges match closely enough to tile;
  - versions are stable for a given object id and scatter key;
  - `variant` round-trips through save and load, and an out-of-range value falls back;
  - Break apart keeps the shown version;
  - a starter prop's shadow falls down-right at rotations of 0°, 90°, 180° and 270° and when flipped; imported art has no shadow;
  - zoomed-out ground doesn't alias, judged by a pixel check at minimum zoom, the builder's choice of measure.
- **Performance:** the existing idle-frame and drag limits still hold with painted textures loaded in all 8 ground slots, and with runtime shadows on a full-map forest.

## Left to the builder

- The exact seamless-tiling and patch-evening technique.
- The cut-out algorithm.
- The image library for the script.
- The manifest format.
- The anti-shimmer method within the GPU budget.
- The exact prompt wording per piece.
- How version arrows look in the object panel.
- Where the version is resolved in code.
