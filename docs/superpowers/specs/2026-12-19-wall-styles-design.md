# Wall styles and thickness (design)

**Why:** a GM tester asked for "more wall variants: stone, wood and width, more Inkarnate-like". Walls
today are one flat grey line. The user picked masonry, rough stone and wood, each in thin, standard
and thick, from mockups (design page "Map Maker wall styles", options B, C, D, E, F).

## Approaches

- **Textured strokes from the starter textures (picked).** Walls are drawn with the app's own
  flagstone, cobblestone and wood-plank textures, plus a dark outline and a soft shadow, exactly as
  in the mockups. No new art, no Gemini budget.
- **New wall art (generated strips).** Rejected: costs image budget and adds assets for no gain the
  mockups didn't already show.
- **A shader per wall.** Rejected: more code than textured Graphics strokes, which PixiJS 8 supports.

## Behaviour

- Styles: **Masonry**, **Rough stone**, **Wood**, plus **Plain** (today's flat look). Thickness:
  **Thin**, **Standard**, **Thick**.
- Wall tool and Rooms tool panels: a Style choice and a Thickness choice. New walls use them.
  Default: Masonry, Standard.
- Selecting one or more walls with Select shows the same choices; changing one restyles every
  selected wall in one undo step.
- Doors and windows take their wall's style and thickness: a wooden door slab across the opening,
  a glass pane with a centre bar for windows. No door swing arc (the app doesn't know which side is
  inside, and Roll20 opens and closes doors itself).
- Room walls keep their look when the room is extended or partly erased; newly made room edges take
  the Rooms tool's choice.
- Old maps are unchanged: a wall with no style is Plain, with no thickness is Standard. The file
  format stays version 1 (both fields are optional).
- The exported image shows the same art. Line-of-sight data exported for Roll20 is unchanged.

## My calls (builder)

- Widths in squares: Plain 0.12 / 0.24 / 0.44; textured 0.16 / 0.32 / 0.55 (thin / standard / thick).
- Masonry = flagstone texture, 1.4 squares per tile; Rough = cobblestone, 1.6 squares per tile; Wood =
  wood planks running along each segment, 1 square per tile, with square posts at every wall point.
- Soft shadow is faked with a few offset translucent strokes (no blur filter, so it stays fast).
- Until a texture has loaded, its walls draw in a flat colour of the same tone.
