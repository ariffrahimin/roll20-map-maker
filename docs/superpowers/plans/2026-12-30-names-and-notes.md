# 0.12.0 "Names and notes" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GM writes names on the map for the players and numbered notes for themselves, and takes the notes to Roll20 with one button.

**Architecture:** Names and notes are two lists beside the map's layers, each with its own hidden and locked mark. `playersMap` and `doorsMap` drop the notes before anything is drawn or written, so the drawing never has to know who is looking. One function paints letters with the browser's own 2D canvas: onto the finished picture in an export, onto textures on the screen.

**Tech Stack:** Tauri 2, TypeScript, PixiJS 8, Vite 8, Vitest 5, Playwright 1.63. New: `@fontsource/cinzel`, `@fontsource/uncial-antiqua`, `@fontsource/caveat` (all OFL-1.1).

**Spec:** `docs/superpowers/specs/2026-12-30-names-and-notes-design.md`

## Global Constraints

- Words on screen: **Text** (the tool, key N), **Name**, **Note**, **Names**, **Notes**, **Copy notes**; letters **Storybook**, **Carved**, **Old script**, **By hand**, **Plain**.
- Limits: a name 120 letters, a title 120, a note 4,000; size 0.3 to 6 squares; numbers 1 to 999.
- No number, title or text of a note in anything made for the players, neither in the picture nor in the file.
- Letters are never mirrored, and keep their angle when a group or a house is turned.
- The map file stays format 2; 0.11.0 opens it and keeps names and notes when it saves.
- A map without names and notes: files, export window, Layers panel and drawing are as in 0.11.0.
- No new art. Branch `names-notes`. Nothing is merged or published without the user's yes.
- Playwright through one run at a time, `--trace off`; no `npm run build` while it runs.

## Review Focus

1. A long note is being typed when the app crashes or the window is closed: the recovery copy has what was typed, and closing asks to save. Task 4.
2. The cursor is still in a field when the GM saves, exports, presses Undo in the menu, takes another tool or opens another map: the text is recorded first, on the right map. Tasks 4 and 8.
3. Typing with an input method (Japanese, Chinese, accents on a Mac): Enter that ends a composition doesn't end the name, and a limit never cuts an emoji in half. Task 4.
4. Notes or Names are locked or hidden when something is set down, pasted, or in a house that moves: a message with the button that opens them, and nothing is lost. Tasks 4, 5 and 6.
5. A name 6 squares high with 120 letters, or 100 names while zooming: no crash, no blank letters, no stutter. Task 3.

---

### Task 1: Names and notes in the map and its file

**Files:**
- Create: `src/model/texts.ts`, `src/model/textCommands.ts`, `tests/unit/model/texts.test.ts`, `tests/unit/model/textCommands.test.ts`
- Modify: `src/model/types.ts`, `src/model/layers.ts`, `src/project/projectFile.ts`
- Test: `tests/unit/project/projectFile.test.ts`

**Interfaces:**
- Produces, in `types.ts`:

```ts
export type Lettering = 'storybook' | 'carved' | 'old-script' | 'by-hand' | 'plain';
export interface NameLook { letters: Lettering; size: number; color: string; rotation: number }
export interface MapName extends NameLook { id: string; pos: Vec2; text: string }
export interface MapNote { id: string; pos: Vec2; number: number; title: string; text: string }
export interface TextList<T> { hidden?: boolean; locked?: boolean; items: T[] }
// MapDoc: names?: TextList<MapName>; notes?: TextList<MapNote>   (missing: none)
```

In `texts.ts`: the limits above as `NAME_MAX`, `TITLE_MAX`, `NOTE_MAX`, `NAME_SIZE`, `NUMBER_MAX`; `NAME_COLORS = ['#f7ecd2', '#2a1c10', '#8d2b1f', '#123c55', '#2f5a2c']`; `NEW_NAME: NameLook` (storybook, 1, the first colour, 0) and

