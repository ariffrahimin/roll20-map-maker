# 0.10.1 "Ready for guests" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reports are two clicks away, updates come through the website, and five known faults are gone.

**Architecture:** Tasks 1 and 2 are in the website's repository (`map-maker-site`, branch `updates-through-site` from its main): a Cloudflare Pages Function hands on GitHub's `latest.json` with its own download addresses, and the Report page fills itself in from its address. Tasks 3 to 7 are in the app (`roll20-map-maker`, branch `ready-for-guests`). Task 8 prepares the release in both.

**Tech Stack:** Tauri 2 (plugins `updater`, new: `opener`), TypeScript, PixiJS 8, Vite 8, Vitest 5, Playwright 1.63; Cloudflare Pages Functions.

**Spec:** `docs/superpowers/specs/2026-12-28-ready-for-guests-design.md`

## Global Constraints

- The website's address is `https://map-maker-site.pages.dev/`. The `opener` plugin may open addresses under it and nothing else.
- Only the app's version and the system (`Windows` or `Mac`) go along to the Report page.
- Update addresses, in this order: `https://map-maker-site.pages.dev/api/update`, then `https://github.com/ariffrahimin/roll20-map-maker/releases/latest/download/latest.json`.
- `/api/update` answers 200 only with a whole update file, else 503. Neither token nor signed address is logged.
- "Check for updates…" stays in the File menu.
- An open side a GM made on purpose stays open when a room is drawn against it.
- No new art. Nothing is merged or published without the user's yes.
- Playwright one run at a time per repository, `--trace off`.

## Review Focus

1. A release that is still building (its `latest.json` has only Windows): the one before is offered, never half an update. Task 1.
2. The website answers, but not with an update file (an error page): the app must get a failure status, or it never asks GitHub. Task 1.
3. A project opened before the art folders are read again, and one opened after: the folder's number wins in both orders. Task 6.
4. Someone changes the address of the Report page by hand (`?version=<script>`, `?system=Amiga`): the boxes stay empty. Task 2.
5. R pressed while a room is dragged out with nothing picked, and after the drag has ended: as before. Task 5.

---

### Task 1: The website hands on updates (map-maker-site)

**Files:**
- Create: `functions/_lib/updates.ts`, `functions/api/update/index.ts`, `functions/api/update/[version]/[system].ts`
- Modify: `functions/_lib/releases.ts`, `README.md` (the list of addresses; the token paragraph)
- Test: `tests/unit/updates.test.ts`

**Interfaces:**
- Consumes: `assetRedirect(env, assetId, fetchImpl?)`, `ReleaseError`, `json(body, status)`.
- Produces: in `releases.ts`, `listReleases(env: Env, fetchImpl?: typeof fetch, nowMs?: number): Promise<GitHubRelease[]>`, cached for 5 minutes; `getReadyRelease` uses it and behaves as before. In `updates.ts`:

```ts
export type System = 'windows' | 'mac';
export interface UpdateFile { version: string; notes?: string; pub_date?: string; platforms: Record<string, { signature: string; url: string }> }
/** The release's file the updater installs, by its name: `-setup.exe`, or `.app.tar.gz` on a Mac. */
export function updateAsset(release: GitHubRelease, system: System): Installer | null;
/** The newest whole release's latest.json with addresses under `origin`; null when there is none. Throws ReleaseError. */
export function getUpdate(env: Env, origin: string, fetchImpl?: typeof fetch, nowMs?: number): Promise<UpdateFile | null>;
```

- [ ] **Step 1: Write the failing tests** in `tests/unit/updates.test.ts`, with a fake GitHub that serves the release list, `latest.json` (a 302, then the file) and the files (302). Fixture: 0.10.0's real `latest.json`, its signatures shortened.
  - `gives GitHub's file with our addresses`: status 200; `version`, `notes`, `pub_date` and every `signature` equal the fixture's; each `windows-*` address is `https://site.test/api/update/0.10.0/windows`, each `darwin-*` one `https://site.test/api/update/0.10.0/mac`.
  - `offers the release before while the newest is building`: newest has only `windows-x86_64` in its file → 0.10.0; newest has no `latest.json` → 0.10.0; drafts and pre-releases are passed over.
  - `needs windows-x86_64, darwin-x86_64 and darwin-aarch64`, each with a signature, and a file name that is the one `updateAsset` picks; the file's version must be the tag's.
  - `answers 503, never 200, when it can't`: list 500, list not JSON, network error, `latest.json` 404, `latest.json` an HTML page, no whole release. The body is `{ error: 'not-ready' }`; the token appears in no log.
  - `the token goes to api.github.com only`: the request to the signed address has no `Authorization`.
  - `/api/update/0.10.0/windows` → 302 to the signed address, `Cache-Control: no-store`; `/mac` likewise; `/linux`, `/9.9.9/windows` and `/x/windows` → 404; GitHub failing → 503.
