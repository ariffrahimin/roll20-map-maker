# Square painting (RPG Maker style)

Short design, approved in conversation on 2026-12-13.

## Intent

A friend of the user suggested painting the ground the way RPG Maker does: by grid square, each
square one solid texture with clean edges, instead of only the soft round brush that blends
textures. The point is speed and tidiness: floors, roads and rooms that line up with the battle
grid without fiddly blending. The soft brush stays, as an option next to it (the user's call:
"make it as option instead of complete replacement").

## Goals

- The Paint tool gets a mode switch at the top of its panel: **Squares | Soft brush**.
  Squares is the default.
- Squares mode has three ways to paint, chosen in the panel:
  - **Pencil**: click or drag to fill squares. Size 1, 2 or 3 squares (an N×N block whose
    top-left is the square under the pointer). Shift-click fills a straight line of squares
    from the last square painted to the clicked one.
  - **Rectangle**: drag a box; every square inside fills when the mouse is released. An outline
    previews the box while dragging.
  - **Fill**: click a square; every square connected to it (up, down, left, right) with the same
    texture changes to the chosen texture, stopping at the map edge or a different texture.
    Walls don't stop it.
- A square is painted by setting its whole patch of the ground mask to 100% of the chosen
  ground slot. A square the soft brush blended becomes solid.
- The texture is the selected ground slot, exactly as for the soft brush.
- Each pencil stroke, rectangle or fill is one undo step.
- Soft brush mode behaves exactly as it does today.

## Non-goals

- Autotiles (drawn borders/corners where two textures meet): they need edge art the app
  doesn't have. Squares meet with plain straight edges.
- Any change to the map file format, autosave or the Roll20 export. Squares are stored in the
  existing ground mask, so saved maps and exports need nothing new.
- New keyboard shortcuts for the square tools.

## Anti-goals

- Changing how the soft brush feels or what its settings do.
- Edges that don't line up with Roll20's grid in the exported image.

## Constraints

- The ground stays 8 texture slots in two splat maps at 16 mask points per square
  (`MASK_PX_PER_SQUARE`); weights of each mask point still sum to 255.
- Painting stays within the map; clicks outside it paint nothing.
- The speed check (what a move adds over an idle frame < 16 ms on a 50 × 50 map) must still pass.

## Approaches

1. **A mode of the existing Paint tool, writing whole squares into the existing ground mask**
   (chosen). No new data, no format change, exports stay crisp because square edges fall on
   mask points that line up with the grid. The soft brush can still blend on top of squares.
2. A separate tile layer (one texture id per square) drawn under or instead of the mask. Closer
   to RPG Maker internally, but it needs a new file format version, a second renderer path and
   rules for how tiles and soft painting combine. Rejected: much more work for the same look.
3. Replace the soft brush with squares. Rejected by the user: they want both.

## Left to the builder

- How the square tools are split across files, and how "same texture" is decided for Fill on
  a square the soft brush blended (e.g. the slot with the most weight in that square).
- How the rectangle preview outline is drawn.
