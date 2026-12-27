# Art packs, starting with Haunted Valley (0.10.0): design

Date: 2026-12-27. Status: waiting for the owner's approval. Agreed so far: art packs are downloaded, not built in; our own names and
original art instead of published adventures' names; Haunted Valley first, all its art before anything else; at most 300 new Gemini
requests, all for this pack. The other packs (Jungle Tombs, Frozen North, Grand City) come later.

## Intent

GMs run big adventures with a look of their own. A pack gives them the art for one, and whoever doesn't need it doesn't download it, so
Map Maker stays small. Haunted Valley is also the first thing an investor will see, so its art comes first and has to look finished.

Success: on a clean install, a GM gets the pack in one click, and builds a gothic chapel with a graveyard from it in ten minutes. An
investor sees two finished maps that look like a product.

Not a goal: selling packs in the app, accounts, packs made by others, fog or weather effects.

## The pack: 100 pieces, 112 pictures

A number in brackets is how many versions a piece has.

| Group | Pieces |
|---|---|
| Grounds and floors (9) | graveyard ground, dead forest floor, marsh ground, black swamp water, dark marble, dark parquet, worn chapel tiles, wine red carpet, old cellar brick |
| Graveyard (16) | headstone (3), stone cross, open grave, fresh grave, coffin (2: closed, open), velvet coffin, weeping angel, gargoyle, mausoleum, iron fence, bent iron fence, iron gate, grave lantern, gravedigger's barrow, bone heap, dead wreath |
| Castle (22) | pipe organ, feast table, high-backed chair, lord's throne, four-poster bed, velvet settee, candelabra, fallen chandelier, suit of armour, grandfather clock, standing mirror, portrait, drapes, wine red rug, wolf-skin rug, harpsichord, chess table, wine rack, display case, grand staircase, broken furniture, toppled bookcase |
| Crypt and laboratory (14) | lord's tomb, burial niches, stack of coffins, iron cage, shackles, surgeon's table, alchemist's table, jar shelf, strange machine, candle cluster (2), giant web, web cocoon, rats, bats |
| Ritual (8) | summoning circle, chalk circle, dark altar, book on a lectern, crystal ball table, card reader's table, witch's cauldron, wicker effigy |
| Village (17) | black carriage, black horses, traveller's wagon, broken cart, gallows, stocks, scarecrow, lamp post, notice board, boarded well, roadside shrine, barricade, hunter's table, village church, old house, burnt-out cottage, pointed tower |
| Wilds (14) | twisted tree (3), hollow tree, thorn thicket (2), creeping vines (2), gnarled roots, withered bush (3), pumpkins, toadstool ring, crows (2), wolf den, bog pool, stepping stones, broken footbridge, mossy boulder (2) |

- **Look:** the hand-painted style of the art in the app, in cold greys, black and wine red with a little old gold. Everything is seen straight
  from above, so that it can stand beside the art that is there.
- **With it come** two finished maps (a chapel with its graveyard, and a castle hall with its crypt) and five ready-made rooms.
- **No** names, places, people, logos or art from any published adventure. A test looks for the known names.

## Painting

- The requests: 7 used for the three test pieces, 293 left. The 109 other pictures need about 200 to 250, counting repaints. The tool stops at 300.
- In rounds, one group at a time. Each is checked on a map, repainted where it must be, and shown to the owner before the next.
- A piece that is still not good after three tries is replaced by another idea or left out.

## Art packs in the app

- **"Art packs…"** at the bottom of the Library opens a window. Each pack shows a picture, what is in it, its size and **Download** or **Remove**.
- After a download the pack has a group of its own in the Library, and works offline from then on. Search, Scatter, saved rooms and
  versions work as with the built-in art. Its maps show under New map, and its rooms in the Saved tab.
- **Projects** carry the pack pictures they use, as they do with the GM's own art. Another GM can open them without the pack.
- **Removing** a pack asks first, and leaves every project as it is.
- **When it goes wrong:** no internet, a download that breaks off or a damaged file gives a plain message and leaves nothing behind. A pack
  that needs a newer Map Maker says so.
- A new version of a pack shows **Update**. Nothing is downloaded without a click.

## Approaches

- **What a pack is.** (a) One zip file with the pictures and a list; (b) single pictures, fetched when used; (c) a plain folder for
  "Add art folder…", which works today. (b) needs the internet while drawing. (c) has no versions, right sizes, maps or rooms. **(a).**
- **Where packs come from.** (a) The website; (b) inside the app; (c) GitHub releases. (b) is what the owner doesn't want. (c) would mix
  packs with app versions, and the app looks at the newest release for its updates. **(a)**, behind the tester code if packs are to be sold later.
- **How pack art is saved in a project.** (a) As the GM's own art is; (b) only by name. With (b) a map breaks without the pack. **(a).**

## Open

- Both GitHub projects are public. Pictures put there can be copied by anyone, for good. If packs are to be sold one day, they belong in a
  private place from the start. **The owner decides**; until then no pack picture is pushed.

## Rules

- Map Maker itself grows by less than 100 KB. The pack is at most 15 MB.
- Starting the app takes no longer than today with the pack installed, give or take 5 %.
- Every piece is checked by a test: its size, clean edges, no leftover backdrop, seamless grounds.
