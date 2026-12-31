# 0.14.0 "Swallowed Temples" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The second art pack, 60 jungle pieces with two finished maps and five rooms, and packs whose maps can have several floors.

**Architecture:** `pack.json` names a map's other floors, and their files lie in the pack beside the map's own; the reader turns them into the same `others()` a built-in template has, so New map needs almost nothing new. The pack's source lives in a private repository that is checked out as the git-ignored folder `private-packs/`; the painting tool, the builder and the tests find packs there by themselves, and find nothing where the folder is missing.

**Tech Stack:** Tauri 2, TypeScript, PixiJS 8, Vite 8, Vitest 5, Playwright 1.63; Gemini through `tools/art`. Nothing new.

**Spec:** `docs/superpowers/specs/2026-12-31-jungle-tombs-design.md`

## Global Constraints

- The pack: id `swallowed-temples`, name "Swallowed Temples", version 1, needs `0.14.0`; 60 pieces, 69 pictures (never fewer than 54 pieces), 2 maps, 5 rooms, at most 12 MB.
- Its pictures, prompts, maps and rooms are never in this public repository, on any branch. They are in the private repository `map-maker-art`, checked out as `private-packs/`.
- Gemini: at most 110 new requests, 413 in total. `--allow-over` is never used. Nothing is painted after the three test pieces until the owner says yes.
- Every piece is seen straight from above. An invented people: no signs of a living religion, no real monument, no people shown as savages, no gore. No name from a published adventure.
- Haunted Valley's file stays the same, byte for byte (sha256 `41beec6eb117998180e2b416b8051a3d43c34805efcd81431ec31453b7645fe2`).
- Older versions say "Needs Map Maker 0.14.0 or newer" and show no Download button.
- Map Maker itself grows by less than 20 KB.
- Branch `jungle-tombs` here, `main` in the private repository, `changelog-0.14.0` on the website. Nothing is merged or published without the owner's yes; anything on the owner's Cloudflare account beyond this plan is asked for first.
- Playwright: one run at a time, `--trace off`; no `npm run build` while it runs.

## Review Focus

1. The same temple is started twice in one project, or its floors are saved, closed and opened again: two whole buildings, never one mixed one. Task 2.
2. A project with the temple goes to a GM without the pack, or the pack is removed: all three floors keep their pictures, also those that weren't open. Task 2.
3. The private folder isn't there (GitHub's checks, a new session): typecheck, unit tests, the app's build and the small pack all work, and asking for the pack by name says what is missing. Task 1.
4. The session's machine is replaced in the middle of the painting: the pictures and the count of requests are still there. Task 4.
5. A trap or a note on one floor of the temple shows through on another, or in a room set down from the Saved tab, for players. Tasks 6 and 7.

---

### Task 1: A private place for a pack

**Files:**
- Create: `tools/packs/folder.ts`, `tests/unit/packs/privatePacks.test.ts`
- Modify: `.gitignore`, `tsconfig.json` (include `private-packs`), `tools/packs/sources.ts`, `tools/packs/build.mjs`, `tools/packs/pictures.mjs`, `tools/art/generate.ts`, `vitest.config.ts` (also runs `private-packs/*/*.test.ts`), `docs/packs.md`
- In the private repository: `README.md`, `swallowed-temples/pieces.ts`, `swallowed-temples/pack.ts` (both nearly empty for now)

**Interfaces:**
- A private pack is a folder `private-packs/<id>/` with `pieces.ts` (default export `Piece[]`; imports nothing that needs Vite), `pack.ts` (default export `PackSource`), `pictures/` (what `packs/<id>/` is for a public pack) and `raw/` (what Gemini returned, saved by the tool as WebP at quality 95). `pack.test.ts` in it holds the pack's own tests.
- Produces, in `folder.ts` (only `node:` imports, so that plain Node can read it):

```ts
/** Where a pack's pictures are: `packs/<id>/`, or for a private one `private-packs/<id>/pictures/`. Throws, saying what is missing, for a pack that is in neither. */
export function picturesOf(id: string, root: string): string;
```