```ts
export type TextKind = 'names' | 'notes';
/** Stands for the list where a layer is asked for: what is locked or hidden, and its name in messages. */
export interface TextRow { id: 'text:names' | 'text:notes'; name: 'Names' | 'Notes'; hidden?: boolean; locked?: boolean }
export const textRow: (doc: MapDoc, kind: TextKind) => TextRow;
export const namesOf: (doc: MapDoc) => MapName[];   // [] without a list
export const notesOf: (doc: MapDoc) => MapNote[];
/** Highest number + 1 and on; past 999 the lowest free ones. */
export function nextNumbers(doc: MapDoc, count: number): number[];
/** Cut to `max` letters, never within one. */
export function cutText(text: string, max: number): string;
```

In `textCommands.ts`: `addTexts(names: MapName[], notes: MapNote[])`, `updateName(id, patch)`, `updateNote(id, patch: Partial<Pick<MapNote, 'pos' | 'title' | 'text'>>)`, `setNoteNumber(doc, id, number): Command | null`, `deleteTexts(ids: string[])`, `setTextFlag(kind: TextKind, flag: 'hidden' | 'locked', on: boolean)`, each a `Command`. In `layers.ts`: `isOpen` and `refusal` take a `Layer | TextRow`; `rowById(doc, id): Layer | TextRow | undefined`.

- [ ] **Step 1: Write the failing tests**
  - `nextNumbers`: no notes → `[1]`; 1, 2, 7 → `[8, 9]` for two; 999 and 3 there → `[1, 2]`.
  - `setNoteNumber`: a free number is taken; a used one swaps the two, one Undo puts both back; the same number → null; 0, 1.5 and 1000 → null.
  - Each command done and undone gives the map as before (`toEqual`), also the order in the list; the last one taken away and no mark set → the map has no list.
  - `cutText('👑'.repeat(130), 120)` has 120 crowns.
  - File: a map with both lists, hidden and locked, comes back equal through `mapEntries` and `readMapEntries`; a map without them has neither key in `map.json`.
  - Damaged: `names: null`, `names: 5`, an item without a place, a name with only blanks → left out; unknown letters → storybook; size 90 → 6; colour `"nonsense"` → the first colour; a number that is missing, 2.5 or there twice → the next free one; an id that is missing or that another thing has → a new one; a title that is no text → empty. None of them throws. A place beside the map stays.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model tests/unit/project`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them again. Expected: PASS.
- [ ] **Step 5: Commit** "feat: names and notes in the map and its file".

### Task 2: What each file may show

**Files:**
- Modify: `src/model/secrets.ts`, `src/export/exportFlow.ts` (`secretsNow`), `src/rooms/roomPicture.ts`
- Test: `tests/unit/model/secrets.test.ts`, `tests/unit/export/uvtt.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `secretsOf(doc)` gains `notes: number` (0 when the list is hidden), and `hasSecrets` counts it. `playersMap` and `doorsMap` have names and no `notes` key; `secretsMap` has notes and no `names` key.

This comes before anything is drawn, so that no commit of this branch can leak.

- [ ] **Step 1: Write the failing tests**
  - A map with notes titled "Zugzwang" and one name "Millbrook": `JSON.stringify` of `playersMap` and `doorsMap` (ground left out) holds "Millbrook" and not "Zugzwang", nor a key `notes`; the source is unchanged. `uvttBytes(buildUvtt(…))` as text holds neither word, for Solid wall and Roll20 door.
  - `secretsMap` holds the notes and not "Millbrook". A map with notes alone: `hasSecrets` is true; with the list hidden, false.
- [ ] **Step 2: Run** `npx vitest run tests/unit/model/secrets.test.ts tests/unit/export`. Expected: FAIL.
- [ ] **Step 3: Implement.** `secretsNow` copies the notes too. A saved room's picture leaves notes out: their numbers change when it is set down.
- [ ] **Step 4: Run** them again. Expected: PASS.
- [ ] **Step 5: Commit** "feat: notes stay out of the players' map".

### Task 3: Letters on the map and in pictures