- [ ] **Step 2: Run** `npx vitest run tests/unit/updates.test.ts`. Expected: FAIL, the modules don't exist.
- [ ] **Step 3: Implement.** `latest.json` is kept in memory by its asset id, which changes when the build writes it again. A release that isn't whole is passed over; an unreadable list or file throws. `request.url`'s origin is `origin`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: all pass, `releases.test.ts` and `api.test.ts` unchanged.
- [ ] **Step 5: Try it** in wrangler's local runtime with a fake GitHub address standing in, and check the three answers (200, 302, 503) with curl.
- [ ] **Step 6: Commit** "Hand on updates to the app".

### Task 2: The Report page fills itself in (map-maker-site)

**Files:**
- Modify: `src/report.ts`
- Test: `tests/e2e/report.spec.ts`

**Interfaces:**
- Produces: `/report/?version=0.10.1&system=Windows`, which Task 3 opens.

- [ ] **Step 1: Write the failing tests**
  - `the app's version and system are filled in`: open `/report/?version=0.10.1&system=Mac` → version box `0.10.1`, system `Mac`; send, press "Report something else" → both are still there; the sent form has both.
  - `anything else in the address is left out`: `?version=<b>1</b>&system=Amiga`, `?version=0.10.1.2.3`, and no query → both boxes empty.
- [ ] **Step 2: Run** `npx playwright test --trace off --reporter=line report`. Expected: the first FAILS, boxes empty.
- [ ] **Step 3: Implement** in `startReport`: version must match `/^\d{1,4}\.\d{1,4}\.\d{1,4}$/`, system must be in `SYSTEMS`. Set them as the fields' defaults (`defaultValue`, `defaultSelected`), so that `form.reset()` brings them back.
- [ ] **Step 4: Run** the whole site suite: `npm test`, `npm run typecheck`, `npx playwright test --trace off --reporter=line --workers=4`. Expected: all pass.
- [ ] **Step 5: Commit** "Fill in the app's version and system on the Report page" and push the branch.

### Task 3: The Help menu

**Files:**
- Create: `src/ui/webPages.ts`
- Modify: `src/platform/types.ts`, `src/platform/tauri.ts`, `src/platform/web.ts`, `src/ui/topBar.ts`, `src/ui/shell.ts`, `src/packs/packNet.ts` (`PACKS_URL` from `SITE`), `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `THIRD_PARTY_LICENSES.md`
- Test: `tests/unit/ui/webPages.test.ts`, `tests/unit/platform/tauri.test.ts`, `tests/e2e/help.spec.ts`

**Interfaces:**
- Produces:

```ts
export const SITE = 'https://map-maker-site.pages.dev/';
export type WebPage = 'guide' | 'changelog' | 'report';
export function pageUrl(page: WebPage, version: string, isMac: boolean): string;
/** Opens it in the GM's browser; says the address to type when that fails. */
export function openPage(platform: Pick<Platform, 'isMac' | 'openWeb'>, page: WebPage): Promise<void>;
// Platform
openWeb(url: string): Promise<void>;
```

- [ ] **Step 1: Write the failing tests**
  - Unit: `pageUrl('guide', …)` is `SITE + 'guide/'`, `'changelog'` is `SITE + 'changelog/'`, `pageUrl('report', '0.10.1', true)` is `SITE + 'report/?version=0.10.1&system=Mac'`, and with `false` `system=Windows`.
  - Unit: `TauriPlatform().openWeb(url)` calls the plugin with that address and rejects when it does.
  - Unit: in `capabilities/default.json`, `opener:allow-open-url` allows exactly `[{ "url": "https://map-maker-site.pages.dev/*" }]`, and no other `opener:` permission is there.
  - Browser: the menu buttons read File, Edit, View, Help; Help has "How to use Map Maker", "What's new", "Report something…" in this order; each opens its address in a new tab; when `openWeb` rejects, a dialog "Couldn't open your browser" shows `map-maker-site.pages.dev/report/`; File still has "Check for updates…".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Plugin versions: the newest 2.x of `@tauri-apps/plugin-opener` and `tauri-plugin-opener`. On the web, `openWeb` is `window.open(url, '_blank', 'noopener')`.
- [ ] **Step 4: Run** the tests, `npm run typecheck`, and `cargo check` in `src-tauri` (if this container lacks the system libraries, the "Build installers" run in Task 8 is the check; say so). Read the plugin's source to make sure that its pattern lets the query and the subpages through, and `https://map-maker-site.pages.dev.evil.test/` not.
- [ ] **Step 5: Commit** "feat: a Help menu with the guide, the change log and the Report page".

