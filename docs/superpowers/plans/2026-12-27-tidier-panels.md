# Tidier panels (0.8.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** What a GM picks, searches for or is told is in sight at once, and a box is as big as it is drawn, as version 0.8.1.

**Architecture:** The right panel's one large file is split by section first, then its order and wording change. Search words live in a table beside the art list and never enter an asset's stored data. A notice may carry one action. Boxes in Rooms and in Paint's Rectangle go through one function.

**Tech Stack:** TypeScript, PixiJS 8, Vite, Vitest, Playwright 1.63, Tauri 2.

**Spec:** `docs/superpowers/specs/2026-12-27-tidier-panels-design.md`

## Global Constraints

- Work on branch `tidier-panels` (app) and `changelog-0.8.1` (site). Never commit to main. Merging needs the owner's word and green CI.
- Commit as `GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com git -c user.name="ariffrahimin" -c user.email="ariffrahimin@users.noreply.github.com" commit`; every message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RVSYaqn6wJW9fzXyDQh4nq`. No session model names anywhere else.
- No new dependency, no new art, no OpenArt or Gemini calls. No `structuredClone` in `src/`.
- The file format stays version 2, and files go both ways between 0.8.0 and 0.8.1. `AssetMeta` is stored in projects and gets no new field.
- Each act is one undo step. Looking, searching and opening a list are none.
- Every key named in a tip or a help line comes from `app.keys`, so that a key the GM changed shows.
- Words are those of the spec's section 8: "squares", percents, "Brush size", "Angle (°)", "Size (%)", "Objects". "Slot", "segment(s)" and "sq" appear nowhere a GM can read them.
- The panels follow a pick on the largest finished map in at most 50 ms. Timing limits are enforced locally only, as today.
- At 1024 × 700, in both looks and with Large text, nothing is cut off: what doesn't fit scrolls.
- Each test is seen failing for the right reason before its fix. An old test that states a rule or a word the spec changes is changed to the spec, and the commit says so. Playwright: `--trace off`, one run at a time.

## Review Focus

1. A box half typed or a slider half dragged when the pick changes, by Undo, a click on the map or Delete: the value goes to the thing it was typed for or nowhere, never to the new pick. (Task 2)
2. "Mixed" boxes left empty, typed 0 or letters: nothing changes. (Task 2)
3. Search text with capitals, spaces at the ends, a dash, or characters such as `(` and `.`: it finds or says no matches, and never fails. Added pictures with the same name as a built-in one stay apart. (Task 5)
4. A layer dragged or a list row clicked after the layer went, by Undo or a map switch: nothing happens, and no error. (Task 4)
5. Unlock pressed after the map was switched, the layer deleted or already unlocked: nothing happens on the wrong map, and no empty undo step. (Task 8)

**Order.** Task 1 comes first. After it Tasks 2, 3, 4, 5 and 8 don't touch each other's files, apart from a few lines in `styles.css` and `app.ts`. Task 6 needs 2 and 5, Task 7 needs 2, Task 9 comes after them all, Task 10 last.

---

### Task 1: Split the right panel by section

**Files:**
- Create: `src/ui/panel/fields.ts`, `scatterSection.ts`, `pathSection.ts`, `toolSection.ts`, `selectionSection.ts`, `mapSection.ts` (all in `src/ui/panel/`)
- Modify: `src/ui/propertiesPanel.ts`

**Interfaces:**
- Produces, in `fields.ts`: `slider`, `numberInput` and `segmented` as they are now (`segmented` takes a `redraw: () => void` last), `wallLookRows`, and

```ts
/** What every section gets from the panel. */
export interface Panel {
  app: App;
  /** Does one step and draws the panel anew. */
  apply(c: Command): void;
  render(): void;
  /** A slider is held: a library change waits for its end before the panel is drawn anew. */
  slideStart(): void;
  slideEnd(): void;
  /** The keys these actions have now, leaving out those without one. */
  hints(...ids: ActionId[]): string[];
}
```

- Each section file exports one function of its file's name, `(p: Panel) => HTMLElement | null`. `propertiesPanel.ts` keeps `buildPropertiesPanel(app, watchMap?, top?)`, the listeners, `keepFocus` and `draw`.

Nothing a GM sees changes. No test changes.

- [ ] **Step 1: Move the code.** No file over 300 lines.
- [ ] **Step 2: Run** `npx tsc --noEmit`, `npx vitest run tests/unit/ui` and `npx playwright test ui tools layout roomPanel scatter paths roofs doors placing --trace off` — Expected: PASS, with no test file in the diff.
- [ ] **Step 3: Commit** (`refactor: one file for each section of the right panel`).

### Task 2: What is picked comes first

**Files:**
- Modify: everything in `src/ui/panel/`, `src/ui/propertiesPanel.ts`, `src/ui/styles.css`
- Test: `tests/unit/ui/mixed.test.ts`, `tests/e2e/pickedPanel.spec.ts`; old words in the e2e specs that name them

**Interfaces:**
- Consumes: `Panel`; `reorderObjects(doc, ids, way: OrderWay)`.
- Produces, in `fields.ts`:

```ts
/** The value they all have, or 'mixed'. Numbers are the same within 1e-6. */
export function shared<T, V>(items: readonly T[], of: (item: T) => V): V | 'mixed';
```

`numberInput` and `slider` take `number | 'mixed'`. A mixed number box is empty with the placeholder "Mixed"; an empty box or one that isn't a number changes nothing and shows its old value again. A mixed slider's number reads "Mixed" and its thumb stands at the first thing's value. A mixed list has a disabled "Mixed" choice, chosen, as the Room's Floor has now. Mixed colours show "Mixed" beside the box.

**Order of sections** (`draw`): `[tool, picked, map]`, where the tool's section is left out in Select when something is picked, and also when Scatter, Paths or Lights is on and a thing of its own kind is picked; Map is left out when anything is picked or in the hand. An object in the hand or a room to set down keeps today's section.

**Map** gets the "Borders between textures" tick box (`data-borders`); Paint loses it.

**Select's help:** "Click something to pick it, or drag a box round several. Double-click picks a whole room, Alt-click what lies beneath. Drag to move; drag a room's wall to make it larger or smaller." The keys go to one last line of the picked thing's section (`data-pick-keys`), such as "R turns, [ ] change the size, F mirrors.", with only what works on it: a light alone has neither turning nor size.

**Objects:** "Angle (°)" (`data-object-angle`, 0 to 360, step 15); "Size (%)" (`data-object-size`, 10 to 2000, step 10, 100 × scale); two rows of two buttons: Bring forward, Send back, To front, To back (`data-order` = `up`, `down`, `top`, `bottom`), the first two with their key in the tip. Delete's tip has its key everywhere.

**Walls:** the line "n segment(s)" goes. **Paint:** the texture's picture and name (`data-painting`) in place of "Painting: … (slot n)"; with none chosen "Choose a texture on the left". The "slots are in use" sentences become "This layer already has 8 textures, so this floor can't be added. Pick one that is on the map, or No floor." "Size" becomes "Brush size", Strength and Hardness show percents, "sq" becomes "squares".

**Cursor:** the number boxes and the map's name get data attributes, so `keepFocus` gives them the cursor back after Enter or an arrow key.

- [ ] **Step 1: Write the failing tests.** `shared`: one, equal, different, none, 0.1 + 0.2 against 0.3. E2e at 1366 × 768 on The Crossing Inn, for its barrel, a light, a wall, a door, the river and the table: with the Layers list shut, the heading of the picked thing is the first in the panel, and its Delete lies inside the window without scrolling; Scatter areas are left out of that. The table of the spec's section 2, one line each. Two objects at 0° and 90°: "Mixed"; empty and "x" change nothing; 45 turns both in one undo step. The same for size, wall looks, two lights and two roofs. Bring forward and To front do what their names say, and at the top there is no undo step. A size typed for a barrel, then a click on a chest without Enter: the barrel has the size, the chest hasn't. Enter in Angle and in Name keeps the cursor. A changed key for Turn right shows in the last line.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui` and `npx playwright test pickedPanel --trace off` — Expected: FAIL (`shared` isn't there; the first heading is "Select").
- [ ] **Step 3: Implement.** Change old tests that name Rotation, Scale, "Painting:" or `data-borders` under Paint.
- [ ] **Step 4: Run both, then** `npx playwright test ui tools layout roomPanel doors roofs borders restyle placing shortcuts mapSize maps --trace off` — Expected: PASS.
- [ ] **Step 5: Look** at the panel for each kind of thing in both looks at 1366 × 768, and at 1024 × 700 with Large text.
- [ ] **Step 6: Commit** (`feat: the right panel starts with what is picked`).

### Task 3: Boxes as big as they are drawn

**Files:**
- Modify: `src/model/roomBox.ts`, `src/editor/tools/roomTool.ts`, `src/editor/tools/brushTool.ts`
- Test: `tests/unit/model/roomBox.test.ts`, `tests/unit/editor/roomTool.test.ts`, `brushTool.test.ts`, `tests/e2e/rooms.spec.ts`

**Interfaces:**
- Produces: `export const NEAR_LINE = 0.25`, and `dragBox(doc: MapDoc, start: Vec2, end: Vec2, walls?: boolean): { from: Square; to: Square }` in place of `roomBox`. Without `walls` it goes by `NEAR_LINE` alone; with it a line where a room ends reaches `ON_LINE` (0.4), as now.

An end within 0.25 of any grid line counts as on it. The rules for both ends on one line, for the map's edge and for a drag off the map stay as they are. Rooms add and erase with `walls`; Paint's Rectangle without. A click with Alt still erases the one square under the pointer, and a click with Rectangle still paints it: under `CLICK_SLOP` screen pixels it is `squareAt(end)`. The outline, the size and what is made come from the same call.

- [ ] **Step 1: Write the failing tests.** On an empty map, from (4, 4) to (10, 8), with each end off by −0.2, 0 and 0.2 in each direction: columns 4 to 9 and rows 4 to 7, in all four directions of the drag. From 4.5 to 9.5: columns 4 to 9. 0.25 counts as on the line, 0.26 doesn't. From 4.1 to 4.9: one square. Beside a room, 0.4 still counts. At the map's edge and off it as the old tests say. RoomTool: add, erase and add with a roof make that box; BrushTool: Rectangle paints it, Pencil and Fill stay by the square. E2e: a mouse drag from corner to corner shows "6 × 4" and makes 6 × 4.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/roomBox.test.ts tests/unit/editor` — Expected: the new tests FAIL with one column and one row too many.
- [ ] **Step 3: Implement.** The old test "without rooms … it is the squares under the pointer" changes to the spec: 2.9 to 6.1 is columns 3 to 5.
- [ ] **Step 4: Run it again, then** `npx playwright test rooms building buildings roofs roomPanel roomSide tools borders caves --trace off` — Expected: PASS. A test whose drag starts near a line and now gets another room is changed only if the new room is the one the spec asks for.
- [ ] **Step 5: Commit** (`fix: rooms and rectangles are as big as the box that was drawn`).

### Task 4: The Layers list

**Files:**
- Modify: `src/ui/layersPanel.ts`, `src/model/layers.ts` (`layerContents`), `src/ui/styles.css`, `src/app.ts` (`setTool`)
- Test: `tests/unit/model/layers.test.ts`, `tests/e2e/layersPanel.spec.ts`, `tests/e2e/layerTargets.spec.ts`

**Interfaces:**
- Produces: `layerContents(doc, id)` gives each kind topmost first: objects by falling `z`, the later one first where they are the same; areas and paths the later first. The panel lists objects, areas, paths.

- `revealSelection` no longer opens a layer. In a layer that is open it still shows all when what is picked lies beyond the first five. After a pick the first picked row, or else the picked layer's row, scrolls into view inside the list.
- Shift-click on a row adds or takes it away, through `app.select`. A door that is picked makes way, as on the map.
- Dragging a picked row takes every picked thing that lies on an object layer; dragging another row takes it alone. One `moveToLayer`. Those already there stay as they are; with nothing to move there is no undo step.
- `drop-target` becomes `drop-above`, `drop-below` and `drop-on`. A layer that goes down gets its line at the row's lower edge. On the base row the line is above it, and the layer lands on 1.
- The heading with the plus stays; only the list scrolls. `max-height: 45%` stays for the whole.
- Greyed-out menu items have a `title`: "The base layer stays at the bottom", "It is on top already", "It can't go below the base layer", and for Walls, Lights and Roofs "Every map has this layer".
- `setTool`: Rooms remembers the walls layer; Scatter and Paths the object layer when there is one. `lastPaint` doesn't change, so room floors go where they went.

- [ ] **Step 1: Write the failing tests.** `layerContents` with equal and mixed z. Picking a barrel on the map leaves the list shut; with it open, its row lies inside the list's box, also as the 30th of 34. To front moves the row to the top. Shift-click picks two, and again one; dragging one of three picked moves three and one Undo brings back all three; an unpicked one moves alone. For each pair of rows, up and down, the line's edge names the place where the layer then is. The plus is in sight with twelve layers, scrolled to the end. Rooms marks Walls and its floor lands on the paint layer used last; Scatter and Paths mark Objects; on a map without object layers, picking Scatter adds no layer and no undo step. A row clicked after Undo took its thing away does nothing.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/layers.test.ts` and `npx playwright test layersPanel layerTargets --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test layers layerControls layerRender layersCompat selectDrag clipboard --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: the Layers list stays as you left it, topmost first`).

### Task 5: Finding things in the Library

**Files:**
- Create: `src/assets/searchWords.ts`
- Modify: `src/ui/libraryFilter.ts`, `src/ui/libraryPanel.ts`, `src/ui/styles.css`
- Test: `tests/unit/assets/searchWords.test.ts`, `tests/unit/ui/libraryFilter.test.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Produces:

```ts
// searchWords.ts
export function searchWords(id: AssetId): readonly string[];          // [] for added pictures
export interface ToolHint { words: readonly string[]; text: string; button: string; go: { tool: 'wall' | 'room' | 'path' | 'light' | 'scatter'; kind?: WallKind; shape?: RoomShape } }
export const TOOL_HINTS: readonly ToolHint[];
// libraryFilter.ts
export function matches(item: { id: string; name: string; group: string }, query: string): boolean;
export function filterAssets<T extends { id: string; name: string; group: string }>(items: T[], query: string, group: string | null): T[];
export function hintFor(query: string): ToolHint | null;
export const groupLabel: (group: string) => string;                    // 'Starter' → 'Basics', '' → 'Imported'
export const shownName: (m: { id: string; name: string }) => string;   // an added picture without .png, .jpg, .jpeg or .webp
export const sizeText: (m: AssetMeta) => string;                       // '6 × 8', at most one decimal
```

A query is split at spaces and dashes. Each of its words has to be part of the shown name or the group's label, or start one of the search words. A hint shows when a word of three letters or more starts one of its words, also above results, in both tabs. Its button calls `app.pickTool` after setting the wall kind or room shape.

Search words, by piece: brazier, campfire, hearth, forge, stove, torch-stand: *fire, flame*; campfire: *camp*; brazier, torch-stand, campfire: *light*; hearth: *fireplace, chimney*; stove, kitchen-counter, cauldron, larder-shelf: *kitchen, cook*; cauldron: *pot, witch*; crate: *box, cargo*; barrel, keg-rack: *cask, beer, wine*; chest: *treasure, loot, trunk*; bookshelf: *books, library, shelf*; statue: *sculpture, monument*; altar: *shrine, temple, church*; sarcophagus, gravestone: *tomb, grave, coffin, dead*; bones: *skeleton, skull*; spiked-pit, pressure-plate, trapdoor: *trap*; trapdoor: *hatch, cellar*; floor-grate: *drain, sewer, bars*; cobweb: *spider, web*; stairs-down, stairs-up, spiral-stairs: *steps, ladder*; pillar, broken-pillar, rock-column: *column*; stalagmites, crystals, mushrooms: *cave*; crystals: *gem*; bed, double-bed, bedroll: *sleep, inn*; stool, bench, chair, armchair, throne: *seat, sit*; throne: *king, royal*; wardrobe: *closet, clothes*; desk: *writing, study*; large-rug, round-rug, carpet-runner: *carpet*; banner: *flag*; anvil, forge, workbench: *smith, blacksmith*; weapon-rack: *armory, sword*; market-stall: *shop, merchant*; jetty: *dock, pier*; rowboat: *boat, ship*; wooden-bridge, stone-bridge: *crossing*; fence, gate: *barrier*; signpost: *road, sign*; tent, large-tent, bedroll: *camp*; cart, covered-wagon: *caravan*; hay-bale: *farm, straw*; woodpile, fallen-log, stump: *wood, timber*; tree, pine, dead-tree, bush: *forest, plant*; reeds: *swamp, grass*; standing-stone: *circle, druid*; rock, rubble: *stone, boulder*; well: *water*; cottage, house: *home, hut*; tavern: *inn, pub*; round-tower, square-tower, gatehouse: *castle, keep*; windmill, windmill-sails: *mill*. By texture: grass: *field, lawn*; dirt, mud: *earth, ground*; flagstone, cobblestone: *stone, street*; wood-planks: *floor, boards*; sand: *desert, beach*; water: *river, sea, lake*; snow: *ice, winter*; cave-rock, solid-rock: *stone*; crypt-floor: *dungeon, tiles*; mud: *swamp*.

Hints: *door, doors* → "Doors, windows and openings are in the Walls tool.", button "Open Walls", kind door; *window, windows* and *opening, archway* the same with their kind; *wall, walls* → "Walls are in the Walls tool."; *room, rooms, floor, floors, roof, roofs* → "Rooms, with floor and roof, are in the Rooms tool.", "Open Rooms", shape box; *cave, caves* → "Caves are dug with the Rooms tool.", "Open Rooms", shape cave; *road, roads, river, rivers, path, paths, stream, trail* → "Roads and rivers are in the Paths tool.", "Open Paths"; *light, lights, lamp, lantern, torch, candle* → "Things that shine need a light from the Lights tool.", "Open Lights"; *forest, forests* → "Scatter fills an area with trees.", "Open Scatter".

**The panel:** "No matches" goes under the chips. With a group chosen: "No matches in Dungeon", button "Search everything" (`data-search-everything`), when all groups have some. When the other tab has some: "3 in Textures" or "3 in Objects" (`data-search-other-tab`), which goes there and keeps the text. Object cards have a second line with `sizeText` (`.asset-size`), and the tip "House, 6 × 8 squares". The lists scroll between a fixed head and a fixed foot, which holds "Add art folder…" and the "Placing on" line. Chips are hidden when there is one group only.

- [ ] **Step 1: Write the failing tests.** Every id in the table is a built-in piece or texture, and no word stands twice for one of them. "fire" gives exactly brazier, campfire, hearth, forge, stove and torch stand; "FIRE " the same; "stone bridge" the stone bridge; "furniture" every piece of that group; "(" and "." nothing, without an error; "wood-pl" the planks. `hintFor`: "window" → kind window; "do" → null; "door" → a hint, and Door frame and Trapdoor below it. `sizeText`: house "6 × 8", an added 300 × 200 picture at 256 pixels a square "1.2 × 0.8". `shownName` keeps "Mr. Tree". E2e: the four messages and their buttons; the button for windows leaves Walls on with Window chosen; "Add art folder…" in sight at 1024 × 700 with the list scrolled; the project file has no search words.
- [ ] **Step 2: Run** `npx vitest run tests/unit/assets tests/unit/ui` and `npx playwright test library --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test placing tools layout starterArt projects ui --trace off` — Expected: PASS.
- [ ] **Step 5: Look** at both tabs in both looks, at 1366 × 768, and at 1024 × 700 with Large text.
- [ ] **Step 6: Commit** (`feat: the Library finds things by other words, and says where the rest is`).

### Task 6: Scatter's list

**Files:**
- Modify: `src/ui/panel/scatterSection.ts`, `src/ui/styles.css`
- Test: `tests/e2e/scatter.spec.ts`

**Interfaces:** Consumes `matches`, `shownName`, `slider`, `Panel`.

Order: Preset, Brush size (in the Scatter tool), Density, Smallest, Largest, Objects. Density in percent. The list holds the ticked ones first, in the order of `picks`, then the others from A to Z. Above it stands a search box (`data-scatter-search`, "Search objects"); a ticked one shows whatever is typed. The typed text and the list's scroll place belong to the panel and stay when it is drawn anew; another pick or tool clears them. Typing never makes an undo step, and Esc in the box empties it first.

- [ ] **Step 1: Write the failing tests.** Forest: Tree, Bush and Rock are the first three rows. "fire" leaves them and the six of Task 5. Ticking Campfire puts it fourth, keeps the text and the cursor in the box, and is one undo step. The brush slider lies inside the window at 1366 × 768.
- [ ] **Step 2: Run** `npx playwright test scatter --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again, with** `ui shortcuts` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: Scatter shows its chosen objects first, with a search`).

### Task 7: Kinds of light

**Files:**
- Create: `src/ui/panel/lightSection.ts`
- Modify: `src/model/lights.ts`, `src/editor/tools/lightTool.ts`, `src/ui/panel/toolSection.ts`, `selectionSection.ts`
- Test: `tests/unit/model/lights.test.ts`, `tests/unit/editor/lightTool.test.ts`, `tests/e2e/tools.spec.ts`

**Interfaces:**
- Produces:

```ts
export type LightLook = Pick<Light, 'radius' | 'color' | 'intensity'>;
export type LightKind = 'torch' | 'candle' | 'campfire' | 'moonlight';
export const LIGHT_KINDS: Readonly<Record<LightKind, { label: string } & LightLook>>;
export function lightKindOf(l: LightLook): LightKind | null;   // all three the same; colour in any case
// LightTool
settings: LightLook;                                           // begins as Torch
```

Start values: Torch 4, `#ffc27a`, 0.5; Candle 2, `#ffd08a`, 0.4; Campfire 6, `#ffab5c`, 0.6; Moonlight 10, `#a9c4ff`, 0.35. `DEFAULT_LIGHT` stays as it is: project files without these values are read with it.

The section is the same for the next light and for picked ones: four buttons in two columns (`data-light-kind`), Radius (squares), Colour, Strength in percent. In the Lights tool a change to a picked light also becomes the next light's; in Select it doesn't. Each change to picked lights is one undo step, a kind too.

- [ ] **Step 1: Write the failing tests.** `lightKindOf` for each kind, for a changed radius and for `#FFC27A`. The first light is a Torch. Candle chosen, two lights placed: both are candles. A placed light's radius set to 9 in the Lights tool: the next has 9; in Select: it hasn't. Moonlight for three picked lights is one undo step. A project file without light values reads as before. Undo of a change leaves `settings`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/lights.test.ts tests/unit/editor/lightTool.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again, then** `npx playwright test tools ui pickedPanel export projects --trace off` — Expected: PASS.
- [ ] **Step 5: Make a picture** of the four kinds, and of four torches three squares apart, on flagstone, planks and grass. The pattern of the floor shows under the torches: no more than 1% of the pixels between them are at 250 or above in all three colours, and the contrast between stones and joints is at least half of that without lights. Change the values until it does. Send the picture to the owner; their word on it is needed before Task 10 ends.
- [ ] **Step 6: Commit** (`feat: Torch, Candle, Campfire and Moonlight`).

### Task 8: Messages over the map

**Files:**
- Create: `src/ui/noticeBar.ts`
- Modify: `src/app.ts`, `src/editor/layerTargets.ts`, `src/editor/tools/tool.ts`, `src/editor/tools/selectTool.ts`, `src/editor/hit.ts`, `src/ui/shell.ts`, `src/ui/statusBar.ts`, `src/ui/styles.css`, `tests/unit/editor/fakeCtx.ts`
- Test: `tests/unit/ui/noticeBar.test.ts`, `tests/unit/editor/hit.test.ts`, `selectTool.test.ts`, `tests/e2e/notices.spec.ts`

**Interfaces:**
- Produces:

```ts
// noticeBar.ts
export const noticeMs: (text: string) => number;               // 5000 to 9000: 3000 + 80 for each character
export function buildNoticeBar(app: App): HTMLElement;         // div.map-notice > span.notice-text[role=status], button
// hit.ts
/** The locked, visible layer of the topmost thing under `p` that would be hit if it were open. */
export function lockedAt(ctx: ToolContext, p: Vec2): Layer | null;
// app.ts and ToolContext
notify(text: string, blocked?: string): void;                  // `blocked`: the id of the locked or hidden layer the text is about
blockedLayer: string | null;                                   // App only
```

`claimLayer` gives `blocked` with its notice, and the App passes it on. `applyPlaced`, `deleteItems` and the other places that say "… is locked" or "… is hidden" do the same where they know the layer; without an id the text shows without a button.

The button reads "Unlock" or "Show" by the layer's state now, applies `setLayerLocked(id, false)` or `setLayerHidden(id, false)`, and ends the notice. It is drawn only while that layer is in the open map and still locked or hidden. A map switch or a closed project ends the notice. The bar lies over the lower middle of the map, at most as wide as the map less 32 px, and wraps. `pointer-events: none` but for the button. A press on the button gives the map its keys back, as other buttons do. The status bar's span goes; tests that read `span.status-notice` read `.map-notice .notice-text`.

`lockedAt` runs `hitsAt` on a copy of the context whose map has no locks. SelectTool asks it only at the end of a click, without Shift or Alt, that hit nothing and drew no box, and then says "Objects is locked".

"Exports at 70 px a square" becomes "70 px a square".

- [ ] **Step 1: Write the failing tests.** `noticeMs` for 5, 40 and 200 characters: 5000, 6200, 9000. `lockedAt`: a locked crate on open ground, a locked crate over an open one (the open one is picked, nothing is said), a hidden layer (null), a locked base layer (null). E2e: Paint on a locked base shows the message over the map with Unlock; Unlock makes one undo step, and a stroke then paints. Hidden Roofs show Show. A click through the message on the map paints there. Unlock is gone after a map switch and after Undo unlocked the layer. A second notice starts its own time. At 1024 × 700 the longest notice in the app is readable in full.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/noticeBar.test.ts tests/unit/editor` and `npx playwright test notices --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both, then** `npx playwright test layersPanel layerControls layerTargets roomPanel building doors clipboard placing tools safety projects export --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** (`feat: messages show over the map, with a way to unlock`).

### Task 9: Readable greys, tidy boxes, and what was left over

**Files:**
- Modify: `src/ui/theme.ts`, `src/ui/styles.css`, `src/ui/panel/pathSection.ts`, `src/render/lightLayer.ts`, `src/render/mapRenderer.ts`, `README.md`
- Test: `tests/unit/ui/theme.test.ts`, `tests/e2e/theme.spec.ts`, `hover.spec.ts`, `paths.spec.ts`

- `faint`: light `#6d5c46`, dark `#8a939f`. `muted` and `faint` reach 4.5 on `bar`, `panel`, `raised`, `field` and `selected`, in both looks.
- The eye and lock lose their 55% opacity, and a hidden layer's name is `faint` in place of half see-through; so are disabled menu choices.
- `.menu button:focus-visible` gets the focus ring that other buttons have.
- Tick boxes stand right before their words, in a row of their own (`.field.check`): "Borders between textures", and in Paths "Darker banks" in place of "Bank" with "darker edge".
- Paths: the heading of a picked one is its style's label, "Road or river" for custom; "New road or river" before drawing. "Edges" and Scatter's sizes in percent, Width in squares.
- The ring round each light is drawn with `roundIn`. The door shown under the pointer goes while the map is being moved, whatever kind of wall is chosen (`setPointerShown`).
- Search all text a GM can read for the words that the spec's section 8 takes away.

- [ ] **Step 1: Write the failing tests.** The contrast pairs above. E2e: the tick box's right edge is within 12 px of its words; moving through a menu with the arrow keys shows a ring; with Wall chosen and the pointer over a door, Space held shows no door picture; at 200% the light's ring has at least 16 corners, read from its drawn points; the headings River and Road or river.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/theme.test.ts` and `npx playwright test theme hover paths --trace off` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Bring the README's table of tools up to the new words.
- [ ] **Step 4: Run both, then** `npx playwright test layout ui caves borders settings --trace off` — Expected: PASS. `grep -rnE "segment\(s\)|\bslot [0-9]|[0-9] sq\b" src/ui src/editor README.md` finds nothing a GM reads.
- [ ] **Step 5: Look** at every panel, menu and window in both looks.
- [ ] **Step 6: Commit** (`fix: greys that can be read, boxes beside their words, round light rings`).

### Task 10: Release 0.8.1

**Files:**
- Modify (app): `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the app's own entry), `tests/e2e/perf.spec.ts`
- Create (site, branch `changelog-0.8.1`): `content/changelog/0.8.1.md`; modify `content/tester-guide.md` and `index.html` where they use the old words

- [ ] **Step 1: Measure.** A speed test: on the finished map with the most things, twenty picks one after another, from `app.select` to the next frame's end; the median is at most 50 ms. Run alone.
- [ ] **Step 2: Go through the spec** by hand in the built app, point by point, sections 1 to 8, and its three lines under "Success".
- [ ] **Step 3: Set the version** to 0.8.1. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked` — Expected: exit 0.
- [ ] **Step 4: Run everything:** `npx vitest run`, `npx tsc --noEmit`, `npx vite build`, `npx playwright test --trace off` (perf alone, last), and the testers' random-actions script (`audit/qa1`) — Expected: all pass. Open a map saved by 0.8.1 with a build of tag v0.8.0, and the other way round. Push; CI must be green, and any red run is looked into.
- [ ] **Step 5: Whole-branch review** by a fresh reviewer, with the Review Focus list. Fix what matters, then run the suite again.
- [ ] **Step 6: Run the Build installers workflow** on the branch — Expected: both systems build.
- [ ] **Step 7: Write the change log page,** and update the guide and the landing page. Run the site's checks — Expected: pass. Push.
- [ ] **Step 8: Ask the owner** to approve merging `tidier-panels` to the app's main, and `changelog-0.8.1` to the site's main once 0.8.1 is out. The release itself is for the testers: no round with test files before it.
- [ ] **Step 9: Only when main says 0.8.1 and main's own CI is green,** tell the owner "publish now" with the plain-text release description in the same message.
- [ ] **Step 10: After they publish:** check the tag's commit, watch the build, check `latest.json`, merge the site branch, look at the live pages, then give the Discord note.
