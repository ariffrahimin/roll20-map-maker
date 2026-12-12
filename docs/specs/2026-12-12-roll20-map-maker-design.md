# Roll20 Map Maker — Version 1 Design

Date: 2026-12-12
Status: draft, awaiting approval
Working title: "Roll20 Map Maker" (name to be decided later)

## Intent

A desktop battle-map painter in the same genre as Canvas of Kings: paint ground textures, place props, draw walls and doors, add lights. What sets it apart is that it is built around Roll20: a map made here should drop into Roll20 already lined up with the grid and with walls, doors and lights in place, with no manual fixing.

Who it's for: tabletop GMs who run games on Roll20. The long-term plan is a freemium product, but version 1 is only about making a tool that works well. Monetization, accounts and licensing are out of scope until the tool is good.

## Goals (version 1)

1. **Map editor** on a square grid, with these layers from bottom to top:
   - **Ground**: painted textures (grass, stone, dirt, water, wood floor and so on) with soft brushes that blend one texture into another.
   - **Objects**: images stamped from the asset library, which you can move, rotate, scale, flip and delete. You can also change which object sits on top.
   - **Walls**: drawn by clicking points along a line. Each segment is a wall, door or window. Walls snap to grid corners and edges by default, and you can hold a key to place them freely.
   - **Lights**: point lights with radius, colour and intensity. In the editor they show as soft glows on the map.
   - **Grid overlay**: toggleable and editor-only. It is not baked into the export, because Roll20 draws its own grid.
2. **Asset library**
   - A small **built-in starter set**: about 8–10 tileable ground textures and about 10–15 simple props (crate, barrel, table, chair, bed, rock, tree, bush, chest, door frame). All are original and made for this app. The textures can be generated in code, so no artist is needed for version 1.
   - **Import your own art**: point the app at a folder of PNG or WebP images. Images go into a "Ground" or "Objects" category, which the user picks per folder. Subfolders become browsable groups.
