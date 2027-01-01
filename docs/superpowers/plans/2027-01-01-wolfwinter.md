# "Wolfwinter" Art Pack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The third art pack, 60 winter pieces with two finished maps and five rooms, online without a new version of Map Maker.

**Architecture:** Everything of the pack lives in `private-packs/wolfwinter/`, made like `private-packs/swallowed-temples/`; the painting tool, the builder and the tests find it there by themselves. What both private packs check about their maps moves to `private-packs/shared/`. This public repository gets only a new limit for the painting tool and a longer list of names to avoid. `src/` doesn't change.

**Tech Stack:** TypeScript, Vitest 5, Playwright 1.63, sharp; Gemini through `tools/art`; Cloudflare R2 and Pages. Nothing new.

**Spec:** `docs/superpowers/specs/2027-01-01-wolfwinter-design.md`. How a pack is made: `docs/packs.md`.

## Global Constraints

- The pack: id `wolfwinter`, name "Wolfwinter", version 1, needs `0.14.0`; 60 pieces, 69 pictures (never fewer than 54 pieces), 2 maps, 5 rooms, at most 12 MB.
- `git diff origin/main -- src src-tauri package.json` stays empty: no app update.
- The pack's pictures, prompts, maps and rooms are never in this public repository, on any branch. They are in `map-maker-art`, pushed to its `main`.
- Gemini: at most 110 new requests, 513 in total. `--allow-over` is never used. Nothing is painted after the three test pieces until the owner says yes.
- Every piece is seen straight from above. Invented people, places and signs: no real runes, no real saga, god or place, nothing that imitates a living people of the Arctic, no gore, no name from a published adventure.
- The other packs stay the same, byte for byte: Haunted Valley sha256 `41beec6eb117998180e2b416b8051a3d43c34805efcd81431ec31453b7645fe2`; Swallowed Temples 9,671,169 bytes, with the sha256 in `private-packs/built/packs.json`.
- On the website, nothing about how the pictures are made.
- Branch `wolfwinter` here and on the website. Nothing is merged, uploaded to Cloudflare or put live without the owner's yes.
- Playwright: one run at a time, `--trace off`; no `npm run build` while it runs.

## Review Focus

1. A snowy piece on snow: it has to be found at a glance, and its edge may show no pink or green of the backdrop, which white paint takes on most easily. Tasks 2 and 3.
2. The ship's hull has slanting walls: no way through and no line of sight where two meet, and the check that walks the map has to see them. Tasks 1 and 4.
3. Someone with both older packs opens **Art packs…** after the new list is online: both still say installed, no update is offered, nothing is downloaded again. Task 6.
4. The players' picture of Stillfjord and of the caves: no dark shape, no note, no secret door. Tasks 4 and 5.
5. The session's machine is replaced in the middle of the painting: the pictures and the count of requests are still there. Task 2.

---

### Task 1: Room for the pack

**Files:**
- Modify: `tools/art/generate.ts` (`CALL_LIMIT` 413 → 513 and its comment), `tools/art/README.md` (the numbers), `tests/unit/art/adventureNames.ts`
- Private: create `shared/mapChecks.ts`, `shared/mapChecks.test.ts`, `wolfwinter/pieces.ts`, `wolfwinter/ids.ts`, `wolfwinter/info.ts`, `wolfwinter/pack.ts`, `wolfwinter/pack.test.ts`; delete `swallowed-temples/mapChecks.ts`; modify `swallowed-temples/pack.test.ts`

**Interfaces:**
- Produces, in `shared/mapChecks.ts`, what `swallowed-temples/mapChecks.ts` has now, for any pack:

```ts
export interface PackOf { prefix: string; pieces: Piece[]; info: Record<string, PieceInfo>; /** Ids one can walk through, and that may stand in others. */ soft: Set<string> }
export function checksFor(pack: PackOf): { nameOf; isSolid; covers; unknownArt; misplaced; walk; cutOff; groundIs };
```

  The signatures of the eight stay as they are. `walk` also stops at walls that are neither level nor upright.
