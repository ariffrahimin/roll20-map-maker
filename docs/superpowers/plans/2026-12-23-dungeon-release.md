# Dungeon Release (0.2.3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 19 dungeon and cave props, two ground textures, two Scatter presets and a crypt template as version 0.2.3.

**Architecture:** New pieces go into the existing art pipeline (`tools/art/`), which paints, cleans and records them; the app picks them up from `src/assets/starter/` and `STARTER_PROPS`. Sight-blocking props reuse the buildings' outline table, presets and the template reuse the existing tables. No new systems.

**Tech Stack:** TypeScript, Vite, Vitest (node environment), Playwright 1.63, sharp, Gemini (`gemini-3-pro-image`) through `npm run art`.

**Spec:** `docs/superpowers/specs/2026-12-23-dungeon-cave-design.md`, "Release 1: dungeon". Release 2 (the Cave shape, openings in walls, the cave template) has its own plan later; build none of it here.

## Global Constraints

- Work on branch `dungeon-pack` (app) and `changelog-0.2.3` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No model names anywhere else.
- **Gemini:** hard limit 300 calls in total; 81 used. This pack may use at most 70, so stop and ask the owner before call **152**. Never pass `--allow-over`.
- Props are 256 px per square, cleaned by the existing pipeline; the new art adds at most 3 MB.
- Map format stays version 2. No new dependencies. Existing props, templates and maps look and export as before.
- Playwright: `--trace off`, one run at a time. App test build: `npx vite build --mode test`, preview on 4173.

## The new props

Kind names, labels, footprints and versions, used by every task. All have `group: 'Dungeon'`.

| Kind | Label | w×h | Versions |
|---|---|---|---|
| `stairs-down` | Stairs down | 2×2 | 1 |
| `stairs-up` | Stairs up | 2×2 | 1 |
| `spiral-stairs` | Spiral stairs | 2×2 | 1 |
| `pillar` | Pillar | 1×1 | 2: 1 round, 2 square |
| `broken-pillar` | Broken pillar | 1×2 | 1 |
| `sarcophagus` | Sarcophagus | 1×2 | 2: 1 closed, 2 open |
| `altar` | Altar | 2×1 | 1 |
| `brazier` | Brazier | 1×1 | 1 |
| `rubble` | Rubble | 1×1 | 3 |
| `bones` | Bones | 1×1 | 3 |
| `spiked-pit` | Spiked pit | 2×2 | 1 |
| `pressure-plate` | Pressure plate | 1×1 | 1 |
| `trapdoor` | Trapdoor | 1×1 | 1 |
| `floor-grate` | Floor grate | 1×1 | 1 |
| `cobweb` | Cobweb | 1×1 | 2 |
| `stalagmites` | Stalagmites | 1×1 | 3 |
| `rock-column` | Rock column | 2×2 | 1 |
| `crystals` | Crystals | 1×1 | 2 |
| `mushrooms` | Mushrooms | 1×1 | 3 |

Textures: `crypt-floor`, `solid-rock`. In total 31 prop images and 2 textures.

## Review Focus

1. A map scattered with the new presets, saved and reopened, must keep its preset; the file loader has its own list of known presets and turns any other into Custom. (Task 4)
2. A pillar whose sight outline sticks out past the paint, so players see a wall in empty air; both versions must cover the one outline. (Task 3)
3. A turned, scaled or flipped pillar, or one on a hidden layer, in the Roll20 file. (Task 3)
4. Several objects selected, some of them traps: the secrecy note must still show, and must not show when none are traps. (Task 4)
5. The crypt cannot be walked: a passage that looks open but has a wall across it. (Task 5)

---

### Task 1: The art

**Files:**
- Modify: `tools/art/pieces.ts`, `tools/art/generate.ts`, `tools/art/README.md`, `tools/art/sheet.ts`
- Create: 33 `.webp` files in `src/assets/starter/`; modify `src/assets/starter/manifest.json`
- Test: `tests/unit/art/plan.test.ts`, `tests/unit/art/starterFiles.test.ts`

**Interfaces:**
- Produces: `Piece.versionPrompts?: string[]` (one prompt per version; replaces `prompt` for that version); `buildPrompt(p: Piece, version = 1): string`; the image files and manifest entries for every kind in the table and both textures.