- `PRIVATE_PIECES: Record<string, Piece[]>` in `sources.ts`: the list of every private pack there is, for the tests.
- `SOURCES` also holds every `private-packs/*/pack.ts`, by the name of its folder; one named like a public pack is an error.

- [ ] **Step 1: Offer the owner the private repository** `map-maker-art` (`offer_new_repository`), and end the turn. When it exists: add it to the session with push access, check it out as `private-packs/`, and see with `gh api` that it says `"private": true`. If it doesn't, stop and say so.
- [ ] **Step 2: Write the failing tests**
  - `picturesOf` gives `packs/haunted-valley/` for the public pack, `private-packs/x/pictures/` where only that folder exists (in a temporary root), and for one in neither throws "There is no pack jungle in packs/ or private-packs/".
  - Git tracks nothing in `private-packs/` (`git ls-files private-packs` is empty), and `packs/` holds no folder but those in `PACKS`.
  - `SOURCES` without private packs is `haunted-valley` and `small-pack`; each private one there is has a `needs`, and its folder's name is a pack id.
- [ ] **Step 3: Run** `npx vitest run tests/unit/packs/privatePacks.test.ts`. Expected: FAIL, no `folder.ts`.
- [ ] **Step 4: Implement.** `sources.ts` takes private packs with `import.meta.glob('/private-packs/*/pack.ts', { eager: true, import: 'default' })`. `generate.ts` runs without Vite: for `--pack <id>` that isn't in `PACKS` it imports `private-packs/<id>/pieces.ts`, and works in `private-packs/<id>/` (`raw/`, `pictures/`, its sheet and manifest beside them) in place of `out/packs/<id>/`.
- [ ] **Step 5: Run** the new tests, `npm run typecheck`, `npm run pack -- haunted-valley`. Expected: PASS; the zip has the checksum in Global Constraints. Then the same with `private-packs/` moved aside: PASS, and `npm run pack -- swallowed-temples` says what is missing.
- [ ] **Step 6: Commit** "feat(tools): packs whose art lives in a private repository"; commit and push the private one.

### Task 2: Maps with several floors in a pack

**Files:**
- Modify: `src/packs/packFile.ts`, `src/packs/artPacks.ts`, `src/templates/templates.ts`, `src/ui/dialogs.ts`, `src/ui/packsWindow.ts`, `tools/packs/buildPack.ts`, `tools/packs/smallPack.ts`, `tests/fixtures/small-pack.zip`
- Test: `tests/unit/packs/packFile.test.ts`, `artPacks.test.ts`, `hauntedValley.test.ts`, `tests/unit/templates/templates.test.ts`, `tests/e2e/packs.spec.ts`

**Interfaces:**
- Consumes: `MapTemplate.others?(): { above: MapDoc[]; below: MapDoc[] }`, `floorsOf`, `floorsFromChoice`, `ProjectSession.addBuilding`.
- Produces: in `pack.json` a map may have `floors: { above: number; below: number }`, each a whole number from 0 to 9 and not both 0; missing means one floor. The files of those floors are in `floors/<map>/<level>/` (`1`, `2`… above, `-1`… below). `PACK_FORMAT` stays 1. `Pack['maps'][number]` and `PackSource['maps'][number]` get `others?(): { above: MapDoc[]; below: MapDoc[] }`; `PackMap` passes it on.

- [ ] **Step 1: Write the failing tests**
  - A pack whose map has a floor above and two below: `others()` gives them from the ground outwards, new ones each time.
  - No map or room out of a pack has `doc.floor`, also when its file has one.
  - Damaged: a floor that isn't there or can't be read, a floor with a piece the pack lacks, `floors` of `{ above: 0, below: 0 }`, `{ above: 1.5, below: 0 }`, `{ above: 10, below: 0 }` or `'two'`; a damaged pack brings no art, map or room into the app. A map without `floors` reads as today.
  - `floorsFromChoice`: a floor is called after the name typed and the rest of its own name, so "The Drowned Sun, tomb" becomes "Lost Temple, tomb"; The Crossing Inn's floors are named as today; a floor that isn't named after its map gets `newFloorName`.
  - The small pack gets a map `test-tower`, 10 × 10, with a floor above and one below, each with a piece of the pack that is on no other floor. Browser: its card says "Small pack · 10 × 10 squares · 3 floors"; New map adds three maps and opens the ground floor; made twice, there are two buildings of three, with six different names; saved and opened with the pack removed, all six maps still have their pictures.
  - Two packs in the window: the buttons are named "Download Small pack", "Remove Small pack", "Cancel the download of Small pack" for a screen reader; what is written on them stays "Download", "Remove", "Cancel".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `npm run pack -- --small` makes the fixture anew.