3. **Roll20 export** (the core feature):
   - **Universal VTT file (.uvtt)**: one file holding the map image, grid size, walls, doors, windows and lights. Roll20 can import this directly from the Page Menu (see Constraints).
   - **Image-only export (PNG or WebP)**: for users who prefer to place walls by hand. After export, the app shows the exact map size in grid squares to type into Roll20's page settings.
   - **Resolution**: 70 pixels per square by default (Roll20's native size), with options for 140 and 175. 175 is about the highest that makes a visible difference at Roll20's maximum zoom.
   - **Pre-export checks**: the app warns if the image would go over 20 MB (Roll20's limit for free accounts) or 10,000 px on either side, and offers to lower the resolution or switch to WebP.
4. **Project files**: Save and Open. A project is a single file containing the map data plus copies of every image the map uses, so it opens on another computer. Projects autosave periodically.
5. **Basics**: undo/redo, pan and zoom, keyboard shortcuts, and a new-map dialog that asks for the size in squares (default 30 × 20, maximum 100 × 100).

## Non-goals (version 1)

- Monetization, accounts, licence keys, an art store
- Hex grids, multi-floor maps, isometric view
- An Android build. The code stays portable, but no Android work is done yet.
- Generating maps automatically or with AI
- Exporters for other VTTs. The .uvtt file already works in Foundry and others, but that isn't tested.
- Multiplayer or cloud sync

## Anti-goals (a failure even if it technically works)

- An export that doesn't line up with Roll20's grid, or walls that sit offset from the image
- Anything that requires a Roll20 Pro subscription to get a usable map
- Bundling or redistributing other creators' art packs
- A sluggish editor: painting and dragging must feel immediate on a typical laptop at 50 × 50 squares

## Constraints

- **Platforms**: Mac and Windows installers for version 1. Android later, so avoid desktop-only assumptions in the core editor code. Keep platform-specific code (file dialogs, folder access) behind a thin layer.
- **Build environment**: development and automated testing happen in a Linux cloud container. Mac and Windows installers are built by GitHub Actions. Version 1 installers will be **unsigned**, so macOS will show a "developer cannot be verified" warning, which the user can bypass. Signing needs an Apple Developer account and a Windows certificate later.
- **Roll20 import**: Roll20's help center documents a built-in Universal VTT upload. The map image goes on the Map layer, and walls, doors, windows and lights go on the Dynamic Lighting layer. Which subscription tiers have it, and exactly which fields it reads, could **not** be verified from here (the Roll20 help site isn't reachable from this environment). **This must be tested in a real Roll20 game early**, using a hand-made sample .uvtt file, before the export is built on top of it. The user has a **Free** Roll20 account, so the test confirms what Free users get — the tier that matters most.
- **Roll20 upload limits**: per Roll20's help center as of Feb 2024, 20 MB for Free, 50 MB for Plus and 100 MB for Pro. Users report images being shrunk above about 10,000 px on a side.
- **Art**: no existing art. Version 1 ships only original, code-generated or hand-made starter assets.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **Tauri 2 + TypeScript + WebGL canvas** | One small app for Mac, Windows and Android, and the same code can also run in a browser. Fast to build and easy to test automatically. Minor rendering differences between Mac WebKit and Windows WebView2. | **Chosen** (user picked it) |
| Godot 4 | Excellent 2D rendering and mature Android export, but menus and panels are clunkier to build and harder to test automatically here. | Not chosen |
| Flutter | Best app UI and strongest on Android, but blended texture painting and lighting need a lot of custom graphics code. | Not chosen |
| Electron | Heavy, and no Android support. | Ruled out |

## Technical shape (builder's starting point)

- **Shell**: Tauri 2 (Rust side only for file dialogs, reading user asset folders and saving files).
- **Frontend**: TypeScript + Vite. UI panels in plain DOM or a light framework (builder's call; keep it small).
- **Rendering**: PixiJS (WebGL).
  - **Ground**: each ground texture has a coverage mask stored at a fixed resolution per square (the builder picks it; about 32–64 px per square). Brushes paint into the masks. A shader blends the tiled textures by mask weight. On export, everything is re-rendered at the chosen pixels per square.
  - **Objects**: sprites with position, rotation, scale and flip, plus a z-order.
  - **Lights**: an additive glow in the editor. They are exported as data, not baked into the image, because Roll20 does its own lighting.
- **Map model**: one plain data structure (map size, layers, objects, walls, lights, asset references), kept separate from rendering so it can be unit-tested and serialized directly to the project file and to .uvtt.
- **Coordinates**: everything is stored in **grid units**, so 1.0 equals one square. Pixels appear only at render and export time. This is what keeps walls and image aligned at any export resolution.
- **.uvtt output**: JSON with `format`, `resolution` (`map_origin`, `map_size` in squares, `pixels_per_grid`), `line_of_sight` (wall polylines in grid units), `objects_line_of_sight`, `portals` (doors and windows with position, bounds, rotation, `closed`, `freestanding`), `lights` (position, range, intensity, colour, shadows) and `image` (base64 PNG or WebP). Match the field layout that Dungeondraft-style exporters produce.
- **Project file**: a zip containing `map.json` and an `assets/` folder holding copies of the images used.
- **Testing**:
  - Unit tests (Vitest) for the map model, undo/redo, and .uvtt and image-size math. Alignment is the key property: a wall on a grid line must land exactly on the matching pixel row in the exported image at 70, 140 and 175 px.
  - Playwright smoke tests against the web build: paint, place, wall, export.

## Decided by the user

- Built for Roll20 first, with easy import as the core value.
- Mac and Desktop first, Android later.
- Freemium is the eventual model, but **no monetization work now** ("make it work first").
- No existing art; start from scratch.
- Tauri chosen as the platform.

## Calls made on the user's behalf (check these)

- Use Universal VTT (.uvtt) as the main export, with image-only as a fallback.
- Default to 70 px per square, with 140 and 175 as options.
- Leave the grid out of the exported image.
- Code-generated starter textures plus simple original props, with "bring your own art folders" for everything else.
- Store lights as data for Roll20 rather than painting them into the image.
- Default new map size 30 × 20, maximum 100 × 100.
- Projects are self-contained zip files with copies of the assets.
- Installers are unsigned for version 1.

## Left to the builder

- Choice of UI framework, if any, and the panel layout
- Exact brush engine details (falloff curves, mask resolution)
- Keyboard shortcut set
- Visual style of the code-generated textures and props