**Files:**
- Create: `src/render/letters.ts`, `src/render/textLayer.ts`, `tests/unit/render/letters.test.ts`, `tests/e2e/names.spec.ts`
- Modify: `src/ui/fonts.ts`, `package.json`, `package-lock.json`, `src/render/layerStack.ts`, `src/render/mapRenderer.ts`, `src/export/imageExport.ts`
- Test: `tests/e2e/perf.spec.ts`, `tests/e2e/secrets.spec.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces, in `letters.ts`:

```ts
/** The drawn size of a name before it is turned, in squares, its edge included. */
export function nameBox(n: Pick<MapName, 'text' | 'letters' | 'size'>): { w: number; h: number };
export const NOTE_R = 0.34;                                  // squares; two and three digits make it wider, not higher
export function noteBox(number: number): { w: number; h: number };
/** Dark round light letters, light round dark ones. */
export function edgeOf(color: string): '#1d140b' | '#fbf3df';
/** Paints names, then notes. One unit of `ctx` is one square. */
export function paintTexts(ctx: CanvasRenderingContext2D, names: MapName[], notes: MapNote[]): void;
/** Loads the letters these need; true when any were still missing. */
export function loadLetters(names: MapName[], notes: MapNote[]): Promise<boolean>;
```

`TextLayer` (a `Container`, always the last child of the editor's `LayerStack`): `sync(doc)`, `sharpen(view)` once per frame. `drawStack` calls `paintTexts` on its output canvas after the last tile; `loadStack` awaits `loadLetters` in its loop, and once more when the texts changed meanwhile.

- [ ] **Step 1: Write the failing tests**
  - Unit: `edgeOf` for the five colours: dark, light, light, light, light; `#808080` gives one of the two.
  - Browser, exports at 70, 140 and 280 pixels per square: one name in each kind of letters, turned by 0, 30 and 180 degrees, two lines, over a roof. Its ink's bounding box, in squares, is within 0.03 of `nameBox` turned, and of the ink on the screen, at each size; it covers the roof.
  - The first thing after the start is an export, with letters never shown before: the same picture as a second export.
  - "Łódź", "Ñandú", "Київ" and "東京" in Carved: ink where each letter is, no two of them the same shape (an empty box would be).
  - The players' picture of a map with names and 7 notes equals, pixel by pixel, that of the same map without its notes: .uvtt's image with Solid wall and with Roll20 door, and Image only. The GM's picture has violet pixels at each number and none of a name; see-through elsewhere. Image only for the GM has both. Hidden Names or Notes are in none of them.
  - 120 letters at 6 squares on the largest map, zoomed in fully: drawn, no error in the console, no texture side over 4096.
  - `perf`: 200 notes and 100 names on the largest map: a move, a pan and a zoom each add under 16 ms to an idle frame, as the other checks there ask.
- [ ] **Step 2: Run** `letters` and, in the browser, `names`, `secrets`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Fonts: Storybook EB Garamond 600 italic, Carved Cinzel 700, Old script Uncial Antiqua 400, By hand Caveat 700, Plain Source Sans 3 600; each with `"Source Sans 3", sans-serif` behind it for what it lacks. Loaded by `document.fonts.load(font, text)`, as each file only holds some alphabets.
  - Lines are measured at one fixed font size and scaled, so they break and sit the same at every resolution. Lines are centred, 1.05 of the size apart; the edge is 0.14 of the size wide, with round corners, under the letters.
  - A note is a disc in `SECRET` with a `SECRET_EDGE` ring and white Plain digits.
  - On the screen each name is a texture made for the zoom in steps of two, largest side 4096. Only those in view are made sharp, at most 4 ms of it in a frame; until then the old one is stretched. Numbers of the same value share one.
- [ ] **Step 4: Run** them, `perf` alone, then `export`, `roofs`, `layerRender`, `sharp`, `savedRooms`, `mapSizeWindow`. Expected: PASS. Look at one export beside the design's mock-up.
- [ ] **Step 5: Commit** "feat: names and numbers on the map and in pictures".