- [ ] **Step 4: Run** `npx vitest run tests/unit/packs tests/unit/templates tests/unit/art`, and the browser tests `packs` and `templates`. Expected: PASS; Haunted Valley's checksum unchanged.
- [ ] **Step 5: Commit** "feat: a pack's map can have several floors".

### Task 3: Secrets, names and notes in maps built by code

**Files:**
- Modify: `src/templates/builder.ts`
- Test: `tests/unit/templates/builder.test.ts`

**Interfaces:**
- Consumes: `hideFromPlayers`, `addTexts`, `nextNumbers`, `NEW_NAME`; `opening('secret', x, y)` works already.
- Produces, on `MapBuilder`:

```ts
/** What `lay` puts down is for the GM only, on one "GM only" layer. */
gmOnly(lay: (b: this) => unknown): this;
/** A note with the next number. */
note(x: number, y: number, title: string, text: string): this;
/** A name for the players; what `look` leaves out is as the Text tool starts. */
label(x: number, y: number, text: string, look?: Partial<NameLook>): this;
```

- [ ] **Step 1: Write the failing tests**: two objects in `gmOnly` and one after it: one layer called "GM only", with the first two, and `playersMap` has only the third; `gmOnly` used twice still makes one layer; three notes are numbered 1, 2, 3 and none is in `playersMap`; a label is in `playersMap`; the same calls give the same map, ids too.
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates/builder.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it and `templates.test.ts`. Expected: PASS, no template changed.
- [ ] **Step 5: Commit** "feat: maps made in code can hold secrets, names and notes".

### Task 4: The list of pieces, and three to look at

**Files:**
- Modify: `tools/art/generate.ts` (`CALL_LIMIT` 432 → 413), `tools/art/plan.ts`, `tools/art/README.md`, `tests/unit/art/adventureNames.ts`, `tests/unit/art/packs.test.ts`, `tests/unit/art/plan.test.ts`
- Private: `swallowed-temples/pieces.ts`, `swallowed-temples/pack.test.ts`, `requests.log`, `pictures/`, `raw/`

**Interfaces:**
- Produces, in `plan.ts`: `callsUsed(logs: string[]): number`, the lines of the longest log. Every request is written to `tools/art/.calls.log` and to `private-packs/requests.log`, and the limit counts by `callsUsed` of both.
- Produces, in `pieces.ts`: the groups Grounds 7, Jungle 14, Temple 16, Traps 8, Expedition 10, Beasts 5, with the ids below; a number is the count of versions. Grounds are 6 × 6 squares; sizes of the rest in squares.

| Group | Pieces |
|---|---|
| Grounds | `jungle-floor`, `jungle-mud`, `river-green`, `overgrown-flagstone`, `golden-sandstone`, `sun-tiles`, `bamboo-matting` |
| Jungle | `palm` 3×3 ·3, `jungle-tree` 4×4 ·2, `giant-fern` 2×2 ·2, `banana-plant` 2×2, `bamboo-clump` 2×2 ·2, `giant-roots` 4×2 ·2, `hanging-vines` 2×2 ·2, `elephant-ear` 2×2, `jungle-flowers` 1×1, `mossy-trunk` 4×1, `snapping-plant` 2×2, `overgrown-boulder` 2×2 ·2, `lily-pads` 2×2, `coiled-snake` 1×1 |
| Temple | `stone-head` 3×3, `jaguar-idol` 2×2, `golden-idol` 1×1, `sun-altar` 3×2, `serpent-pillar` 1×1, `overgrown-pillar` 1×3, `sun-disc` 3×3, `temple-steps` 4×3, `kings-coffin` 2×3, `painted-urns` 1×1 ·2, `offering-bowl` 1×1, `treasure-heap` 2×2, `burial-shelf` 3×1, `slab-door` 2×1, `wall-mask` 2×1, `vine-rubble` 2×2 |
| Traps | `stake-pit` 2×2, `covered-pit` 2×2, `dart-wall` 2×1, `rolling-boulder` 2×2, `swinging-blade` 1×2, `snake-pit` 2×2, `fire-face` 1×1, `stone-dial` 1×1 |
| Expedition | `rope-bridge` 2×5, `snapped-bridge` 2×4, `expedition-tent` 3×3, `hammock` 3×1, `canoe` 1×3, `map-table` 2×1, `supply-heap` 2×2, `bamboo-fence` 3×1, `bamboo-hut` 4×4, `lookout-platform` 3×3 |
| Beasts | `lizard-skeleton` 5×3, `huge-skull` 2×2, `egg-nest` 2×2, `crocodile` 3×1, `giant-footprints` 2×3 |