- [ ] **Step 1: Write the failing tests** in `plan.test.ts`

```ts
const DUNGEON: Record<string, [number, number, number]> = {
  'stairs-down': [2, 2, 1], 'stairs-up': [2, 2, 1], 'spiral-stairs': [2, 2, 1], pillar: [1, 1, 2], 'broken-pillar': [1, 2, 1],
  sarcophagus: [1, 2, 2], altar: [2, 1, 1], brazier: [1, 1, 1], rubble: [1, 1, 3], bones: [1, 1, 3], 'spiked-pit': [2, 2, 1],
  'pressure-plate': [1, 1, 1], trapdoor: [1, 1, 1], 'floor-grate': [1, 1, 1], cobweb: [1, 1, 2], stalagmites: [1, 1, 3],
  'rock-column': [2, 2, 1], crystals: [1, 1, 2], mushrooms: [1, 1, 3],
};
test('the dungeon pack is in the set at its footprints and versions', () => {
  for (const [n, [w, h, versions]] of Object.entries(DUNGEON)) {
    expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'prop', footprint: { w, h }, versions });
  }
  for (const n of ['crypt-floor', 'solid-rock']) expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'texture', versions: 1 });
});
test('a piece can describe each version differently', () => {
  const by = (n: string) => PIECES.find((p) => p.name === n)!;
  expect(buildPrompt(by('pillar'), 1)).toMatch(/round/i);
  expect(buildPrompt(by('pillar'), 2)).toMatch(/square/i);
  expect(buildPrompt(by('sarcophagus'), 1)).toMatch(/closed/i);
  expect(buildPrompt(by('sarcophagus'), 2)).toMatch(/open/i);
  for (const p of PIECES) if (p.versionPrompts) expect(p.versionPrompts, p.name).toHaveLength(p.versions);
});
```

Extend the existing "no text, no version number" test to loop over every version. In `starterFiles.test.ts` change the counts (textures 14 → 16, props and keyed entries 32 → 63) and their comment, and add:

```ts
test('the dungeon pack adds at most 3 MB', () => {
  const names = [...Object.keys(DUNGEON), 'crypt-floor', 'solid-rock']; // the same table, exported from a shared test helper
  const size = PIECES.filter((p) => names.includes(p.name)).flatMap((p) => Array.from({ length: p.versions }, (_, i) => statSync(join(DIR, `${stemFor(p, i + 1)}.webp`)).size));
  expect(size.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(3 * 1024 * 1024);
});
```

Put `DUNGEON` in `tests/unit/art/dungeonSet.ts` and import it in both files.

- [ ] **Step 2: Run** `npx vitest run tests/unit/art` — Expected: FAIL (pieces not found, files missing).