### Task 4: The app asks the website first

**Files:**
- Modify: `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs` (comment), `src/platform/tauri.ts` (comment), `docs/updates.md`
- Test: `tests/unit/updates/endpoints.test.ts`

- [ ] **Step 1: Write the failing test** `the website is asked first, GitHub second`: `plugins.updater.endpoints` in `tauri.conf.json` equals the two addresses in Global Constraints, and `pubkey` is unchanged (compare with the string in 0.10.0).
- [ ] **Step 2: Run it.** Expected: FAIL, one address.
- [ ] **Step 3: Change the file**, and bring `docs/updates.md` up to date: where the app asks, what a whole release is, that 0.2.2 to 0.10.0 know only GitHub, and what to check before the repository goes private (the website's token is valid and covers it; most GMs have 0.10.1 or later).
- [ ] **Step 4: Run it.** Expected: PASS. **Commit** "feat: updates come through the website, with GitHub behind it".

### Task 5: A room being dragged out can't lose a wall to a key

**Files:**
- Modify: `src/editor/tools/roomTool.ts` (`onKey`)
- Test: `tests/unit/editor/roomTool.test.ts`, `tests/e2e/rooms.spec.ts`

- [ ] **Step 1: Write the failing tests**
  - Unit, for `r`, `shift+r`, `f` and `Delete`: a room 2,2 to 5,7; its east wall picked; a second room dragged out against it, the key pressed through `keyOnMap` before the button is let go. The east wall is where it was, the second room is made, every edge in `roomEdges(doc)` has a wall, one undo step was added.
  - Unit: with the drag ended, `r` turns the picked wall as before. Escape during the drag still drops the box.
  - Browser: the same with the mouse and R, comparing the number of walls.
- [ ] **Step 2: Run** `npx vitest run tests/unit/editor/roomTool.test.ts`. Expected: FAIL, six edges `v6,2` to `v6,7` without a wall.
- [ ] **Step 3: Implement:** while `this.box` is set, `onKey` takes every action in `TOOL_ACTIONS` and does nothing with it.
- [ ] **Step 4: Run** the unit tests, then `rooms`, `roomSide` and `turn` in the browser. Expected: PASS. Then the random actions (scratchpad `fz2.sh`, map `inn`, seeds from 5073, 30 s) on a copy of this code. Expected: no "room edge without wall".
- [ ] **Step 5: Commit** "fix: a key pressed while a room is dragged out no longer turns or deletes a picked wall".

### Task 6: A corrected art size holds at once

**Files:**
- Create: `src/ui/artFolderText.ts`
- Modify: `src/assets/library.ts`, `src/ui/libraryPanel.ts`
- Test: `tests/unit/assets/library.test.ts`, `tests/unit/ui/artFolderText.test.ts`, `tests/e2e/library.spec.ts`

**Interfaces:**
- Produces: `importFolder(...): Promise<{ added: number; skipped: number; changed: number; resized: number }>` (`changed`: known images whose kind or size is another now; `resized`: those of them with another pixels per square); `folderText(r, pxPerSquare: number): string`.

- [ ] **Step 1: Write the failing tests**
  - Library: a folder added at 256, then at 512 → `{ added: 0, skipped: 0, changed: 1, resized: 1 }`, `get(id).pxPerSquare` is 512 at once, `onSwap` hears the id, `onChange` is called; the same number again → `changed: 0` and no swap; as `ground` instead of `object` → listed under `ground` only.
  - Library, both orders: a project's picture with 256 added before the folder with 512, and after it → 512. Without a folder the project's number stands. Pack and starter art are never touched.
  - Library: after `reloadRemembered()` on a new library, the number is the one shown before.
  - Text: `Added 3 images.`; `Added 1 image, skipped 2 files that could not be used (not an image, unreadable, or larger than 8192 px).`; `Changed 40 images to 300 pixels per square. Pieces on your maps change size too.`; both parts when both happened; changed without another size: `Changed 40 images.`
  - Browser: an object from a folder on the map; the folder added again at twice the number → it is drawn at half the size at once, also a ground texture and a path with it; Undo after that undoes the last map change and nothing else.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The library remembers which ids came from a folder; `put` keeps such a picture's facts when a project or a room brings its own.
- [ ] **Step 4: Run** the unit tests, then `library`, `packs`, `projects` and `savedRooms` in the browser. Expected: PASS.
- [ ] **Step 5: Commit** "fix: a corrected number of pixels per square holds at once, and in every project".

### Task 7: Messages that say what is wrong

**Files:**
- Modify: `src/packs/packNet.ts`, `src/ui/updateNotice.ts`, `src/ui/savedTab.ts`, `src/ui/shell.ts`, `src/ui/saveRoom.ts`, `src-tauri/src/safe_write.rs`, `src-tauri/src/lib.rs`
- Test: `tests/unit/packs/packNet.test.ts`, `tests/unit/packs/artPacks.test.ts`, `tests/e2e/packsWindow.spec.ts`, `tests/e2e/updates.spec.ts`, `tests/e2e/savedTab.spec.ts`, `tests/e2e/savedRooms.spec.ts`, the tests in `safe_write.rs`

**Interfaces:**
- Produces: `NetProblem` gains `'down'`; in `safe_write.rs`, `pub fn own_message(e: &io::Error) -> String` for the app's own files, used by `save_app_data`, `list_app_data` and `delete_app_data`.

- [ ] **Step 1: Write the failing tests**
  - `fetchList` and `fetchPack` with status 500 or 404 → `'down'`: "The website has a problem right now. Try again later." Nothing answering → `'offline'`: "Map Maker can't reach the website. Check your internet connection, or try again later."
  - "Check for updates…" failing: "Couldn't reach the update service. Check your internet connection, or try again later."
  - Rust: `own_message` never says "save": in use → "Another program is using this file. Close it there and try again."; full disk → "The disk is full. Make some room and try again."; not allowed, read-only and the rest each a sentence of that kind; the system's words follow in brackets; our own words stay as they are.
  - Rooms, each with the reason after it: "The room was not saved. Your map is as it was."; "The room still has its old name."; "The room is still in your Library."
- [ ] **Step 2: Run** them (`rustc --edition 2024 --test src-tauri/src/safe_write.rs -o <scratchpad>/swt && <scratchpad>/swt` for Rust). Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them again. Expected: PASS.
- [ ] **Step 5: Commit** "fix: messages name what is really wrong".

### Task 8: Final check and release

**Files:**
- Modify (app): version 0.10.1 in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`; `README.md`
- Modify (site, branch `changelog-0.10.1` from `updates-through-site`): `content/changelog/0.10.1.md`, `content/guide.md` and `content/testing.md` (the Help menu)

- [ ] **Step 1:** Raise the version. Run the whole suites: app `npm run typecheck`, `npm test`, `npm run build`, all browser tests, then the speed tests alone; site all three. Expected: all pass.
- [ ] **Step 2:** Run "Build installers" on the branch. Expected: both installers and signed update files.
- [ ] **Step 3:** The whole-branch review of both branches, with Review Focus. Fix Critical and Important findings, each with a test that failed first; run the suites again.
- [ ] **Step 4:** Push all branches; GitHub's checks green on each.
- [ ] **Step 5:** Ask the user for one yes to: merge `updates-through-site` into the site's main; then `ready-for-guests` into the app's main; `changelog-0.10.1` after the release is out.
- [ ] **Step 6: After the site's merge, before the app's:** compare the live `/api/update` with GitHub's `latest.json` (same version, notes, signatures); download both files through it, compare their SHA-256 with GitHub's and check their signatures with the app's public key; `/api/version`, both downloads and `/packs/packs.json` still answer.
- [ ] **Step 7:** Merge the app, wait for main's own checks, then give the user the release description together with "publish now". Afterwards: installers attached, `/api/update` says 0.10.1, the change log live, the Discord note.