- [ ] **Step 1: Write the failing tests**: `callsUsed` of a log of 303 lines and an empty one is 303, in either order; `packs.test.ts` goes over `PRIVATE_PIECES` too (names once, none like a starter piece or one of another pack, no adventure name in a prompt); `pack.test.ts` has the counts by group and 69 pictures. `ADVENTURE_NAMES` learns `chult|acererak|port nyanzaru|omu\b|yuan-?ti|ras nsi|tomb of (annihilation|the nine gods)|jungle tombs`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/art private-packs`. Expected: FAIL.
- [ ] **Step 3: Write the prompts**, each built as Haunted Valley's are: straight from above, a flat backdrop (green things on magenta, the rest on green), and one sentence that ties the pack together: warm golden stone, deep greens, wet earth, turquoise and red as small accents. `--dry-run` counts 69.
- [ ] **Step 4: Paint three:** `stone-head`, `palm-1`, `jungle-floor`. After every run the log, the raw and the clean pictures are committed and pushed to the private repository.
- [ ] **Step 5: Show the owner** one picture: the three on a map in the app at 70 px per square, beside a starter tree, a statue and grass, and beside a piece of Haunted Valley. Ask for their yes, and end the turn. A no changes the common sentence, and the three are painted again.
- [ ] **Step 6: Commit** "chore(art): room for 110 more requests" here, and the pictures there.

### Task 5: The other 66 pictures

**Files:**
- Private: `swallowed-temples/pictures/`, `raw/`, `info.ts`
- Test: `tests/unit/art/packFiles.test.ts` (also over private packs)

**Interfaces:**
- Produces: `info.ts`, `Record<string, PieceInfo>`: a label where the id won't do (`river-green` "Green river water", `kings-coffin` "King's coffin", `elephant-ear` "Elephant-ear plant", `lizard-skeleton` "Giant lizard skeleton"), words by group and by kind, and the rules:
  - `flat`: `stake-pit`, `covered-pit`, `snake-pit`, `lily-pads`, `hanging-vines`, `giant-footprints`, `sun-disc`; `under`: the same without `hanging-vines`, and `temple-steps`, `rope-bridge`, `snapped-bridge`.
  - `sight`: `bamboo-hut`, `stone-head`, `slab-door`, `serpent-pillar`, traced from the paint.

- [ ] **Step 1: Write the failing test:** `packFiles.test.ts` goes over private packs too, with their folder from `picturesOf` and a limit of 12 MB. Expected: FAIL, pictures missing.
- [ ] **Step 2: Paint group by group** (Grounds, Temple, Traps, Expedition, Jungle, Beasts), up to 4 side by side. After each: the sheet and a trial map at 70 px per square are looked at; what isn't right is painted again, at most three times in all; then commit and push. A running count is kept: at 95 of the 110 requests with a group still to go, extra versions are dropped first, then Beasts.
- [ ] **Step 3: Write `info.ts`**, after a test of its rules in `pack.test.ts`, as `hauntedValley.test.ts` has them.
- [ ] **Step 4: Run** `npx vitest run tests/unit/art tests/unit/packs private-packs`. Expected: PASS.
- [ ] **Step 5: Commit** in both repositories; here "test: the pictures of private packs too".

### Task 6: The Drowned Sun

**Files:**
- Private: `swallowed-temples/maps/drownedSun.ts`, `swallowed-temples/pack.ts`, `swallowed-temples/pack.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3 and 5.
- Produces: `drownedSun`, `{ id: 'drowned-sun', blurb: 'A temple the jungle has swallowed: an altar on its roof, trapped halls, and a flooded tomb.', build, others }`, 40 × 32; the floors are called "The Drowned Sun", "The Drowned Sun, roof" and "The Drowned Sun, tomb".

