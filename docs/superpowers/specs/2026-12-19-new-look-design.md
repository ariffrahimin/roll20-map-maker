# New look (update 1 of 2) — design

## Why

A GM tester said the app "looks too AI slop". Today every control is the same grey pill
with a bright-blue highlight, the top bar is fifteen look-alike text buttons, the font is the
system default, the start screen is two buttons on an empty page, and the Scatter panel is a
cramped grid of checkboxes and "more" buttons. The tester also uses Inkarnate and expects a
tool that feels made for GMs.

Success: a GM opening the app feels it is a real map-making tool with its own character, and
can find every feature they had before without hunting.

This is update 1. Update 2 adds layers (see `2026-12-19-layers-design.md`); this update leaves
room for the layers panel but does not build it.

## Decided with the owner

- **Two themes.** Light is "Field journal" (parchment, ink, rubric red); dark is "Slate and
  ember" (neutral slate, one ember-orange accent). Mockups: the design canvas "Map Maker new
  look and layers" (https://claude.ai/artifact/TJXECHsycGH47pgzvq4iMW), artboards C and B.
- **Stay on the current stack** (Tauri 2 + TypeScript + PixiJS). No rewrite.
- **Ship as its own update**, before layers.

## Goals

- Every feature that exists today is still reachable, with the same keyboard shortcuts.
- The layout of the mockup: top bar with menus, map switcher, undo/redo, save status and
  Export; a labelled icon tool rail on the left; a library panel; the map; a right panel; a
  status bar under the map.
- Light and dark themes, following the computer's setting by default, switchable in View.
- Text and controls pass contrast (4.5:1 text, 3:1 icons and control edges) in both themes.

## Non-goals

- Layers, the layers panel and the "Placing on" footer (update 2).
- New editing features. Small exceptions that the layout needs: zoom −/+ buttons and a zoom
  percentage in the status bar, and a search box over the library.
- Library categories beyond the groups the app already has (Starter, each art folder,
  Imported).

## Anti-goals

- Gradients, glows, emoji, coloured left-border cards, or anything that reads as generic
  template UI: that is the complaint being fixed.
- Moving a feature somewhere a current user can't find it. Menus hold what the top-bar buttons
  held; the map switcher holds what the Maps panel held.
- Fonts or icons loaded from the internet: the app must look right offline.

## The look

Design tokens become CSS custom properties on `:root`, one set per theme, chosen by
`data-theme="light" | "dark"` on `<html>`.

| Token | Light (Field journal) | Dark (Slate and ember) |
|---|---|---|
| app background | `#e7dcc4` | `#121418` |
| bar (top bar, rail, status bar) | `#efe6d2` | `#15181c` |
| panel | `#f6efdf` | `#181b20` |
| raised (hover, selected tab) | `#ebe1ca` | `#22262d` |
| field (inputs) | `#fffaf0` | `#101215` |
| line | `#d2c3a2` | `#2c3139` |
| text | `#2a2119` | `#e8eaed` |
| muted text | `#6a5944` | `#9ba4af` |
| faint icon | `#8f7d61` | `#6f7884` |
| accent | `#9c2e1b` | `#f08c4e` |
| text on accent | `#fbf5e8` | `#1c1007` |
| selected background | `#ecd8b8` | `#352419` |
| behind the map | `#d8ccb0` | `#0b0d10` |
| danger | keep a red that passes 4.5:1 on panel in each theme | |
| corner radius | 3px | 4px |

Type:
- Light: headings EB Garamond 600 italic (panel titles about 20px); body Source Sans 3, 14px.
- Dark: headings IBM Plex Sans Condensed 600, 12px, uppercase, letter-spacing 0.09em; body
  IBM Plex Sans, 13px.
- Fonts are bundled with the app as woff2 files (all four are SIL Open Font License); add them
  to the app's credits/licences file.

Icons: a small set of stroke icons drawn in the app's own code (24px grid, 1.7px stroke,
`currentColor`), as in the mockup: select, paint, walls, rooms, scatter, paths, lights, grid,
undo, redo, export, search, chevrons, plus, more, flip, to-front, delete, eye, lock (eye and
lock are for update 2 but cost nothing to add now). No icon library dependency.

Focus: every control shows a visible focus ring in the accent colour.

## The layout

Window grid: top bar 52px; below it, tool rail 68px | library 272px | map (fills) | right
panel 304px; a 34px status bar under the map only.

