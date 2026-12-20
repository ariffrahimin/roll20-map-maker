# In-app updates: design

Date: 2026-12-20. Status: approved by the owner in conversation ("approved", after the design below was proposed; the owner chose
"ask first" by approving the proposal that asks).

## Intent

Testers install Map Maker from the tester page and, today, must download and reinstall every new version. The owner wants them to
update from inside the app, without reinstalling, with Windows the priority. The point is that GMs stay on the latest build, so the
feedback in Discord is about the current version. The owner will hold the v0.2.2 release until this is on main, so 0.2.2 is the
testers' last manual install.

## Goals

- On start, the app checks quietly for a newer version. If there is one, a notice appears at the bottom of the window:
  *"Map Maker 0.2.3 is ready. What's new · Update and restart · Later"*. No internet, or the check fails: nothing is shown.
- **Update and restart**: if the open project has unsaved changes, first ask *Save and update* / *Update without saving* / *Cancel*.
  Then a progress bar while it downloads; it installs over the old version and reopens. Maps, projects, autosave and settings are
  untouched.
- **Later** hides the notice until the next start.
- **What's new** shows the release's text (the notes the owner writes on the GitHub release).
- The File menu gains **Check for updates…** (there is no Help menu), which also says when the app is up to date, and shows the
  app's version.
- Windows and Mac both get it. On Windows it updates without admin rights and without the setup wizard (progress bar only).
- The owner keeps publishing releases as now (from the phone's browser); the release build does the rest.
- The tester guide on the website drops "No automatic updates" from Known limits and says how updating works.

## Non-goals

- Updating without asking, background downloads, or update channels (beta/stable).
- Updating the browser (web) build; it never shows the notice.
- Paid Windows code signing (the first manual install still shows "Windows protected your PC").
- Linux.

## Anti-goals (failure even if it works)

- An update that loses unsaved work, or restarts without asking.
- An app that installs a file not signed with the project's updater key.
- A notice that nags (more than once per start) or an error dialog when the check simply can't reach the internet.
- Testers needing admin rights or a setup wizard to update on Windows.
- The private signing key in the repo, in chat, or in any log.

## Approaches

1. **Tauri's official updater plugin, fed by the GitHub release (chosen).** `tauri-plugin-updater` checks a `latest.json` that
   `tauri-action` builds and attaches to each release, verifies the download against a public key built into the app, and runs the
   NSIS installer in passive mode on Windows (replaces the `.app` on Mac). The repo is public, so release files are reachable without
   the tester page. Least code, maintained upstream.
2. **The same plugin, fed through the tester site** (a Cloudflare function serving `latest.json` and redirecting downloads). Keeps
   updates behind the site, but adds moving parts for no gain while the repo is public.
3. **Our own "a new version is out, download it" link.** Still a manual reinstall; doesn't meet the goal.

## Decided

- Plugin: `tauri-plugin-updater` (+ `tauri-plugin-process` for the restart). Endpoint:
  `https://github.com/ariffrahimin/roll20-map-maker/releases/latest/download/latest.json`.
- Windows updates use the NSIS setup `.exe` (per-user install, no admin) in passive mode. The `.msi` is no longer built: the tester
  page has only ever offered the `.exe`, and an MSI install could not update without admin rights.
- Signing: an updater key pair (Tauri's own, free; not Windows code signing). The public key goes in `tauri.conf.json`. The private
  key and its password become two repository secrets, `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, which
  the owner adds in GitHub's settings (this session can't). The key is made in the cloud session and handed to the owner as a file
  in the session's scratchpad (never committed, never shown in chat), and deleted once the owner has saved it.
- The app talks to the updater through the `Platform` layer (desktop: the plugin; web: never an update), so the notice, the
  unsaved-changes question and the error handling are testable without Tauri.

## Left to the builder

- The notice's exact look, in the current light and dark styles, and the progress display.
- What the error says if a download or install fails (plainly, with "try again later"; never loses work).
- Where the app version is shown (File menu item text or the check's result dialog).
- Tests: unit tests for the update flow with a fake updater; an e2e test in the test build with a fake update.

## Verifying it for real

The automated tests can't do a real update. The first real check needs two releases: the owner publishes v0.2.2 (the first with the
updater), installs it on a Windows PC, then publishes a small v0.2.3 and confirms the notice appears and the update installs
without admin rights or the "Windows protected your PC" warning. That warning not appearing on update is expected (the file isn't
downloaded by a browser) but not yet seen on a real machine.