### Task 4: The Text tool

**Files:**
- Create: `src/editor/writing.ts`, `src/editor/tools/textTool.ts`, `src/ui/panel/textSection.ts`, `tests/unit/editor/writing.test.ts`, `tests/unit/editor/textTool.test.ts`, `tests/e2e/textTool.spec.ts`
- Modify: `src/editor/keymap.ts`, `src/editor/tools/tool.ts`, `src/app.ts`, `src/ui/toolRail.ts`, `src/ui/icons.ts`, `src/ui/propertiesPanel.ts`, `src/ui/panel/toolSection.ts`, `src/ui/noticeBar.ts`, `src/ui/switchLayer.ts`, `src/ui/projectActions.ts` (autosave), `src/assets/searchWords.ts`, `src/render/viewport.ts`, `src/ui/styles.css`
- Test: `tests/unit/editor/keymap.test.ts`, `tests/unit/editor/keyEdits.test.ts`, `tests/unit/ui/libraryFilter.test.ts`, `tests/e2e/layout.spec.ts`, `tests/e2e/shortcuts.spec.ts`, `tests/e2e/safety.spec.ts`

**Interfaces:**
- Consumes: Tasks 1 and 3.
- Produces: action `tool:text` (group Tools, key `n`); `ToolId` gains `'text'`; `ToolContext` gains `nameBox(n: MapName): { w: number; h: number }` and `editText(id: string): void` (puts the cursor in its field). `App.bringIntoView(p: Vec2)` moves the view only when `p` is outside it. In `writing.ts`:

```ts
/** A name or note while it is typed: the map shows each letter, the history gets one step when it ends. */
export class Writing {
  constructor(ctx: Pick<ToolContext, 'doc' | 'history' | 'refresh'>);
  readonly id: string | null;
  /** Grows with every letter: the recovery copy goes by it. */
  readonly count: number;
  /** `fresh`: it was just set down and is not in the history yet. */
  start(id: string, fresh: boolean): void;
  show(patch: { text?: string; title?: string }): void;
  /** Records it as one step. A name left empty goes; what didn't change is no step. */
  land(): void;
}
```

`TextTool`: `kind: 'name' | 'note'`, `look: NameLook`.

- [ ] **Step 1: Write the failing tests**
  - `Writing`: set down, "Inn", landed → one step "Add name", Undo takes it all, Redo brings "Inn"; a fresh name with only blanks → no step, no name; an old name emptied → one step "Delete name"; unchanged → no step; a fresh note left empty → stays, one step.
  - `TextTool`: a click with Name sets one down at that very place, unsnapped, with `look`; a press that moves sets down nothing; a click on a name or note picks it and `kind` follows, a drag from it moves it as one step; `[`, `]`, R and Shift+R change what is picked, or else `look`; Notes locked → notice "Notes is locked" with `blocked: 'text:notes'`, nothing set down; hidden the same.
  - Keys and search: N picks the tool; the GM's own N on Grid keeps Grid, and Text shows "No key". "text", "name", "label" → "Names and notes are in the Text tool." opening Name; "note", "number" → the same, opening Note.
  - Browser: click, type "The Miller's Rest", Enter → on the map, focus on the map; Undo once → gone. Shift+Enter → a second line. Esc, then a click → the next one, with the last one's letters, size, colour and angle. A click while typing lands the first and sets down the second, whose field has the cursor. A name's five letters, size, five colours and own colour, angle; each change is one step and shows at once.
  - Note: number 3 typed on note 5 → they swap; title and text; the list by number, "12. Robbers' niche", without a title "12."; a click on one outside the view picks it and brings it in; 200 notes scroll in the list, not the window.
  - Typing: Enter with `isComposing` doesn't end the name; the 121st letter isn't taken; Ctrl+Z in the field is the field's own; Delete and R in the field type or erase there.
  - With the cursor in the field: Ctrl+S, the menu's Undo, another tool, another map and New project each land the text first, on its own map. 200 letters typed in a note, never left, then the autosave's `tick()`: the recovery copy has them; closing the window asks to save.
  - Window 1024×700 at each text size: all eight tools and Grid are in the rail, none cut off.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Things are set down when the button is let go: at the press the browser still takes the cursor from the field, which lands what was typed.
  - `propertiesPanel` (`typing`, `keepFocus`) and `landField` treat a `textarea` as a text box; Esc in these fields keeps what was typed and goes to the map.
  - The panel in this tool: Name | Note; then the picked one's fields, or the next name's look; with Note, "Notes on this map" and the list. The five letters are shown in their own letters.
  - The autosave asks for `session.dirty` or something being written, and its revision has `writing.count` in it; the snapshot is of the map as it is, and Task 1's reader leaves an empty name out.
