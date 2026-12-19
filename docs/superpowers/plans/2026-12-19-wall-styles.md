# Wall Styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Walls get a style (Plain, Masonry, Rough stone, Wood) and a thickness (Thin, Standard, Thick), chosen in the Wall and Rooms tools and changeable on selected walls, drawn with the starter textures in the editor and the export.

**Architecture:** Two optional fields on `Wall`; a small `wallLook` model module owns defaults, widths and labels; tools stamp the look on new walls; room-wall rebuilding carries the look per unit edge; `WallLayer` draws textured strokes from `TextureCache`; the properties panel offers the choices.

**Tech Stack:** TypeScript, PixiJS 8.23 (textured `Graphics` strokes/fills, `textureSpace: 'global'`), Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-19-wall-styles-design.md

## Global Constraints

- `type WallStyle = 'plain' | 'masonry' | 'rough' | 'wood'`; `type WallThickness = 'thin' | 'standard' | 'thick'`.
- `Wall.style?` absent = `'plain'`; `Wall.thickness?` absent = `'standard'`. File format stays `version: 1`.
- Default for new walls (Wall tool, Rooms tool): `{ style: 'masonry', thickness: 'standard' }`.
- Widths (squares): plain 0.12 / 0.24 / 0.44; masonry, rough, wood 0.16 / 0.32 / 0.55 (thin / standard / thick).
- Labels: Plain, Masonry, Rough stone, Wood; Thin, Standard, Thick.
- Textures: masonry `starter:flagstone` (1.4 squares per tile), rough `starter:cobblestone` (1.6), wood `starter:wood-planks` (1.0, along each segment).
- uvtt line-of-sight and portal export must not change.

## Review Focus

- An old map (walls with no style/thickness) must look exactly as before: Plain, standard width.
- Extending or erasing part of a styled room must keep the other room walls' style; a room grown next to a differently styled room keeps each wall's own look.
- Restyling a selection that mixes walls with objects only touches the walls; undo restores each wall's previous look, including "no field".
- Exported image is drawn only after wall textures have loaded (no flat-colour fallback baked into an export).
- Openings (doors/windows) on thick walls stay as wide as their wall and readable.

---

### Task 1: Wall look model and command

**Files:** Modify `src/model/types.ts`, `src/model/commands.ts`. Create `src/model/wallLook.ts`. Test `tests/unit/model/wallLook.test.ts`, `tests/unit/model/commands.test.ts`.

**Interfaces — Produces:**
- `WallStyle`, `WallThickness` types; `Wall.style?: WallStyle`, `Wall.thickness?: WallThickness` (types.ts).
- `interface WallLook { style: WallStyle; thickness: WallThickness }`, `DEFAULT_WALL_LOOK: WallLook`, `lookOf(w: Pick<Wall,'style'|'thickness'>): WallLook`, `wallWidth(look: WallLook): number`, `WALL_STYLE_LABELS: Record<WallStyle,string>`, `WALL_THICKNESS_LABELS: Record<WallThickness,string>` (wallLook.ts).
- `setWallLook(ids: string[], patch: Partial<WallLook>): Command` — label `'Change wall style'`; sets the fields on each listed wall; undo restores the previous values, deleting a field that was absent.

- [ ] Tests: `lookOf({})` → plain/standard; `wallWidth` returns each of the six-plus-three constraint values; `setWallLook(['a'], {style:'wood'})` on a wall with no fields sets `style: 'wood'` only, undo leaves the wall `toEqual` its original (no `style` key).
- [ ] Run, watch fail; implement; run `npx vitest run tests/unit/model`; commit.

### Task 2: Tools stamp the look; room walls keep theirs

**Files:** Modify `src/editor/tools/wallTool.ts`, `src/editor/tools/roomTool.ts`, `src/model/roomWalls.ts`. Test `tests/unit/editor/wallTool.test.ts` (or the existing tool test file), `tests/unit/model/roomWalls.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:** `WallTool.look: WallLook` and `RoomTool.look: WallLook` (both start as a copy of `DEFAULT_WALL_LOOK`); `applyEdgeChanges(walls, added, removed, newId, look?: WallLook)`.

- `applyEdgeChanges`: each unit edge of an existing room wall keeps that wall's `style`/`thickness` as stored (possibly absent); added edges take `look` (absent if not given); runs merge only when kind, style and thickness all match; rebuilt walls carry `style`/`thickness` only when defined (existing tests keep passing unchanged).
- [ ] Tests: a finished wall from WallTool has `style:'masonry', thickness:'standard'`; after setting `t.look = {style:'wood',thickness:'thick'}` the next wall has those. Room: walls of a room made with look wood/thin, then the room extended with look masonry — the old sides still wood/thin, the new edges masonry; two collinear edges with different looks are separate walls.
- [ ] Run, fail, implement, run `npx vitest run tests/unit`, commit.

### Task 3: Drawing

**Files:** Modify `src/render/wallLayer.ts`, `src/render/mapRenderer.ts`, `src/export/imageExport.ts`. Test `tests/e2e/wallStyles.spec.ts`.

**Interfaces — Consumes:** Task 1. **Produces:** `new WallLayer(textures?: TextureCache)`; `WallLayer.settled(): Promise<void>` (loads the three textures, sets `addressMode = 'repeat'`); the renderer redraws walls when they arrive; `renderMapImage` awaits `walls.settled()` before drawing.

- Draw order: shadows (all textured walls), outlines, bodies, openings, wood posts. Plain walls draw as today at `wallWidth`. Values as in the spec's "My calls". Textured bodies: stone stroke with the texture in global space (tile size per constraints) tinted (masonry 0xb9b2a6, rough 0xc4bcae); wood per-segment rects with the texture rotated along the segment, tint 0xd9a777; outline 0x1d1a17 stone / 0x1f120a wood, `W + max(0.04, 0.16W)`; door: wood slab across the opening `max(0.13, 0.8W)` thick, edge 0x24140a, knob 0xe8c477; window: frame in outline colour, glass 0x8ccbe8 `max(0.09, 0.45W)` thick, centre bar. Fallback while loading: flat 0x6f685e (stone) / 0x7a5230 (wood).
- [ ] e2e tests (pixel reads with helpers `pixelAtGrid`): a masonry wall's centre pixel is not the plain wall colour and varies along the wall (texture); a thick wall covers a pixel 0.22 squares off its centre line that a thin wall leaves as ground; a plain wall still reads the plain stone colour (0x2f2b27 ± tolerance); the exported image (`renderMapImage`) shows the masonry wall's textured pixel too.
- [ ] Run, fail, implement, run e2e file + `npx vitest run`, commit.

### Task 4: Panel choices

**Files:** Modify `src/ui/propertiesPanel.ts`. Test `tests/e2e/wallStyles.spec.ts`.

**Interfaces — Consumes:** Tasks 1–3.

- Wall tool and Rooms tool sections: two button rows (Style: 4 buttons; Thickness: 3), `data-wall-style="<style>"` / `data-wall-thickness="<thickness>"`, active one marked `.active`, setting `tool.look`.
- Selected walls section (Select tool): the same rows reflecting the first selected wall's `lookOf`; a click applies `setWallLook(selectedWallIds, {…})` once.
- [ ] e2e tests: choose Wood + Thick in the Wall tool, draw a wall → doc wall has wood/thick; select two walls, click Rough stone → both rough, one Ctrl+Z → both back.
- [ ] Run, fail, implement, run whole suite (typecheck, unit, e2e), commit.