- [ ] **Step 1: Write the failing tests**
  - Three floors of one size; every stair matches (`matching`) in both directions; the roof is open around its stone, the tomb is rock around its rooms.
  - Two secret doors on the ground floor, one behind the jaguar idol and one before the stairs down; four traps on GM layers; eight notes over the three floors, none empty, none with a number of a game's rules (no "DC", "d6", "hp").
  - `playersMap` of each floor, and what `beneathOf` shows on the roof, hold no trap, no note and no secret door.
  - Everything stands on the map, free of walls, doorways and each other; every room can be reached from the way in once secret doors count as doors; all art is the app's or this pack's.
  - The three floors use at least 35 of the pack's pieces.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Build it.** Ground: a court with the sun disc in the middle, halls round it with roots through the walls, the idol chamber, the dart corridor. Roof: steps on two sides, the altar, broken pillars. Tomb: flooded crypt with stepping places, the snake pit, the king's chamber with coffin and treasure.
- [ ] **Step 4: Run** it. Expected: PASS. Look at each floor at 140 px per square, for players and for the GM, and mend what looks empty, stiff or wrong.
- [ ] **Step 5: Commit** in the private repository.

### Task 7: Heron Crossing and five rooms

**Files:**
- Private: `swallowed-temples/maps/heronCrossing.ts`, `swallowed-temples/rooms.ts`, `pack.ts`, `pack.test.ts`

**Interfaces:**
- Produces: `heronCrossing`, 36 × 26, "An expedition's camp on both banks of a jungle river, and the tracks of something large."; rooms (`PackRoom[]`): `idol-chamber` 8×7, `trapped-corridor` 10×4, `flooded-tomb` 9×8, `snake-shrine` 8×8, `expedition-camp` 10×8 (no walls and no floor of its own, so that it can stand on any ground).

- [ ] **Step 1: Write the failing tests:** the camp has a way over the river, the bridge spans the water, nothing but bridge, canoes and lily pads stands in it; each room is as large as its label says (`clipSize`), and has a light and words to find it by; the four with walls have a door or an opening; the trap in `trapped-corridor` and the pit in `snake-shrine` are still for the GM only after the room is set down on another map; the two maps and five rooms together use at least 50 of the 53 pieces that aren't grounds, and every ground.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Build them.**
- [ ] **Step 4: Run** it. Expected: PASS. Look at all of them at 140 px per square.
- [ ] **Step 5: Commit** in the private repository.

### Task 8: The whole pack in the app