- Produces, in `pieces.ts`, `GROUPS` with the ids below; a number after · is the count of versions. Grounds are 6 × 6 squares, the rest as given; those marked * are painted at 128 pixels a square.

| Group | Pieces |
|---|---|
| Grounds | `trodden-snow`, `clear-ice`, `cracked-ice`, `glacier-ice`, `winter-water`, `frozen-earth`, `straw-floor` |
| Winter wilds | `snowy-pine` 3×3 ·3, `bare-winter-tree` 3×3 ·2, `snowy-boulder` 2×2 ·2, `snowy-bush` 1×1 ·2, `snowdrift` 3×2 ·2, `snowy-log` 3×1, `ice-floe` 2×2 ·2, `ice-pillar` 2×2, `ice-spikes` 2×2, `ice-blocks` 2×2, `ice-wall` 4×1, `frozen-waterfall` 3×2, `ice-hole` 2×2 |
| Longhouse | `snowy-longhouse` 5×9*, `snowy-hut` 4×4*, `fire-pit` 1×4, `high-seat` 2×2, `mead-table` 4×1, `fur-bed` 1×2, `shield-rack` 3×1, `fish-rack` 3×1, `loom` 2×1, `ale-vat` 2×2, `carved-post` 1×1, `bearskin` 2×2, `winter-stores` 2×2, `snowy-palisade` 3×1 |
| Ships and hunters | `longship` 3×9*, `wrecked-longship` 4×6*, `dragon-prow` 1×2, `sail-and-oars` 3×2, `sledge` 1×3, `hide-tent` 3×3, `fishing-spot` 2×2, `harpoon-rack` 2×1, `hide-boat` 1×3, `skis` 1×2 |
| Barrows | `carved-stone` 1×1 ·2, `barrow-mound` 5×5*, `burial-boat` 2×5, `frozen-warriors` 2×2 ·2, `ice-altar` 3×2, `ice-throne` 2×2, `grave-gifts` 2×2, `ring-of-signs` 3×3, `frost-door` 2×1, `stone-guardian` 2×2 |
| Beasts | `sled-dogs` 2×2, `white-bear` 2×3, `mammoth-skeleton` 5×3, `whale-ribs` 3×4, `giant-tracks` 2×3, `shape-under-ice` 4×6* |

- [ ] **Step 1: Write the failing tests**
  - `shared/mapChecks.test.ts`: on a small map with a hull of four slanting walls, `walk` from outside doesn't reach the inside, and does once one wall is an opening; a crate across a slanting wall is `misplaced`.
  - `wolfwinter/pack.test.ts`: the counts by group are `{ Grounds: 7, 'Winter wilds': 13, Longhouse: 14, 'Ships and hunters': 10, Barrows: 10, Beasts: 6 }`, 60 pieces, 69 pictures.
  - `ADVENTURE_NAMES` also finds "Icewind Dale", "Auril", "Frostmaiden", "Ten-Towns", "Bryn Shander", "Ythryn", "Reign of Winter", "Irrisen" and "Skyrim", and doesn't find "Wolfwinter", "Stillfjord" or "The Ice-Held Ship".
- [ ] **Step 2: Run** `npx vitest run tests/unit/art private-packs`. Expected: FAIL, no `shared/mapChecks`, no pieces.
- [ ] **Step 3: Implement.** Two walls cross by the signs of their four triangles, for any angle. Prompts are built as in `swallowed-temples/pieces.ts` (`OVERHEAD`, `FLAT`, `TOP`, `backdrop`), with two common sentences: one for snow and ice ("snow in clean white with cool slate-blue shade, a good part of the dark wood, stone or needles left bare so that it stands out on snow, even light, no glow"; ice is milky and solid, never see-through), and one for things people made ("dark weathered wood, grey stone, brown fur and iron, a little faded dark red"). Snow and ice on green, green needles on magenta. Signs: "a few invented angular marks that belong to no alphabet".
- [ ] **Step 4: Run** the same. Expected: PASS, with Swallowed Temples' tests unchanged but for the import. `npm run art -- --pack wolfwinter --dry-run` says 69 images, 403 of 513.
- [ ] **Step 5: Commit** here "chore(art): room for 100 more requests"; commit and push the private repository.

