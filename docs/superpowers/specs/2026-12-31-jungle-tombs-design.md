# 0.14.0 "Swallowed Temples": design (planned as "Jungle Tombs")

Date: 2026-12-31. Status: approved by the owner on 2026-12-31, with the name Swallowed Temples.

A GM's party hacks through the jungle, finds a temple the forest has swallowed, and goes down into the tomb beneath it. Map Maker
can draw all of that except for the jungle: there is no palm, no idol and no stake pit in it. Swallowed Temples is the second art
pack, downloaded like Haunted Valley. Its big map also shows what the last three updates are good for, with secret doors, notes
and three floors in one building.

**Goals:** a GM builds an overgrown temple in ten minutes from pieces that fit together; the pack looks as finished as Haunted
Valley and nothing like it; its pictures are kept in a private place, so that the owner can still decide to sell it.

**The name.** "Jungle Tombs" is taken: 1985 Games sells a map set of that name on
[Roll20's own marketplace](https://marketplace.roll20.net/browse/set/17563/jungle-tombs), made for a published adventure, and our
GMs are Roll20 users. A search on 2026-12-31 found no game product called "Swallowed Temples". It is this design's proposal, and
the owner decides; the name has to stand before the pack is built, because maps point at its pieces by it.

**Not in it:** selling anything, accounts, new tools, weather or moving water, art for the other two packs, sending a saved room as
a file (planned as 0.14.1).

**It would have failed if** the pack looked like Haunted Valley painted green, the two packs couldn't stand on one map, its
pictures ended up in the public project, or someone with 0.13.0 got an error in place of "needs a newer Map Maker".

## 1. The pack: 60 pieces, 69 pictures

A number in brackets is how many versions a piece has. The app already has a campfire, a tent, a rowboat, a pressure plate, a
sarcophagus and a spiked pit; nothing here repeats them.

| Group | Pieces |
|---|---|
| Grounds (7) | jungle floor, jungle mud, green river water, overgrown flagstones, golden sandstone blocks, worn sun tiles, bamboo matting |
| Jungle (14) | palm (3), jungle tree (2), giant fern (2), banana plant, bamboo clump (2), giant roots (2), hanging vines (2), elephant-ear plant, jungle flowers, mossy fallen trunk, snapping plant, overgrown boulder (2), lily pads, coiled snake |
| Temple (16) | giant stone head, jaguar idol, golden idol, sun altar, serpent pillar, overgrown broken pillar, sun disc, wide temple steps, king's coffin, painted urns (2), offering bowl, treasure heap, burial shelf, stone slab door, carved wall mask, vine-covered rubble |
| Traps (8) | stake pit, leaf-covered pit, dart wall, rolling boulder, swinging blade, snake pit, fire-breathing face, stone dial |
| Expedition (10) | rope bridge, snapped rope bridge, expedition tent, hammock, canoe, map table, supply heap, bamboo fence, bamboo hut, lookout platform |
| Beasts (5) | giant lizard skeleton, huge skull, nest of eggs, crocodile, giant footprints |

- **Look:** the painted style of the art in the app, seen straight from above. Deep greens, warm golden stone and wet earth, with
  turquoise and red as small accents. Haunted Valley is cold and grey; side by side, a glance tells them apart.
- **On a map:** flat things (pits, footprints, lily pads, matting, vines) lie under others; the hut, the stone head and the slab
  door block sight in Roll20. Every piece has search words, such as "trap", "ruin", "snake" and "camp".
- **An invented people:** the temple's builders are ours. No signs of a living religion, no copy of a real monument, no people
  shown as savages, no gore. No name, place or logo from a published adventure; the test that looks for such names learns the
  known jungle ones too.

## 2. Its maps and rooms

**The Drowned Sun**, a temple with three floors, 40 × 32 squares:

```
 Above     the sun altar on the temple's roof, wide steps, the jungle all around below
 Ground    overgrown halls round a court, a dart wall, a secret door behind the jaguar idol,
           stairs down behind a second secret door
 Below     a flooded crypt with stepping places, the snake pit, the king's coffin and the treasure
```

- Both secret doors and all four traps are for the GM only. Eight notes say what is in each room, in our own words and without the
  rules of any game.
- Its floors fit, stairs over stairs, like The Crossing Inn's.

**Heron Crossing**, 36 × 26 squares: an expedition's camp on both banks of a jungle river, with a rope bridge, canoes, huts, a
lookout, and something large that left footprints.

**Five rooms for the Saved tab:** idol chamber, trapped corridor, flooded tomb, snake shrine, expedition camp.

The names of both maps were looked for on 2026-12-31, and no game product called so was found.

## 3. What changes in the app

- **A pack's map can have floors.** New map shows its card with "3 floors", as it does for The Crossing Inn, and choosing it adds
  the whole building. The pack's list says which floors a map has; the maps themselves carry no floor of their own, so two copies
  of the temple in one project stay two buildings.
- **Older versions:** the pack asks for 0.14.0. In 0.10.0 to 0.13.0 the Art packs window then shows "Needs Map Maker 0.14.0 or newer"
  and no Download button. A map from the pack opens in them as before, one map for each floor, with its pictures.
- **Two packs at once:** each has its group in the Library, its maps under New map and its rooms in the Saved tab. **Remove** says
  the name of its pack to a screen reader.
- **Haunted Valley** stays version 1, byte for byte. Nobody downloads it again.
- Map Maker itself grows by less than 20 KB.

## 4. Where the pictures live

This project is public, and what is in it once can be copied for good. The rule for packs already says so. So:

- **A private GitHub repository, `map-maker-art`**, holds the pack's pictures, the words they are painted from, its maps and its
  rooms. The owner makes it with one tap in the app; private storage is free. It runs no automatic checks, so it costs no minutes.
- In a working session it is checked out inside this project as `private-packs/`, which git ignores here. The painting tool, the
  pack builder and the tests find a pack there as they find one in `packs/`.
- **The tests of the pack's pictures run where the private folder is**, which is in the working session before each release. GitHub's
  checks here don't see it and skip them; they test packs, with floors too, on the small test pack.
- **What the public does see:** the website's small pictures (150 pixels), pictures of its maps, and the finished pack. It is a
  free download for now, and whoever downloads it has its art. The private place keeps the originals and the choice.
- Haunted Valley stays where it is, public, as decided on 2026-12-27.

**Onto the website:** the finished file goes from the private repository to the private Cloudflare bucket `map-maker-packs`, by a
small helper that is put on the owner's Cloudflare account, copies three files and is deleted again, as with Haunted Valley. If that
way is barred, the owner uploads the three files on Cloudflare's own page.

## 5. Painting

- **At most 110 Gemini requests**, so that at least 19 of the 129 are left. The tool's limit is set to 413 in total (303 used until
  now), and it stops there by itself.