- [ ] **Step 4: Run** them, then `tools`, `shortcuts`, `settings`, `ui`, `library`, `projects`, `maps`, `safety` in the browser. Expected: PASS.
- [ ] **Step 5: Commit** "feat: the Text tool".

### Task 5: Picking, moving, turning and cutting off

**Files:**
- Modify: `src/editor/hit.ts`, `src/model/selection.ts`, `src/model/boxSelect.ts`, `src/model/deleteItems.ts`, `src/model/placeItems.ts`, `src/model/turnItems.ts`, `src/model/mapSize.ts`, `src/model/layers.ts` (`layerOfItem`), `src/editor/tools/selectTool.ts`, `src/editor/picked.ts`, `src/render/mapRenderer.ts` (`outlinesOf`), `src/app.ts` (`itemExists`, `layerStateOf`), `src/ui/panel/fields.ts` (`turnRow`), `pickedParts.ts` (`kindsAmong`), `selectionSection.ts`, `textSection.ts`, `src/ui/mapSizeText.ts`
- Test: `tests/unit/editor/hit.test.ts`, `selectTool.test.ts`, `picked.test.ts`, `tests/unit/model/boxSelect.test.ts`, `deleteItems.test.ts`, `placeItems.test.ts`, `turnItems.test.ts`, `mapSize.test.ts`, `tests/unit/ui/mapSizeText.test.ts`, `tests/e2e/names.spec.ts`, `tests/e2e/mapSize.spec.ts`

**Interfaces:**
- Consumes: Tasks 1, 3 and 4.
- Produces: `Hit` gains kinds `'note'` and `'name'`; `Counted` gains `names: number; notes: number`.

- [ ] **Step 1: Write the failing tests**
  - `hitsAt`: notes, then names, then roofs and all else; a turned name is hit in its turned box and not beside it; a note never by less than 8 screen pixels from its middle; locked or hidden → not hit, and `lockedAt` names the row.
  - Box, Select all and a double click on a room take both by their middle; locked ones not. A double click on a name or note calls `editText`.
  - Drag: a name or note alone, or several of them, moves freely; with a chair, by half squares like the chair; one step "Move"; Esc puts back.
  - A house with a name over its roof and three notes, dragged, turned by R four times and mirrored: each is at its place in the house, the name's angle is what it was, the text is unchanged, four turns give the old places. Notes locked → "What is on Notes stayed where it was".
  - One name alone: R turns it by 15 degrees, Mirror does nothing and its button isn't there. One note alone: no turn row. `[` and `]` change the size by a tenth, within 0.3 and 6.
  - Delete: a name, a note, both among chairs, a whole room with its notes: one step, the other numbers unchanged.
  - Map size: middles outside go, the rest move with the map; the window says "Cuts off 1 name and 3 notes."; one Undo brings all back; the hidden and locked marks stay.
  - Panel: "3 names" with their letters, size and colour, Mixed where they differ; "2 notes" with Delete; mixed picks say "1 object, 2 names, 1 note".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** In `turnOnMap` and `carry`, their middles count as those of objects and lights do.
- [ ] **Step 4: Run** the unit tests, then `selectDrag`, `turn`, `boxSelect`, `hover`, `roomCopy`, `roomPanel`, `pickedPanel`, `mapSize`, `mapSizeWindow` in the browser. Expected: PASS.
- [ ] **Step 5: Commit** "feat: pick, move and turn names and notes".