**Files:**
- Modify: `tools/packs/pictures.mjs`, `docs/packs.md`, version 0.14.0 in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`; `README.md`
- Private: `swallowed-temples/pictures/cover.webp`, `maps/`, `rooms/`, `pack.test.ts`

- [ ] **Step 1:** `npm run pack -- haunted-valley swallowed-temples`, then `pictures.mjs` for its maps, rooms and cover (a part of the temple's ground floor), then the pack again. `pictures.mjs --full` also saves every other floor, as `<map>-roof.png` and `<map>-tomb.png`.
- [ ] **Step 2: Tests of the finished file**, as `hauntedValley.test.ts` has them: 60 pieces, 69 pictures, 2 maps, 5 rooms, at most 12,000,000 bytes; the same file from every build; pictures of the right size; names and words for each piece; no adventure name anywhere in it; `readPack(zip, '0.13.0')` says newer, `0.14.0`.
- [ ] **Step 3: The app of 0.13.0** (a worktree at `3b83c34`, served `packs.json` and the zip by the test's stand-in for the website): "Needs Map Maker 0.14.0 or newer", no Download button, Haunted Valley beside it as before; a project with the temple, saved by 0.14.0, opens there with three maps and all pictures. Remove the worktree.
- [ ] **Step 4: Both packs together** in this version, by the stand-in: download both; one map with pieces of both; the temple started, saved, and opened after each pack is removed in turn; Library groups, New map and Saved tab have both. Kept packs are ready within 500 ms of the start screen, measured five times.
- [ ] **Step 5: Look** at every piece at 70 px per square and at the Library's and the window's pictures of the pack. Send the owner one sheet with all pieces and the two maps.
- [ ] **Step 6: Commit** "chore: version 0.14.0".

### Task 9: The website

**Files (branch `changelog-0.14.0`):**
- Create: `content/art-packs/swallowed-temples.json`, `content/changelog/0.14.0.md`, `public/img/pieces/swallowed-temples/`, `public/img/maps/`, `public/img/rooms/`, `public/img/changelog-temples.webp`
- Modify: `content/art-packs/later.json`, `content/maps.json`, `content/guide.md`, `content/testing.md`, `tools/make-pictures.py` (a pack's pictures from either folder), and the unit tests that count maps and packs

- [ ] **Step 1: Write the failing tests:** the pack's page has its six groups and 60 pieces, two maps and five rooms, "needs Map Maker 0.14.0 or newer"; the art pack page lists it first and Haunted Valley second; the home page shows it as the new pack; "Coming soon" has Frozen north and Grand city; every picture that content names exists.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Write the pages.** The guide says that a pack's map can have floors and how each goes to its own page in Roll20. The testers' checklist: download the pack; start The Drowned Sun and walk its floors; export them all; put both packs on one map; Remove one. The known limit "Haunted Valley is the only art pack so far" goes.
- [ ] **Step 4: Run** `npm test` and all browser tests. Expected: PASS. Look at the pages at 1440 and 390 px.
- [ ] **Step 5: Commit** "content: Swallowed Temples and the 0.14.0 change log" and push.

### Task 10: Final check and release

- [ ] **Step 1:** The whole suites: `npm run typecheck`, `npm test`, `npm run build`, all browser tests, the speed tests alone; the site's three. `dist/` is less than 20 KB larger than 0.13.0's. Random actions as in 0.13.0's last task, 30 s each, with pack maps among them.
- [ ] **Step 2:** Search this repository's whole branch for the private pack: `git log --name-only origin/main..HEAD` names no picture, prompt or map of it.
- [ ] **Step 3:** "Build installers" on the branch. Expected: both installers and signed update files.
- [ ] **Step 4:** The whole-branch review by one fresh reviewer, with Review Focus and the private repository's diff. Fix Critical and Important findings, each with a test that failed first; run the suites again.
- [ ] **Step 5:** Push; GitHub's checks green on each branch. Ask the owner for one yes to: merge `jungle-tombs` into the app's main; and after the release is out, put the pack's files into the Cloudflare bucket `map-maker-packs` with a small helper that is deleted afterwards, and merge `changelog-0.14.0` into the website's main.
- [ ] **Step 6:** Merge, wait for main's own checks, then give the release description together with "publish now". Afterwards: the tag on the right commit, installers attached, `/api/update` says 0.14.0 and its files match.
- [ ] **Step 7: The pack goes online.** A helper Worker with that one bucket bound fetches the three files from the private repository by GitHub's short-lived download addresses, checks the zip's sha256 and stores the zip, the picture, and last `packs.json` with both packs; then the Worker is deleted, and looked for to see that it is gone. If GitHub's addresses can't be had or the helper is barred, the owner uploads the three files on Cloudflare's page. `node tools/check-packs.mjs`: all fine, Haunted Valley's checksum unchanged.
- [ ] **Step 8:** Merge the website, look at the live pages, give the Discord note.

## Decided here, not in the design

- A pack can name its own floors: "The Drowned Sun, tomb" and not "cellar". The part after the comma stays when the GM gives the map another name.
- The buttons in the Art packs window say their pack's name to a screen reader, not only Remove.
- A private pack brings its own tests in its private repository; they run in the working session, not on GitHub.
- The expedition camp among the rooms has no walls and no floor: it is set down on whatever ground the GM has.
- The count of Gemini requests is kept in the private repository too, so that a new session can't spend them twice.