- **Three test pieces first:** the giant stone head, a palm, and the jungle floor. They are shown to the owner on a map, beside
  pieces of the app. The rest is painted only after their yes.
- Then one group at a time: each piece is looked at on a map before the next group starts, and saved in the private repository.
- A piece that isn't good after three tries gives way to another idea or is left out. Should the requests run short, versions go
  first, pieces of the Beasts group second. The pack never goes out with fewer than 54 pieces.

## 6. The website

- "Jungle tombs" leaves "Coming soon", and Swallowed Temples joins the library, with a page like Haunted Valley's; the home page shows it as the new pack.
- The two maps join the maps page, the five rooms join the rooms.
- A change log page, a line in the guide (a pack's map can have floors), and steps for testers: download the pack, start The Drowned
  Sun, export all its floors, and put both packs on one map.

**Order on the day:** the release is published and its installers are attached; then the pack goes into the bucket, `packs.json`
last; then the website's pages. That way nobody is told to update to a version that isn't there yet.

## 7. Approaches

- **What the update is.** (a) A pack with the change it needs; (b) a pack without floors, which needs no update of the app; (c) the
  pack and shared rooms together. (b) is quicker, but gives up the map that shows best what Map Maker can do. (c) mixes two things
  to test. **(a).**
- **Where the art lives.** (a) A private repository; (b) this public one; (c) only the Cloudflare bucket. (b) can't be taken back.
  (c) keeps no history and no words beside the pictures. **(a).**
- **How a pack tells of floors.** (a) The pack's list names each map's floors; (b) each map carries its own, as in a project. With
  (b) the maps of a pack would bring the same building mark into every project. **(a).**
- **Which theme.** Frozen North and Grand City would cost the same. Swallowed Temples comes first because tombs use secrets, traps, notes
  and floors, and because it looks least like Haunted Valley.

## 8. How it is tested

- **Pictures:** size, clean edges, no leftover backdrop, seamless grounds, as for Haunted Valley; the pack is at most 12 MB.
- **Maps and rooms:** they open, use only art of the app and of this pack, stairs lie over stairs, and nothing meant for the GM shows
  in the players' files.
- **Packs with floors:** built, read, started from twice in one project, saved, opened again; a pack whose floors are missing or
  wrong is refused as damaged, and leaves nothing behind.
- **An older app:** 0.13.0's own reader is given the new pack and answers "needs a newer version".
- **Both packs together:** on one map, in one project, one removed while the other stays. With both, the packs are ready within half
  a second of the start screen.
- **By eye:** every piece on a map at 70 pixels per square; both maps in full, for players and for the GM.

## 9. What the owner is needed for

1. A yes to this design and to the new name, then to the plan.
2. One tap to make the private repository.
3. A look at the three test pieces, and later at the finished pack and its two maps.
4. A yes before the merge, and publishing the release.