### Task 2: Three pieces to look at

**Files:** private: `wolfwinter/pictures/`, `wolfwinter/raw/`, `requests.log`

- [ ] **Step 1: Paint** `snowy-longhouse`, `snowy-pine-1` and `glacier-ice`. Expected: clean, in at most 9 requests. After every run, commit and push log, raw and clean pictures.
- [ ] **Step 2: Measure the edges** of the two props: among pixels with alpha between 10 and 245, none leans to the backdrop's colour (for the green one, green more than 12 above both others; for the magenta one, red and blue both more than 12 above green).
- [ ] **Step 3: Show the owner** one picture: the three on a map at 70 px per square, half on the app's snow and half on its grass, beside a starter pine, a cottage and a piece of each other pack. Ask for their yes, and end the turn. A no changes the common sentences, and the three are painted again.

### Task 3: The other 66 pictures

**Files:** private: `wolfwinter/pictures/`, `wolfwinter/raw/`, `wolfwinter/info.ts`, `wolfwinter/pack.test.ts`

**Interfaces:**
- Produces: `info.ts`, `Record<string, PieceInfo>`, as Swallowed Temples has it. Words by group (`Grounds` "floor ground", `Winter wilds` "winter snow ice", `Longhouse` "viking longhouse village", `Ships and hunters` "viking hunter", `Barrows` "tomb barrow burial undead", `Beasts` "beast animal"), and words by kind, so that "boat", "tree", "trap", "throne", "bed", "fire", "shield", "fish" and "dog" find what they should. Labels where the id won't do: `winter-water` "Black winter water", `ice-hole` "Hole in the ice", `burial-boat` "King's burial boat", `frozen-warriors` "Warriors frozen in ice", `shape-under-ice` "Dark shape under the ice", `skis` "Skis and snowshoes", `glacier-ice` "Blue glacier ice".
  - `flat`: `ice-hole`, `ice-floe`, `giant-tracks`, `ring-of-signs`, `shape-under-ice`, `bearskin`; `under`: the same.
  - `sight`, traced from the paint: `snowy-longhouse`, `snowy-hut`, `ice-wall`, `ice-pillar`, `barrow-mound`, `frost-door`, `stone-guardian`.

- [ ] **Step 1: Write the failing test** of these rules in `pack.test.ts`, as Swallowed Temples has it. Run `npx vitest run tests/unit/art private-packs`. Expected: FAIL.
- [ ] **Step 2: Paint group by group** (Grounds, Winter wilds, Longhouse, Ships and hunters, Barrows, Beasts), up to 4 side by side. After each: the sheet, a trial map on snow and on grass at 70 px per square, and the edges as in Task 2; what isn't right is painted again, at most three times in all; then commit and push. At 95 of the 110 requests with a group still to go, extra versions are dropped first, then Beasts.
- [ ] **Step 3: Write `info.ts`.**
- [ ] **Step 4: Run** `npx vitest run tests/unit/art tests/unit/packs private-packs`. Expected: PASS but for the cover and the map pictures, which Task 6 makes.
- [ ] **Step 5: Commit** and push the private repository.

### Task 4: The Ice-Held Ship

**Files:** private: `wolfwinter/maps/iceHeldShip.ts`, `wolfwinter/pack.ts`, `wolfwinter/pack.test.ts`

**Interfaces:**
- Consumes: `checksFor`, `MapBuilder` with `gmOnly`, `note`, `label`, `wall`, `cave`, `fillRock`.
- Produces: `iceHeldShip`, `{ id: 'ice-held-ship', blurb: 'A great ship frozen into a glacier, its hold, and the caves under the ice.', build, others }`, 36 × 26; floors "The Ice-Held Ship" and "The Ice-Held Ship, hold and caves" (below).