### Task 6: Copies and saved rooms

**Files:**
- Modify: `src/model/clipboard.ts`, `src/rooms/roomMap.ts` (`spans`), `src/app.ts` (`cutSelection`)
- Test: `tests/unit/model/clipboard.test.ts`, `clipboardRooms.test.ts`, `tests/unit/rooms/roomMap.test.ts`, `roomFile.test.ts`, `tests/unit/project/session.test.ts`, `tests/e2e/clipboard.spec.ts`, `tests/e2e/savedRooms.spec.ts`

**Interfaces:**
- Consumes: Tasks 1 and 5.
- Produces: `Clip` gains `names: MapName[]`, `notes: MapNote[]` and `cut?: true`.

- [ ] **Step 1: Write the failing tests**
  - Notes 2, 5 and 3 copied on a map whose highest is 7 → the copies are 8 (of 2), 9 (of 3), 10 (of 5), texts kept, originals unchanged. Pasted on an empty map → 1, 2, 3.
  - Cut note 3 and pasted → 3 again; pasted a second time → the next number. Cut, and 3 was given to another meanwhile → the next number.
  - A clip of a name alone and of a note alone: copy, paste, duplicate; it stays on the map. Names locked → the paste is refused with "Names is locked"; nothing else is pasted either.
  - `turnClip`: places turn, angles don't.
  - Room: `mapOfClip` → `mapEntries` → `readMapEntries` → `clipOfMap` keeps names and notes; set down on a map with 4 notes → 5 and up. A copied map (`duplicateMap`) has the same numbers.
  - Browser: a room with a name and two notes saved to the Library and set down on a new map; its picture shows the name and no number; copied between two maps of a project.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** in `lift`, `clipIds`, `anchors`, `place`, `turnClip`, `withoutArt`, `spans`. A name counts there with its middle, not its length.
- [ ] **Step 4: Run** the unit tests, then `clipboard`, `roomCopy`, `savedRooms`, `savedTab`, `maps` in the browser. Expected: PASS.
- [ ] **Step 5: Commit** "feat: copies and saved rooms keep names and notes".

### Task 7: Two rows in the Layers panel

**Files:**
- Modify: `src/ui/layersPanel.ts`, `src/ui/switchLayer.ts`, `src/model/texts.ts`, `src/ui/icons.ts`
- Test: `tests/unit/model/texts.test.ts`, `tests/e2e/layersPanel.spec.ts`

**Interfaces:**
- Consumes: `textRow`, `setTextFlag`.
- Produces: `rowSummary(doc: MapDoc, kind: TextKind): string`.

- [ ] **Step 1: Write the failing tests**
  - `rowSummary`: "Only for the GM · 7 notes", "Only for the GM · 1 note", "5 names"; hidden → "Hidden · left out of export".
  - Browser: a new map has five rows; with the first name and note, Notes is on top and Names below it. Each has hide and lock and nothing else: no menu, no rename by double click, not dragged, and no layer can be dropped above them. Hidden: off the map and unpicked, one Undo brings them back. A click on the row opens the Text tool with that kind. The last note taken away → the row goes, unless it is hidden or locked.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The Notes row has the violet mark that the GM's layers have.
- [ ] **Step 4: Run** `layersPanel`, `layerControls`, `layers`, `layersCompat`, `notices`. Expected: PASS.
- [ ] **Step 5: Commit** "feat: Names and Notes in the Layers panel".

### Task 8: The export window and Copy notes

