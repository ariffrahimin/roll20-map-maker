# Map templates: design

Date: 2026-12-20. Status: approved by the owner in conversation ("finished maps, go with the eight templates").

## Intent

GMs testing Map Maker want to get to a usable battle map fast. The owner wants a choice of ready-made
maps, like the examples on the website, that a GM picks when starting a map and then edits like any
other. The owner's choice: templates are **finished maps** a GM could run tonight with small changes,
not empty layouts. The owner has decided to focus on top-down battle maps (no area or isometric maps).

## Goals

- At least six templates; the owner chose these **eight**:
  1. **Millbrook**: a village on a river: house, tavern, barn, windmill, cottages, two rooms with roofs.
  2. **Greywatch Keep**: battlements between round and square towers, a gatehouse, a flat-roofed hall, a stable.
  3. **The Crossing Inn**: the inn shown inside (stone common room, timber bedroom), river, forest, road.
  4. **The Under-Hollow**: rough-stone chambers cut into a cave, passages, a stream, torches and lights.
  5. **Forest Crossroads**: two roads crossing in thick woods, set up for an ambush (cover, a cart's cargo, a campfire).
  6. **Snowbound Watchtower**: a square tower and a small hut on snow, a frozen-feeling stream, rocks and pines.
  7. **Oasis Ruins**: sand, a pool ringed with bushes and rocks (the art has no palms), broken masonry walls of an old building, a statue.
  8. **Bog Hut**: mud and water, a timber hut with a thatch roof on a rise of grass, a trail, reeds as bushes.
  (1–4 are the website's example maps, rebuilt the same way.)
- The **New map** window (used by both "New project" and the map switcher's "New map") shows a row of
  cards: **Blank** (today's name, width and height fields) plus the eight templates. Each template card
  shows a small picture of the map, its name, its size in squares and one line about it.
- Picking a template and pressing Create makes a new map in the project, already furnished, named after
  the template (the Name field is filled in and can be changed). The size fields do not apply to a template.
- A template map is an ordinary map: every room, wall, door, window, object, path, forest, roof and light
  is editable, and exporting it straight away gives Roll20 the right walls, doors, windows and lights.
- The same template is the same map on every computer, every time.

## Non-goals

- GMs saving their own maps as templates, sharing templates, or downloading more.
- Area, region or isometric maps.
- Resizing a template when creating it.
- Changing the website (it can later reuse these templates for its pictures).

## Anti-goals (failure even if it works)

- A template whose walls in Roll20 don't match its picture, or whose doors aren't doors.
- A template that needs anything not shipped with the app (all art is the starter art).
- The New map window becoming slow to open, or the template pictures depending on drawing the maps live.
- Picking a template replacing or changing the map the GM already has open (it is always a new map).
- Creating a template map being an undoable step that leaves a half-built map (a new map starts with an
  empty undo history, as blank maps do today).

## Approaches

1. **Templates built by code at creation (chosen).** Each template is a small function that builds the map
   with the same model operations the tools use (rooms with floors and roofs, walls with doors and windows,
   objects, paths, scatter areas, lights), as the website's picture script already does. Small to ship,
   always in step with the current map format, and testable without a browser. Cost: each template is code.
2. **Saved map files shipped with the app.** Make each map once, save it as a `.battlemap`, bundle it.
   Simple to load, but each file carries the full paint masks (about 1–2 MB per map) and must be remade
   whenever the map format changes.
3. **Pictures only.** Ship images as a ground layer. Rejected: not editable, and walls would not come along
   to Roll20, which is the app's whole point.

## Decided

- Templates live in the app as code (approach 1), one builder per template, each returning a new map.
- Template pictures for the cards are **pre-rendered images shipped with the app**, made by a script that
  builds each template in the test build and exports it small (approach 1's maps, rendered once). The
  window never draws maps live.
- Built maps use the default layers (base paint layer, Objects, Walls, Lights, Roofs), like a blank map.
- Rooms in templates are made exactly as the Rooms tool makes them (floors painted, walls of the chosen
  style, roofs as Roofs groups), so they edit like hand-drawn rooms.

## Left to the builder

- The exact layout of templates 5–8 within the descriptions above; sizes between 24 and 32 squares a side.
- The card layout and styling, in the app's current look (light and dark).
- How the builder functions share helpers with each other and with the website's picture script.