- [ ] **Step 1: Write the failing tests**
  - Two floors of one size, the same every time; two ways down that match in both directions: the hatch in the deck to the hold, and the steps in the crack to the caves.
  - The hull is closed on both floors: from the ice, `walk` doesn't reach the hold except by the hole in its side, below, and the deck only over the gangplank.
  - One secret door, between the throne cave and the way out; without it nobody reaches that way out from the caves.
  - Seven notes over both floors, each with a title and more than 60 letters, none with a game's rules (the `RULES` pattern of Swallowed Temples); `playersMap` of each floor has no note, no secret door and nothing of a GM layer.
  - Everything stands well (`misplaced`, `unknownArt` empty), each floor has at least two lights, and the cellar floor is rock around its caves.
  - The two floors use at least 30 of the pack's pieces.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Build it.** On the ice: the ship about 16 squares long with a slanting bow and stern, wooden walls, planks, mast and benches; the crack; the hunters' wrecked camp; tracks that lead to the crack. Below: the hold with stores and burial gifts, the hole in its side, the cave of the frozen warriors, the throne of ice, the secret way out.
- [ ] **Step 4: Run** it. Expected: PASS. Look at both floors at 140 px per square, for players and for the GM, and mend what looks empty, stiff or wrong. Export the ship as `.uvtt` and see that its slanting walls meet.
- [ ] **Step 5: Commit** and push the private repository.

### Task 5: Stillfjord and five rooms

**Files:** private: `wolfwinter/maps/stillfjord.ts`, `wolfwinter/rooms.ts`, `wolfwinter/pack.ts`, `wolfwinter/pack.test.ts`

**Interfaces:**
- Produces: `stillfjord`, 40 × 28, "A longhouse village on a frozen bay, its barrows, and something dark under the ice."; rooms (`PackRoom[]`): `mead-hall` 10×7, `ships-hold` 10×5, `kings-barrow` 9×8, `hunters-hut` 6×5, `frost-shrine` 8×8.

- [ ] **Step 1: Write the failing tests:** Stillfjord has at least four houses, the longship stands on ice, the barrows on land, every house door and the shore can be walked to from the road; nothing stands in the black water but floes; at least three notes, and the dark shape is on a GM layer and not in `playersMap`; the village has its name on the map for all to read. Each room is as large as its label says (`clipSize`), lit, has words to find it by and a door or an opening. Both maps and the five rooms together use every ground and all but at most three of the other 53 pieces.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Build them.** One house of the village is a real one, with walls, furniture and a wooden roof that can be hidden; the others are pictures.
- [ ] **Step 4: Run** it. Expected: PASS. Look at all of them at 140 px per square, for players and for the GM.
- [ ] **Step 5: Commit** and push the private repository.

### Task 6: The whole pack in the app people have

**Files:** private: `wolfwinter/pictures/` (`cover.webp`, `maps/`, `rooms/`), `wolfwinter/pack.test.ts`, `built/`; here: `docs/packs.md` (Wolfwinter's cover beside the others')

- [ ] **Step 1:** `npm run pack -- haunted-valley swallowed-temples wolfwinter`, then `pictures.mjs` for its maps, rooms and cover (a part of Stillfjord), then the pack again. Expected: the two older files have the checksums in Global Constraints.
- [ ] **Step 2: Tests of the finished file**, as Swallowed Temples has them: 60 pieces, 69 pictures, maps with 2 and 1 floors, 5 rooms, at most 12,000,000 bytes, the same from every build, names and words for each piece, no adventure name anywhere in it; `readPack(zip, '0.13.0')` says newer, `0.14.0`.
- [ ] **Step 3: In the two versions people have,** built from the tags `v0.14.0` (a worktree at `b40e51a`) and `v0.15.0`, with a stand-in for the website:
  - both older packs installed from the old list; then the new list: they still say installed, no update is offered, no zip of theirs is asked for, and Wolfwinter can be downloaded;
  - a map with pieces of all three packs; The Ice-Held Ship started twice, saved, opened, exported; Wolfwinter removed, and the map is still whole; a project saved in 0.15.0 opens in 0.14.0;
  - the start screen comes as quickly with three packs as with two, and the third is ready at most 0.2 s after them (five starts each, medians).
  Remove the worktree.