**Top bar**, left to right:
- App mark and "Map Maker" in the heading font.
- Menus **File**, **Edit**, **View** (built on the existing `showMenu`). Each item shows its
  shortcut.
  - File: New project, Open project…, Save, Save as…, Export for Roll20…, Close project
    (today's "Projects" button).
  - Edit: Undo, Redo.
  - View: Show grid (checked state), Theme ▸ System / Light / Dark.
- **Map switcher** button: "<project name> / <map name> ▾". It opens a panel holding everything
  the Maps panel has today: the project name (click to rename), the list of maps (click to
  open; ⋯ or right-click for Rename, Duplicate, Move up, Move down, Export as .battlemap…,
  Delete; broken maps marked as today), and New map / Import map… buttons.
- Spacer; save status ("All changes saved" / "Unsaved changes", from the session's dirty flag).
- Undo and Redo icon buttons.
- **Export for Roll20** as the one accent-filled button.

**Tool rail**: one button per tool with icon and a label under it (Select, Paint, Walls, Rooms,
Scatter, Paths, Lights), the active tool in the selected background and accent colour; a
divider; Grid toggle. Tooltips keep the shortcut letters.

**Library panel** (replaces the Ground/Objects tabs and the ground-slot grid):
- Title "Library"; tabs **Objects** and **Textures**; a search box filtering by name; source
  chips (All, then one per library group); a grid of three tiles per row (thumbnail plus
  label); "Add art folder…" at the bottom.
- Objects: clicking a tile arms placement exactly as today (one click places, Shift keeps
  placing, clicking the armed tile again stops).
- Textures: "On this map" — the textures the map uses (today's up-to-8 ground slots) as a row
  of swatches above the library grid. Clicking any texture (on-map or library) chooses it for
  the Paint tool and switches to Paint. A library texture not yet on the map takes the first
  free slot; one already on the map just becomes the chosen one. With all 8 used, a menu asks
  which on-map texture to replace. Each on-map swatch has a ⋯ / right-click menu with
  **Swap texture…**: the next library texture clicked replaces it everywhere it is painted
  (today's pick-a-slot-then-a-texture behaviour, `setGroundSlot`). There is no "remove"
  today and none is added.
- Source chips come from the library's existing groups (`library.groups(category)`), which
  today are shown as headings ("Starter", each art folder, "Imported").

**Map area**: unchanged drawing; new background colour per theme. When the theme changes the
renderer's own colours that depend on the UI (grid line colour, selection colour, handles)
follow the accent colour of the theme.

**Status bar**: map size in squares, "Exports at 70 px a square" (or the chosen export
resolution), spacer, zoom − / percentage / +. The buttons zoom about the map's centre.

**Right panel**: today's properties panel, restyled: tool options when nothing is selected,
the selection's properties when something is, the Map section (name, size) last. Sections get
the heading style; fields use the field style; segmented controls (wall style, thickness,
paint mode) become the tab style from the library. The **Scatter** props picker is re-laid out
as a list: one row per prop with checkbox, thumbnail, name and a "versions" button, instead of
the two-column checkbox grid.

**Start screen**: same content (New project, Open project…, Recent list, restore banner) in a
centred card in the theme, with the app mark and name in the heading font, and the recent list
as rows (name, file, map count, last edited) instead of bare text.

**Dialogs and pop-up menus**: restyled with the tokens; no behaviour change.

## Theme setting

Stored where the app keeps its other local settings (the builder finds where recent projects
and art folders are remembered and uses the same mechanism). `system` (the
default) follows `prefers-color-scheme` live; `light` and `dark` override it.

## Constraints

- All existing behaviour, shortcuts and file formats unchanged.
- Existing unit tests unchanged. Browser tests that click moved controls are updated to the
  new places (File menu, map switcher, Textures tab); none is deleted without a replacement
  that checks the same behaviour.
- Contrast as above in both themes, checked by a unit test over the token table.
- Must work at the smallest window the app allows today; panels scroll rather than clip.

## Approaches considered

1. **Restyle in place** (tokens, fonts, icons; keep the current grid and panels).
   Cheapest, but keeps the fifteen-button top bar and the left Maps panel, which are a large
   part of the complaint.
2. **New layout with the existing UI code** (chosen). Rebuild the shell grid, top bar, rail,
   library and map switcher in the current small DOM helper (`h()`), keep the properties panel's
   logic and restyle it. Matches the mockup, no new dependencies.
3. **Move the interface to a UI framework** (React or similar). Easier to build large panels
   later, but rewrites every panel for no visible gain now, and the tests' hooks all change.

## Left to the builder

- Exact spacing and sizes inside panels, matching the mockup where it shows them.
- How the map switcher panel is built (a dialog-like popover is fine) as long as it is keyboard
  reachable and closes on Escape and outside click.
- Which test hooks (`data-*` attributes) to keep: prefer keeping existing names where the
  control still exists, so test changes stay small.