- [ ] **Step 3: Add the pieces and the limit.**
  - `CALL_LIMIT = 300` in `generate.ts`; the README's two mentions of 100 become 300.
  - `versionPrompts` and `buildPrompt(p, version)`; pass `job.version` at both uses in `generate.ts` (the request and the manifest's recorded prompt). The first letter is still capitalised, the rest of the prompt is unchanged.
  - Prompts follow the set's wording: name the thing, "seen from directly overhead like a floor plan", say what must not show ("no sides visible"), no word "square" in texture prompts. Fixed points:
    - Stairs: straight stone steps running top to bottom, filling the image to a stone edge. Down gets darker towards the top; up gets lighter towards the top and has a small landing.
    - Pillar: top view of a stone column cap, grey like Statue. Round fills a circle, square fills a square.
    - Traps: `spiked-pit` a dark pit with iron spikes and a crumbled stone rim; `pressure-plate` a slightly sunken stone slab with a worn seam.
    - `cobweb`: a quarter web, its corner at the top left, thick pale grey opaque strands.
    - `crystals`: icy blue and teal, no purple or pink. `mushrooms`: brown and pale caps, no pink, no purple.
    - `crypt-floor`: old worn cracked stone slabs, darker and dirtier than Flagstone, dust in the joints. `solid-rock`: very dark, almost black uncut rock with faint cracks, nothing to stand on.

- [ ] **Step 4: Paint.** `npm run art -- --check` (Expected: HTTP 200), then `npm run art -- --dry-run` (Expected: 33 images to generate, 81 of 300 used). Generate in batches with `--only`, one group at a time, looking at each result before the next: textures; stairs; pillars, altar, sarcophagi; traps, grate, trapdoor; rubble, bones, brazier; cave props; cobwebs.
  - Redo an image if it is drawn from the side, does not match the set's colours, has a ragged cut-out, or cannot be recognised at 70 px per square. At most three tries each.
  - Cobweb strands are thin and may take the key colour. If three tries give no clean one, ship one version; if none, drop the prop, change the counts and tell the owner.
  - Check `wc -l tools/art/.calls.log` before each batch: never past 151.

- [ ] **Step 5: Install the art.** Copy the 33 cleaned files and the manifest from `tools/art/out/` to `src/assets/starter/`. `git diff --stat` must show only new `.webp` files and `manifest.json`, and the manifest's older entries must be unchanged. Place some of the new pieces on the sheet's sample map if it helps the judging.

- [ ] **Step 6: Run** `npx vitest run tests/unit/art` — Expected: PASS.

- [ ] **Step 7: Commit** (`art: dungeon and cave props, crypt floor and solid rock`) and send the owner the contact sheet. Do not wait for an answer.

### Task 2: In the Library

**Files:**
- Modify: `src/assets/starterArt.ts` (`STARTER_TEXTURES`, `STARTER_PROPS`)
- Test: `tests/unit/assets/starterArt.test.ts`, `tests/unit/assets/library.test.ts`, `tests/e2e/buildings.spec.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Consumes: the files from Task 1.
- Produces: `starter:<kind>` ids for the table's kinds with `group: 'Dungeon'`; ground textures `starter:crypt-floor` and `starter:solid-rock`.

- [ ] **Step 1: Write the failing tests.**
  - `starterArt.test.ts`: ids 38 → 59; images `10 + 4 + 23 + 9` → `12 + 4 + 23 + 9 + 31`; every kind in `DUNGEON` has `STARTER_PROPS[kind]` matching `{ w, h, group: 'Dungeon' }` and `starterVersions` equal to its version count.
  - `library.test.ts`: `starter:pillar` is `{ category: 'object', group: 'Dungeon', name: 'Pillar' }`; `starter:crypt-floor` is `{ category: 'ground', group: 'Starter' }`.
  - e2e `buildings.spec.ts`: the Dungeon chip lists exactly the 19 ids. `library.spec.ts`: the Starter chip shows `all - 9 - 19`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/assets` — Expected: FAIL.
- [ ] **Step 3: Add the 19 props (table above) and the two textures.** Props go after the buildings, textures at the end of `STARTER_TEXTURES`, so the existing order does not move.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit`, then build for test and run `npx playwright test buildings library starterArt versions --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: Dungeon group in the Library`).

### Task 3: Pillars block sight

**Files:**
- Modify: `src/model/buildingOutlines.ts`
- Test: `tests/unit/model/buildingOutlines.test.ts`

**Interfaces:**
- Consumes: `octagon(side)` and `BUILDING_OUTLINES` in that file.
- Produces: outlines for `starter:pillar` (`octagon(0.8)`) and `starter:rock-column` (`octagon(1.5)`), exported by the existing `objectOutlines(doc)`.

- [ ] **Step 1: Write the failing tests.**

```ts
test('pillars and rock columns block sight; other dungeon props do not', () => {
  const doc = createMap({ width: 30, height: 30 });
  for (const a of ['altar', 'sarcophagus', 'broken-pillar', 'stalagmites', 'stairs-down', 'rubble']) place(doc, `starter:${a}`);
  expect(objectOutlines(doc)).toEqual([]);
  place(doc, 'starter:pillar', { rotation: 30, scale: 2, flipX: true });
  const [loop] = objectOutlines(doc);
  expect(loop).toHaveLength(9);
  // Twice the size: every point is within 0.9 of the pillar's centre and at least 0.75 away.
  for (const p of loop) {
    const d = Math.hypot(p.x - 10, p.y - 10);
    expect(d).toBeGreaterThan(0.75);
    expect(d).toBeLessThan(0.9);
  }
});

test('the outline of a pillar or rock column lies on its paint, in every version', async () => {
  for (const kind of ['pillar', 'rock-column']) {
    const id = `starter:${kind}`, { w, h } = STARTER_PROPS[kind];
    for (const file of kind === 'pillar' ? ['pillar-1', 'pillar-2'] : ['rock-column']) {
      const { data, info } = await sharp(join(STARTER_DIR, `${file}.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (const p of BUILDING_OUTLINES[id][0]) {
        const x = Math.round((p.x / w + 0.5) * info.width), y = Math.round((p.y / h + 0.5) * info.height);
        expect(data[(y * info.width + x) * 4 + 3], `${file} at ${p.x},${p.y}`).toBeGreaterThan(200);
      }
    }
  }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/model/buildingOutlines.test.ts` — Expected: FAIL (no outline).
- [ ] **Step 3: Add the two table entries.** If the second test fails on the rock column, shrink its octagon until it passes, but not below 1.2; below that, repaint the column (inside the call budget). Update the table's comment: it now covers more than buildings.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: pillars and rock columns block sight in Roll20`).

### Task 4: Trap note and Scatter presets

**Files:**
- Modify: `src/assets/starterArt.ts`, `src/ui/propertiesPanel.ts`, `src/model/types.ts` (`ScatterPreset`), `src/model/scatterPresets.ts`, `src/project/projectFile.ts` (`PRESETS_KNOWN`)
- Test: `tests/unit/project/projectFile.test.ts`, `tests/unit/model/scatterPlace.test.ts`, `tests/e2e/scatter.spec.ts`, `tests/e2e/buildings.spec.ts`

**Interfaces:**
- Produces: `STARTER_TRAPS: ReadonlySet<AssetId>` in `starterArt.ts` holding `starter:spiked-pit`, `starter:pressure-plate`, `starter:trapdoor`; `ScatterPreset` gains `'rubble' | 'cave'`.

- [ ] **Step 1: Write the failing tests.**
  - `projectFile.test.ts`: for every key of `PRESET_LABELS`, an area with that preset saved and loaded keeps it.
  - `scatterPlace.test.ts`: `PRESETS.rubble` is rubble (more), bones, rock; `PRESETS.cave` is mushrooms (more), stalagmites, crystals; every pick of every preset is a known starter prop.
  - `scatter.spec.ts`: choosing `cave` gives `['starter:mushrooms+', 'starter:stalagmites', 'starter:crystals']`.
  - `buildings.spec.ts`: placing a spiked pit shows `[data-trap-note]` with the exact text below; selecting only a crate shows none; selecting both shows it.
- [ ] **Step 2: Run** `npx vitest run tests/unit/project tests/unit/model` — Expected: FAIL.
- [ ] **Step 3: Implement.** Labels: `rubble: 'Rubble'`, `cave: 'Cave growth'`, listed before Custom. Replace the hand-written `PRESETS_KNOWN` with the keys of `PRESET_LABELS`, so the lists cannot drift apart. In the objects part of `selectionSection()`, when any selected object is in `STARTER_TRAPS`, add below the version row:

  `<p class="hint" data-trap-note>Players will see this. To keep it secret, put it on its own layer and hide that layer before you export.</p>`

- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit`, rebuild for test, `npx playwright test scatter buildings layersPanel --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: Rubble and Cave growth presets, a secrecy note on traps`).

### Task 5: The Sunken Crypt

**Files:**
- Create: `src/templates/maps/sunkenCrypt.ts`, `src/assets/templates/sunken-crypt.webp`
- Modify: `src/templates/templates.ts` (added last)
- Test: `tests/unit/templates/templates.test.ts`, `tests/e2e/templates.spec.ts`

**Interfaces:**
- Consumes: `MapBuilder`; the props, textures and outlines from Tasks 1 to 3.
- Produces: `sunkenCrypt: MapTemplate`, id `sunken-crypt`, name "The Sunken Crypt", blurb "Old tombs under the hill, with a trapped corridor, side tombs and a burial chamber.", 28×20.

- [ ] **Step 1: Write the failing tests.** Add the id to `IDS` (the tests that loop over every template then cover it), and:

```ts
it('The Sunken Crypt has its tombs, traps and pillars, and two ways to the altar', () => {
  const doc = templateById('sunken-crypt')!.build();
  const count = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`).length;
  expect(count('stairs-down') + count('stairs-up')).toBeGreaterThanOrEqual(1);
  expect(count('pillar')).toBeGreaterThanOrEqual(4);
  expect(count('sarcophagus')).toBeGreaterThanOrEqual(3);
  expect(count('altar')).toBe(1);
  expect(count('brazier')).toBeGreaterThanOrEqual(2);
  expect(count('spiked-pit')).toBeGreaterThanOrEqual(1);
  expect(count('pressure-plate')).toBeGreaterThanOrEqual(1);
  const stairs = doc.objects.find((o) => o.asset.startsWith('starter:stairs-'))!.pos;
  const altar = doc.objects.find((o) => o.asset === 'starter:altar')!.pos;
  const doors = doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door');
  expect(doors.length).toBeGreaterThanOrEqual(3);
  expect(reaches(doc, stairs, altar, [])).toBe(true);
  // Shut any one door and there is still a way round.
  for (const d of doors) expect(reaches(doc, stairs, altar, [d]), `door at ${d.a.x},${d.a.y}`).toBe(true);
});
```

  `reaches(doc, from, to, shut)` is a test helper: a flood fill over the map's room squares, where a step between neighbours is blocked if a wall or window segment, or a door in `shut`, crosses the line between their centres.
  In the e2e file, the counts become 10 cards and 9 pictures, and the test's name says nine templates.
- [ ] **Step 2: Run** `npx vitest run tests/unit/templates` — Expected: FAIL.
- [ ] **Step 3: Build the map.** Base texture `solid-rock`; rooms on `crypt-floor`, `rough` or `masonry`, thick. Entry hall with the stairs and two rows of pillars; from it, a trapped corridor (pit and plate) one way and a side passage past the tombs the other way, both ending at the burial chamber with the altar between braziers. Cobwebs in corners, rubble and bones scattered, warm lights at the braziers. Give every pillar and sarcophagus an explicit version. Furniture stays clear of walls and doors.
- [ ] **Step 4: Make its picture.** Build for test, start the preview, `node tools/templates/thumbs.mjs --full <scratch folder>`. Look at the full-size crypt and fix what looks wrong. Commit only `sunken-crypt.webp`; restore the other pictures if they changed (Expected: they look the same).
- [ ] **Step 5: Run** `npx vitest run`, then `npx playwright test templates --trace off` — Expected: PASS. Also look at the New map window with ten cards, light and dark, for a clipped or lopsided last row.
- [ ] **Step 6: Commit** (`feat: The Sunken Crypt template`).

### Task 6: Release 0.2.3

**Files:**
- Modify (app): `README.md` (12 ground textures, the Dungeon group, the two presets), `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry only)
- Create (site, branch `changelog-0.2.3`): `content/changelog/0.2.3.md`, `public/img/changelog-crypt.webp`

- [ ] **Step 1: Set the version** to 0.2.3 and update the README. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 2: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, then the full `npx playwright test --trace off` — Expected: all pass. Commit and push; CI must be green.
- [ ] **Step 3: Whole-branch review** as the chosen execution method says, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 4: Write the site's change log page** in the same form as `0.2.2.md`, with a picture of the crypt. Run the site's unit tests, type check and e2e — Expected: pass. Push; it is merged only after the owner has published the release.
- [ ] **Step 5: Write for the owner** a short plain-text release description (to paste **before** pressing Publish) and a tester note for Discord.
- [ ] **Step 6: Ask the owner** to approve merging `dungeon-pack` to the app's main now, and `changelog-0.2.3` to the site's main once 0.2.3 is published.
- [ ] **Step 7: After the owner publishes:** watch the build; `latest.json` must list `windows-x86_64` and a darwin platform and have non-empty notes; merge the change log page; then ask the owner to open 0.2.2 on Windows and confirm that it offers 0.2.3, shows What's new and restarts into 0.2.3.
