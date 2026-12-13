# Autotile borders between textures — design

Date: 2026-12-13. Status: approved in conversation ("go with ragged edge plus shadow").

## Intent

Painting by squares (the RPG Maker-style option) leaves dead-straight cuts where two textures meet, so maps read as a checkerboard. The user wants RPG Maker-style autotile borders: where two textures meet, one spills over the other with a natural edge. The goal is maps that look hand-made with no extra effort, on screen and in the Roll20 export.

## Goals

- In Squares mode, wherever two squares of different textures meet, draw a **ragged edge plus a soft shadow** instead of a straight cut. The user chose this look.
  - The top texture's edge wobbles irregularly into the neighbouring square, and a soft dark shadow falls under it onto the lower texture.
  - Outer corners round off and inner corners fill in, like RPG Maker's corner pieces. No square should show a straight cut or a hard notch at a corner.
- **Which texture is on top:** the one lower in the texture list (higher slot number) sits on top. For example, a texture in slot 3 spills onto slot 1.
- **Borders checkbox** in the Paint panel: on by default and saved with the map. Off gives back the crisp square edges of today. Changing it is undoable and marks the map unsaved.
- **Exports match the screen.** The Roll20 image export and the .uvtt image both show the borders. They come out on their own because export renders through the same ground layer.
- **Painting data is untouched.** Borders are drawn on top of what was painted. Undo, Pencil, Rectangle, Fill, saved files and the soft brush all behave as today.
  - The edge is stable: it does not shimmer when panning or zooming.
  - The same map gives the same edge every time, on screen and in export.

## Non-goals

- Hand-drawn autotile art sets (the RPG Maker 47-piece A2 format). There is no art to draw them from.
- Choosing the top/bottom order per pair of textures; list order decides.
- Per-texture border styles, such as water getting a different bank from grass.
- Importing RPG Maker autotile sheets. This is a possible later feature.

## Anti-goals (a failure even if it "works")

- The edge visibly repeats square to square, like a stamped pattern.
- Painting gets slower: it must stay within the existing per-move speed check (added ≤ 16 ms over an idle frame).
- Soft-brush areas get outlines or shadows they didn't have.
- Borders leak past the map edge or show seams at square or tile boundaries.

## Constraints

- The ground is one GLSL splat-blend mesh (`src/render/groundLayer.ts`) in PixiJS 8 / WebGL 2. Both the editor and `src/export/imageExport.ts` use it.
- The map format stays version 1. The new setting is optional in `map.json`; a missing value means on, so older maps get borders when opened.
- Maps can be up to 100 × 100 squares. Every painted frame re-uploads the splat maps today; that is the budget the borders must fit in.

## Approaches considered

1. **Generated in the ground shader (picked).**
   - The shader works out each square's texture and its neighbours' textures, then draws the ragged edge, rounded corners and shadow with seeded noise.
   - No art is needed, the painting data stays as it is, it updates live while painting, and export gets it for free.
   - Cost: some shader complexity and tuning by eye.
2. **Autotile art sets per texture (the RPG Maker way).**
   - This matches RPG Maker exactly, but needs 47 edge and corner pieces per texture.
   - There is no art for that, and procedurally generating art sets is a bigger project than the borders themselves.
3. **Bake ragged edges into the painting data.**
   - Paint operations would write noisy edges into the blend masks.
   - This changes what was painted, makes undo steps larger, and can't be switched off afterwards.
   - It works against "painting data is untouched".

## Decided

- Approach 1, the ragged edge + shadow look, list order for which texture is on top, and the Borders checkbox (on by default, saved with the map, undoable).

## Left to the builder

- **How "solid" squares are detected.** A square takes part in borders only when it is solidly one texture, and soft-brushed squares are left alone. One option is sampling the square's centre in the shader; a CPU-side per-square map is another.
- **The noise function and edge parameters:**
  - How far the edge may reach into the lower square; around ¼ of a square is a starting point.
  - Shadow width and darkness.
  - Wobble scale. It is tuned so 1-square-wide paths stay readable.
- Where the setting lives in `MapDoc`. `ground.borders?: boolean` is suggested.
- Tests: unit tests for the setting, file round-trip and command, plus an e2e pixel check that a boundary pixel differs with borders on and off and matches with them off.