**Files:**
- Create: `src/ui/copyNotes.ts`, `tests/unit/ui/copyNotes.test.ts`
- Modify: `src/ui/exportText.ts`, `src/ui/exportDialog.ts`, `src/ui/panel/textSection.ts`, `src/ui/styles.css`
- Test: `tests/unit/ui/exportText.test.ts`, `tests/e2e/secrets.spec.ts`, `tests/e2e/export.spec.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4.
- Produces:

```ts
/** All notes by number: each a heading and its text. */
export function notesText(notes: MapNote[]): { html: string; plain: string };
/** Puts both on the clipboard; false when the system doesn't let it. */
export function copyRich(t: { html: string; plain: string }): Promise<boolean>;
```

`doneText(files, opts, doors, notes: number)`.

- [ ] **Step 1: Write the failing tests**
  - `notesText`: `<h3>3. Robbers' niche</h3><p>line one<br>line two</p><p>next</p>` and "3. Robbers' niche\nline one\nline two\n\nnext"; no title → "3."; an empty note is its heading alone; `<b>` and `&` in a text come out as typed; order 2, 3, 10.
  - `hiddenText`: "Hidden from players: 1 secret door, 7 notes."; "Hidden from players: 1 note."; none when the list is hidden.
  - `doneText`, with notes: "Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there." comes last, also when the GM's picture wasn't asked for.
  - Browser: a map whose only secret is a note: the window offers the GM's picture and Players or GM, and no Secret doors field. After the export **Copy notes** is in the message; pressed, the clipboard has both forms, and the button says "Copied". The same from the list with notes on the map; without any, no button. What the GM copied on the map before can still be pasted there. A refused clipboard → "The notes couldn't be copied".
  - The export starts while a note is typed: the text is in the notes that are copied, and in no players' file.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `copyRich` first uses a `copy` event with both forms, as it works in the Mac's web view too, then `navigator.clipboard.write`. Its event must not reach `bindClipboardEvents`.
- [ ] **Step 4: Run** `export`, `secrets`, `clipboard`, `textTool`, `settings`, `ui`. Expected: PASS. Look at the window and the panel in both looks and at the largest text size.
- [ ] **Step 5: Commit** "feat: Copy notes, and notes in the export window".

### Task 9: Final check and release

**Files:**
- Modify (app): version 0.12.0 in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`; `README.md`
- Modify (site, branch `changelog-0.12.0`): `content/changelog/0.12.0.md`, `content/guide.md` ("Names and notes"), `content/testing.md`, the features page

- [ ] **Step 1:** Open a map and a saved room with names and notes, made by this branch, with 0.11.0's code (a worktree at `ae84c29`): both open; saved there and opened here, every name and note is the same; its export has neither. Remove the worktree.
- [ ] **Step 2:** Raise the version. Run the whole suites: app `npm run typecheck`, `npm test`, `npm run build`, all browser tests, then the speed tests alone; site all three. Random actions with names and notes among them (seeds as before, 30 s each): after each, no number is there twice, no empty name but the one being typed, Undo to the start gives the first map, and `playersMap` has no note. Expected: all pass.
- [ ] **Step 3:** The site's pages. The guide says: a project or room given to another GM has the notes in it; an older version doesn't show them, and leaves them behind when it moves a house. Pins are not promised: they are in the testers' checklist as something to try (paste the notes into GM Notes; are the headings still headings; drag one onto its number; on Windows and on a Mac).
- [ ] **Step 4:** "Build installers" on the branch. Expected: both installers and signed update files.
- [ ] **Step 5:** The whole-branch review by one fresh reviewer, with Review Focus. Fix Critical and Important findings, each with a test that failed first; run the suites again.
- [ ] **Step 6:** Push both branches; GitHub's checks green on each. Ask the user for one yes to merge `names-notes` into the app's main, and `changelog-0.12.0` into the site's main after the release is out.
- [ ] **Step 7:** Merge, wait for main's own checks, then give the release description together with "publish now". Afterwards: the tag on the right commit, installers attached, `/api/update` says 0.12.0 and its files match, the change log live, the Discord note.

## Decided here, not in the design

- A note that is cut and pasted keeps its number while that is free; a copy gets a new one.
- In Select, names and notes alone move freely; together with other things they move by half squares.
- A saved room's picture in the Library shows its names, not its numbers.
- A click on the Names or Notes row opens the Text tool with that kind.
