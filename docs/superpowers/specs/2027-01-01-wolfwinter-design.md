# The "Wolfwinter" art pack: design (planned as "Frozen North")

Date: 2027-01-01. Status: approved by the owner on 2027-01-01, with 100 more Gemini requests, the name, and no app
update. Two corrections made with the plan: the crack in the glacier, and the time three packs may take (sections 2 and 7).

A GM's party crosses a frozen bay to a village that has barred its doors, and follows tracks up the glacier to a ship that no sea
could have carried there. Map Maker has one snow ground and nothing to put on it. Wolfwinter is the third art pack, and the first
that comes without a new version of Map Maker: whoever has 0.14.0 or newer finds it under **Art packs…** on the day it goes up.

**Goals:** a GM builds a snowed-in village or an icy lair in ten minutes from pieces that fit together; the pack looks as finished
as the other two and like neither; nobody has to update anything to get it.

**The name.** "Frozen North" is used by several sets on Roll20's marketplace, such as
[this one](https://marketplace.roll20.net/browse/set/15283/frozen-north-map-set) and
[this one](https://marketplace.roll20.net/browse/set/6269/frozen-north). A search on 2027-01-01 found no game product called
"Wolfwinter". There is a [short book of that name from 2020](https://authorwars.com/publications/wolfwinter-810653.html), and
several novels called "Wolf Winter". The name is fixed once the pack is out, because maps point at its pieces by it.

**Not in it:** an app update, snow on the Rooms tool's roofs, a snowy choice in Scatter, caves with edges of ice, falling snow,
selling anything.

**It would have failed if** it looked like Haunted Valley with snow on it, its white pieces vanished on white ground, its pictures
ended up in the public project, or somebody's Swallowed Temples had to be downloaded again because of it.

## 1. The pack: 60 pieces, 69 pictures

A number in brackets is how many versions a piece has. The app already has snow, water, pines, crystals, a campfire, a tent and a
rowboat; nothing here repeats them.

| Group | Pieces |
|---|---|
| Grounds (7) | trodden snow, clear ice, cracked ice, blue glacier ice, black winter water, frozen earth, straw-strewn floor |
| Winter wilds (13) | snowy pine (3), snowy bare tree (2), snowy boulder (2), snowy bush (2), snowdrift (2), snowy log, ice floe (2), ice pillar, ice spikes, ice blocks, ice wall, frozen waterfall, hole in the ice |
| Longhouse (14) | snowed-in longhouse, snowed-in hut, long fire pit, high seat, mead table, fur bed, shield rack, fish-drying rack, loom, ale vat, carved post, bearskin, winter stores, snowy palisade |
| Ships and hunters (10) | longship, wrecked longship, dragon prow, sail and oars, sledge, hide tent, fishing spot, harpoon rack, hide boat, skis and snowshoes |
| Barrows (10) | carved stone (2), barrow mound, king's burial boat, warriors frozen in ice (2), ice altar, ice throne, grave gifts, ring of signs, frost-covered door, stone guardian |
| Beasts (6) | sled dogs, white bear, mammoth skeleton, whale ribs, giant tracks, dark shape under the ice |

- **Look:** the painted style of the art in the app, seen straight from above. White, slate and deep blue, with warm wood, fur and
  firelight as the other half, and dark red as the small accent. Haunted Valley is grey and green, Swallowed Temples is gold and green.
- **White on white:** every snowy piece shows enough dark wood, stone or needle, and a cool blue shade at its edge, to stand out on
  the app's snow. This is looked at for each piece on snow, not only on grass.
- **On a map:** flat things (tracks, the shape under the ice, the ring of signs, the hole, the floes) lie under others; the houses, the
  ice wall, the ice pillar, the barrow and the frost-covered door block sight in Roll20. Every piece has search words, such as
  "viking", "winter", "boat" and "tomb".
- **An invented people:** longships and longhouses, but no real saga, god or place. The signs on stones and shields are made up and
  are not real runes, because some of those are used as hate symbols today. Nothing imitates a living people of the Arctic. No
  gore: the frozen warriors look asleep. Nothing from a published adventure; the test that looks for such names learns the known
  winter ones too.

## 2. Its maps and rooms

**The Ice-Held Ship**, 36 × 26 squares, two floors:

```
 On the ice    the glacier, a great ship frozen in it up to the deck, a wrecked hunters' camp, giant tracks,
               and a long dark crack with steps cut into the ice, down to the caves
 Below         the ship's hold, a hole in its side, and the caves where the ice meets the mountain:
               frozen warriors, a throne of ice, and a way out behind a secret door
```

- The ship is drawn with Map Maker's own wooden walls and planks, so that one can walk on its deck and through its hold.
- **The crack** is painted dark. Map Maker shows the floor beneath only through floors above the ground, not through the ground floor.
- **Caves:** Map Maker draws their edges in dark stone. A test picture on 2027-01-01 showed that this looks right as a rock cave
  with a floor of snow or ice, and not as a tunnel through ice. So the caves here are in the mountain under the glacier.
- Seven notes, a secret door, and what moves in the dark are for the GM only.

**Stillfjord**, 40 × 28 squares: a longhouse village on a frozen bay, with a boat stuck fast, fishing holes, barrows on the
hill, and a dark shape under the ice that only the GM sees.

**Five rooms for the Saved tab:** mead hall, ship's hold, king's barrow, hunters' hut, frost shrine.

The names of both maps were looked for on 2027-01-01, and no game product called so was found.

## 3. What changes, and what doesn't

- **Map Maker itself doesn't change.** The pack asks for 0.14.0, the version that learned to read pack maps with floors. Older
  versions show "Needs Map Maker 0.14.0 or newer".
- **The other two packs stay as they are, byte for byte.** Nobody downloads them again.
- **The public project** gets this design, the plan, a longer list of names to avoid, and the painting tool's new limit. No picture,
  no prompt, no map.
- **The private repository** `map-maker-art` gets the pack, in a folder `wolfwinter`.

## 4. Painting

- **At most 110 Gemini requests:** the 10 that are left and the 100 new ones. The limit goes from 413 to 513 in total, and the
  tool stops there by itself. Swallowed Temples took 100 requests for as many pictures.
- **Three test pieces first:** the snowed-in longhouse, a snowy pine and the blue glacier ice. They are shown to the owner on the app's
  snow, beside pieces of the app. The rest is painted only after their yes.
- Then one group at a time: each piece is looked at on a map before the next group starts, and saved in the private repository.
- A piece that isn't good after three tries gives way to another idea or is left out. Should the requests run short, versions go
  first, the Beasts second. The pack never goes out with fewer than 54 pieces.

## 5. The website

- "Frozen north" leaves "Coming soon", and Wolfwinter joins the library with a page of its own. The home page shows it as the new pack.
- The two maps join the maps page, the five rooms join the rooms.
- The guide and the steps for testers name the third pack. There is no change log page, because there is no new version.

**Order on the day:** the pack goes into the Cloudflare bucket, `packs.json` last, by a small helper that is deleted again
afterwards; it is downloaded once from the live website as a check; then the website's pages; then the note for Discord, because
Map Maker shows a new pack only to those who open **Art packs…**.

## 6. Approaches

- **What goes out.** (a) The pack alone; (b) the pack with an update for snowy roofs, a snowy Scatter choice and ice caves. (b) makes
  winter maps richer, but everybody has to update first, and there is more to build and test. The pack doesn't need it: its houses
  have snow on them. The owner chose **(a)**; (b) can follow when GMs ask for it.
- **The cave under the ship.** (a) A rock cave under the glacier; (b) tunnels through ice, built from ice walls piece by piece; (c) a
  new kind of cave edge. (b) leaves gaps in sight lines, (c) is an app update. **(a).**
- **The ship.** (a) Walls and planks; (b) one big picture. One can't walk through a picture's hold. **(a)**, and the longships in the
  pack are pictures for the harbour.

## 7. How it is tested

- **Pictures:** size, clean edges, no leftover backdrop, seamless grounds, as for the other packs; the pack is at most 12 MB.
- **Maps and rooms:** they open, use only art of the app and of this pack, the ways down lie over each other, and nothing meant for
  the GM shows in the players' files.
- **In the versions people have:** the finished pack is downloaded, opened and exported in 0.14.0 and in 0.15.0, and 0.13.0 answers that
  it needs a newer version.
- **All three packs together:** on one map, in one project, one removed while the others stay. The start screen comes as
  quickly as with two, and the third is ready at most 0.2 seconds after they are.
- **By eye:** every piece on snow and on grass at 70 pixels per square; both maps in full, for players and for the GM.

## 8. What the owner is needed for

1. A yes to this design, then to the plan.
2. A look at the three test pieces, and later at the finished pack and its two maps.
3. A yes before the pack goes onto Cloudflare and the website's pages go live. There is no release to publish.
