# Scatter areas — design

Date: 2026-12-13. Status: written from the conversation; builder check done, waiting for the user's approval. This is the second of the gaps against Canvas of Kings, after Rooms; paths and art come next.

## Intent

In Canvas of Kings, a forest is one gesture: you mark out a plot and it fills with trees. In Map Maker today, every tree, bush and rock is placed by hand with Select, so a forest takes hundreds of clicks. Scatter areas close that gap.

The audience is GMs building outdoor and overgrown maps fast: forests, rocky fields, scrubland, overgrown ruins. Success means a GM can paint a forest around a clearing in under a minute, tune how thick it is, and see it in the Roll20 export.

## What the user sees and does

- **Toolbar:** a **Scatter** tool, next to Rooms, with shortcut **T**. Other shortcuts are unchanged.
- **Click selects, drag paints** (the user's choice, from the builder check). With the Scatter tool:
  - A click, meaning a press and release without moving, selects the area under the pointer. It counts anywhere inside the area's painted shape, not only on a prop, so an area with no visible props can still be picked. Where areas overlap, the one painted last wins.
  - A click on ground that belongs to no area deselects.
  - A drag always paints. A single click never paints; for a small patch, make a short drag.
- **Painting an area:**
  - With no area selected, dragging starts a new area, even on top of an existing one, and it fills with props right away. The new area becomes selected. To start a new area over an old one, press Esc first to deselect, then drag.
  - With an area selected, dragging grows it.
  - **Alt-painting** cuts. With an area selected, it cuts only that area. With nothing selected, it cuts every area under the brush, as Alt-drag does in Rooms, so one stroke clears a road through overlapping forests. An area cut down to nothing is removed. That is how you make clearings, roads, or room for a hut, in any shape. *(My call, from the builder check.)*
  - The brush is round, with a size slider in squares. Painting doesn't snap to the grid.
  - Each brush stroke is one undo step.
- **Selecting an area:** with the Select tool, clicking any prop that belongs to an area selects the whole area and outlines it in blue. With the Scatter tool, a click anywhere inside an area's shape does the same, as described above. Single props in an area can't be selected, moved or deleted on their own. Esc or clicking empty ground deselects.
- **Panel when an area is selected:**
  ```
  Scatter area
  Preset   [Forest ▾]        (Forest · Rocky ground · Scrub · Custom)
  Props    ☑ Tree   more ▸   ☑ Bush   ☑ Rock   ☐ Barrel …  (any prop, incl. imported)
  Density  ───●──────
  Size     80% ─── 120%
  Brush    ──●── 2 squares
  [Reshuffle]  [Break apart]  [Delete area]
  ```
  - **Preset:** fills the prop list.
    - **Forest:** tree (more), bush, rock.
    - **Rocky ground:** rock (more), bush.
    - **Scrub:** bush (more), rock.
    - Editing the list by hand shows **Custom**.
  - **Props:** any object prop in the library, starter or imported. Each ticked prop can be set to "more", which makes it about three times as common as the others.
  - **Density:** how many props fill the area, from sparse to packed.
  - **Size:** the random size range applied to each prop.
  - **Reshuffle:** rolls a new random arrangement.
  - **Break apart:** turns the area's visible props into ordinary props, which keep their positions, turns, sizes and flips, and removes the area. They can then be moved one by one. It is one undo step.
  - **Delete area** removes it; the Delete key does the same.
  - Each panel change is one undo step. A slider counts as one step when it's released.
  - With no area selected, the panel shows the settings the next new area will use, and a one-line hint.
- **What the props look like:**
  - Props are spread evenly but randomly: they don't pile on top of each other, and there are no odd bald patches.
  - Each prop gets a random turn, a size within the range, and a 50% chance of being flipped.
  - Near the edge of the area, props thin out a little, so the border looks natural rather than cut out.
- **Stability:** painting more of an area keeps the props already there where they are, and so does lowering or raising density; props are only added or removed. The same goes for cutting with Alt, apart from the props that were cut away. Only Reshuffle, or changing the prop list or size range, rearranges what's there.
  - An area that would otherwise show nothing (before walls) shows its single best-placed prop; that one prop may change as a tiny area is grown, cut or its density changed. Walls still only hide it.
- **Walls:** props don't land on top of walls. A prop's centre stays at least half the prop's size away from any wall, of any kind, whether a room wall or a hand-drawn one. So a prop's edge may touch a wall but never covers it, and there's no bald ring around buildings. *(My call, from the builder check.)* A wall drawn later makes props in its way disappear; deleting the wall brings them back.
- **Rooms** don't block scattering, so a ruined chapel can be full of bushes.
- **Layering:** area props draw above the ground and below hand-placed props, so a hut placed on top of a forest covers it. Areas painted later draw above earlier ones.
- **Overlapping areas** are allowed. Each fills independently, so the overlap is twice as thick.
- **Export and saving:**
  - Area props appear in the exported image and the Roll20 export, exactly as on screen.
  - Areas save with the map, and undo and redo cover everything.
  - Maps saved before this feature open with no areas. The map format stays version 1.

## Goals

- One painted stroke gives a natural-looking forest.
- It can be tuned afterwards with density, size, props and reshuffle, without redoing it.
- Extending or thinning an area doesn't rearrange what the user already liked.
- Clearings and roads can be cut in any shape.

## Non-goals

- Moving or editing single props inside an area. Break apart covers that.
- Props blocking line of sight in Roll20. A dense forest is image only; walls are still the way to block sight.
- Ground painting by the area, for example under the trees.
- Avoiding particular textures, such as keeping trees off water.
- Animation, wind or seasons.
- New prop art; that is the art pass.

## Anti-goals (failure even if it "works")

- Growing or thinning an area shuffles the props that were already there.
- Props stacked on top of each other, or visible bald patches at normal density.
- A forest drops the frame rate so much that painting or panning feels sluggish.
- A forest with hard square edges that look stamped.
- Undo needing more than one step per stroke or panel change.
- Saved maps that grow huge because of forests.

## Constraints

- PixiJS 8 / TypeScript / Vitest / Playwright, as the rest of the app.
- Maps go up to 100 × 100 squares. An area covering the whole map at the highest density must stay usable:
  - Painting, panning and zooming stay responsive.
  - The speed checks in `tests/e2e/perf.spec.ts` keep passing.
  - A new speed check covers a full-map forest.
  - The highest density is capped so that the whole-map case holds; the builder picks the cap and states it.
- **Map file:** stays `version: 1`, and the new data is optional. Missing means no areas. Area shapes are saved compactly, as binary files in the project zip like the ground weights. Older app versions opening a newer file may ignore areas; that's acceptable.
- **Undo memory** goes through the existing byte budget: commands report `bytes`. A stroke stores only what it changed, not the whole map.
- The result must be the same on every machine and every load, given the same saved data. No `Math.random` at fill time; all randomness comes from the area's saved seed.

## Approaches considered

1. **The area stores its painted shape, settings and a seed; the props are worked out from them (picked).**
   - Each area keeps:
     - its painted shape, as a fine grid of 8 × 8 cells per square;
     - its settings: prop list with "more" flags, density and size range;
     - a seed.
   - The props are never stored. They are worked out whenever the area or the walls change.
   - **Placement:** an evenly spread field of candidate spots covers the whole map. It is fixed by the seed, and each spot has its own random rank.
     - An area shows the spots inside its shape whose rank passes the density.
     - Each spot's prop, turn, size and flip come from the seed and the spot.
     - Painting more only adds spots in the new part, and density only adds or removes spots, so everything else stays put.
     - Reshuffle changes the seed.
   - Walls are checked when the props are worked out, so they need no bookkeeping.
   - Files stay small, and a stroke's undo stores only the cells it changed.
   - Break apart turns the current props into ordinary props.
2. **The area owns real props, tagged with its id.**
   - Every edit regenerates them and works out which to keep.
   - Stability needs its own bookkeeping.
   - Select, Delete, undo and saving all see many separate props and need special cases.
   - Files and undo steps grow with every tree.
   - Rejected.
3. **Store the brush strokes as shapes, instead of a painted grid.**
   - This gives smooth edges at any zoom.
   - But holes and overlapping strokes get expensive to work out, and the cost grows with every stroke.
   - Rejected.

## Decided

- **Living areas**, like Canvas of Kings plots; this was the user's choice.
- **An area is one thing.** Single props can't be edited; Alt cuts holes; Break apart turns the area into ordinary props. This was the user's choice.
- **Areas are painted** with a round brush, and Alt-painting cuts. This was the user's choice.
- **Approach 1**, the user's choice.
- **My calls, accepted by the user ("ok"):**
  - Shortcut T, placed next to Rooms.
  - Clicking an area's prop selects the area, with either Scatter or Select.
  - The three presets plus Custom, with "more" at about 3×.
  - Edge thinning.
  - Stability rules as above.
  - Half-size clearance from walls.
  - Rooms don't block.
  - Areas below hand-placed props.
  - One undo step per stroke or panel change.

## Left to the builder

- **Storing the shape:**
  - How an area's shape is stored in memory and in the file. A bitmap cropped to the area's bounding box is suggested, saved as a binary file per area in the project zip.
  - How the brush edits it.
  - What a stroke's undo stores; a changed-cells rectangle is suggested.
- **The candidate field:**
  - How it's built: a blue-noise or jittered-grid field from the seed is suggested.
  - How props of different sizes avoid stacking. For example, take candidates in rank order and skip any that would overlap an already accepted, larger prop. This must keep the stability rules.
  - How edge thinning is worked out.
- **Density:** its exact scale, and the cap for the whole-map case.
- **Rendering:** how area props are drawn and kept in sync. They might be drawn inside the existing object layer below hand-placed props, or in a layer of their own. It also covers redrawing only the areas affected by an edit or a wall change.
- **Selection:** how a click on a prop is traced back to its area, including a sensible hit area for the prop.
- **Names:** the data model's names, the file layout and the test names.