- [ ] **Step 4: Look** at every piece at 70 px per square on snow and on grass, and at the Library's and the window's pictures of the pack. Send the owner one sheet with all pieces, both maps and the cover.
- [ ] **Step 5: Commit** in both repositories; here "docs: Wolfwinter's cover".

### Task 7: The website

**Files (site branch `wolfwinter`):**
- Create: `content/art-packs/wolfwinter.json`, `public/img/pieces/wolfwinter/`, pictures in `public/img/maps/` and `public/img/rooms/`
- Modify: `content/art-packs/later.json`, `content/maps.json`, `content/guide.md`, `content/testing.md`, the unit tests that count maps and packs

- [ ] **Step 1: Write the failing tests:** the pack's page has its six groups and 60 pieces, two maps and five rooms, "needs Map Maker 0.14.0 or newer"; the art pack page lists it first, Swallowed Temples second, Haunted Valley third; the home page shows it as the new pack; "Coming soon" has Grand city only; every picture that content names exists.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Write the pages.** Testers' checklist: download the pack without updating; walk from the deck to the throne in The Ice-Held Ship; does every snowy piece stand out on snow; put three packs on one map. No change log page. `date` is the day it goes online.
- [ ] **Step 4: Run** `npm test` and all browser tests. Expected: PASS. Look at the pages at 1440 and 390 px.
- [ ] **Step 5: Commit** "content: the Wolfwinter art pack" and push.

### Task 8: Final check, and online

- [ ] **Step 1:** Here `npm run typecheck`, `npm test`, `npm run build`, all browser tests; the site's two suites. `git diff origin/main -- src src-tauri package.json` is empty, and `git log --name-only origin/main..HEAD` names no picture, prompt or map of the pack.
- [ ] **Step 2:** The review by one fresh reviewer: both repositories' diffs, the private one's too, with Review Focus. Fix Critical and Important findings, each with a test that failed first; run the suites again.
- [ ] **Step 3:** Push; the full check on GitHub for `wolfwinter` here ("Run workflow"), and the site's. Expected: green.
- [ ] **Step 4:** Ask the owner for one yes to: put Wolfwinter's files into the Cloudflare bucket `map-maker-packs` with the temporary helper `map-maker-pack-upload`, which is deleted afterwards; merge the website's branch into its main; merge `wolfwinter` into the app's main (notes and the painting tool only, no release).
- [ ] **Step 5: The pack goes online.** The helper takes only three named files with their sizes and sha256 fixed in its code: the zip, its picture, and last `packs.json` with all three packs. Before that, keep a copy of the `packs.json` that is online, to put back if something is wrong. Then the helper is deleted, and looked for to see that it is gone. `node tools/check-packs.mjs` in the site: all fine.
- [ ] **Step 6:** In 0.15.0, download the pack from the live website and start The Ice-Held Ship.
- [ ] **Step 7:** Merge the website and the app's branch, look at the live pages, and give the Discord note. It says that nobody has to update, and where the pack is: **Art packs…** at the bottom of the Library.

## Decided here, not in the design

- The crack in the glacier has steps and is the second way down, so that the caves can be reached without the ship.
- The dark shape under the ice is painted as a patch of clear ice with the shape in it, because a soft shadow can't be cut out cleanly.
- What both private packs check about their maps is shared code in the private repository.
- The order on the day is pack, website, app branch; there is no release to wait for.
