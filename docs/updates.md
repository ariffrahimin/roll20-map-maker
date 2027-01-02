# Updates

From version 0.2.2, Map Maker updates itself on Windows and Mac. Nobody has to download or reinstall
anything after the first install. The editor in the browser has nothing to do with any of this: the website puts a new
version of it online, and open windows offer to reload.

## What the GM sees

- When the app starts it asks the website, quietly, whether a newer version is out. If there is one, a small
  notice at the bottom says **Map Maker X.Y.Z is ready.** with **What's new**, **Later** and
  **Update and restart**. If the check fails (no internet), nothing is shown.
- **File → Check for updates…** asks on demand and says either that an update is ready, that this is
  the latest version, or that it couldn't check.
- **Update and restart** with unsaved changes asks first: **Save and update**, **Update without
  saving** or **Cancel**. Cancelling (or cancelling the save) leaves everything as it was. The GM can work on
  during the download; what changes meanwhile is asked about too, before the install. After a Cancel there the
  notice stays, and the next try doesn't download again.
- On Windows the installer runs with a small progress window and no questions, then the app reopens.
  On a Mac the app is replaced and reopens; what the GM changed during the install is asked about first, and after
  a Cancel the new version starts the next time Map Maker is opened.
- Map Maker opens only once, but the restarted app isn't taken for a second copy: the old one lets go of its claim
  (a named lock on Windows, a socket file on a Mac) in Tauri's clean-up, which runs before the installer starts on
  Windows and before the app reopens on a Mac.
- If the download or install fails, the app says why, keeps the map open as it was, and the notice
  stays so the GM can try again later. One exception, on Windows: when the installer itself can't start, the
  updater has already hidden the window. The app runs on unseen with its message, and the GM has to start Map Maker
  again. Work saved before the update is in its file.

## How a release feeds it

1. Bump the version (`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`) and merge to `main`.
2. Publish a GitHub release with a new tag (`vX.Y.Z`). Its description is what **What's new** shows,
   so write it for GMs, in plain sentences: the app shows the text as typed, without formatting.
   Write it before publishing, because the build copies it then and later edits don't reach the app.
   It must be a normal release: drafts and pre-releases are not offered.
3. The **Build installers** workflow builds the installers, signs the update bundles with the
   updater key, and attaches them to the release together with `latest.json`.
4. Running apps read `latest.json`, see below. They offer the update only if that version is newer than their own, and
   install it only if the bundle's signature matches the public key built into the app (`plugins.updater.pubkey` in
   `tauri.conf.json`), whoever handed it over.

## Where the app asks

The addresses are in `plugins.updater.endpoints` in `tauri.conf.json`. The app tries them in order and goes on to the next
when one can't be reached or answers with an error status.

1. `https://cartogrim.com/api/update`, in versions after 0.15.0. The website reads `latest.json` from GitHub with its own
   token and puts its own download addresses in, which lead on to GitHub's files. It offers a release only once Windows and
   Mac are both in `latest.json`; until then it offers the one before.
2. `https://map-maker-site.pages.dev/api/update`, from 0.10.1 on: the same website at its older address, which has to go on
   working. Versions up to 0.15.0 also get their art packs there.
3. `https://github.com/ariffrahimin/roll20-map-maker/releases/latest/download/latest.json`. Versions 0.2.2 to 0.10.0 know
   only this one.

**Before this repository goes private:** the last address then answers nobody, so

- whoever still has 0.10.0 or older has to download the app once by hand: wait until most have 0.10.1 or later;
- the website's GitHub token must be valid and cover this repository, because downloads and updates both hang on it (see the
  website's README).

The Windows build is the NSIS setup `.exe` only; the `.msi` was dropped so there is one installer to update.

## The two secrets

The workflow signs the update bundles with a private key kept only as repository secrets
(Settings → Secrets and variables → Actions):

- `TAURI_SIGNING_PRIVATE_KEY`: the private key.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.

They are not in this repository. Keep a copy of both somewhere safe, such as a password manager.
Without them the build fails, because `createUpdaterArtifacts` needs a key to sign with.

## If the key is lost

Apps already installed only trust the old public key, so they can't update to a build signed with a
new one. Make a new pair (`npx tauri signer generate`), put the new public key in `tauri.conf.json`,
save the new secrets, and release. Every tester then has to download and install that version once
by hand; from then on updates work again.

This is not code signing: Windows SmartScreen and macOS Gatekeeper still warn on the first install.
