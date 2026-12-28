# 0.10.1 "Ready for guests": design

Anyone can download Map Maker now, also people outside the Discord. This small update gives them a way to be heard,
keeps updates coming when the GitHub repository goes private, and puts right the faults a newcomer would meet.

**Goals:** a report is two clicks away; updates don't depend on a public repository; the known faults below are gone.

**Not in it:** new art, making the repositories private, a report form inside the app, an account of any kind.

**It would have failed if** an installed app stopped finding updates, or the app sent anything about the GM on its own.

## 1. A Help menu

A fourth menu after View:

- **How to use Map Maker**: the website's guide.
- **What's new**: the website's change log.
- **Report something…**: the website's Report page, with the app's version and the system (Windows or Mac) filled in.

They open in the GM's own browser. Only the version and the system go along, in the address, and the GM sees both in the
form and can change them before anything is sent. "Check for updates…" stays in File, where the guide says it is.

If the browser can't be opened, a message shows the address to type.

The app gets Tauri's `opener` plugin, allowed to open addresses under `https://map-maker-site.pages.dev/` and nothing
else. The Report page fills its version and system boxes from `?version=` and `?system=`, takes only a system it knows and
a version that looks like one, and works as before without them.

## 2. Updates through the website

**Today** the app asks GitHub's newest release directly. With a private repository, that answers "not found" to everyone.

**From 0.10.1** the app asks `https://map-maker-site.pages.dev/api/update` first, and GitHub second. The updater tries its
addresses in order and goes on to the next when one fails, so a fault on the website stops nobody while the repository is
public.

- `/api/update` reads `latest.json` from the newest release through the token the website already has, and gives it on with
  the download addresses changed to `/api/update/<version>/<windows|mac>`. Signatures and notes stay as they are.
- `/api/update/<version>/<windows|mac>` sends the app on to GitHub's file, as the website's own downloads do. The file
  itself doesn't pass through Cloudflare.
- A release counts only when its `latest.json` has both Windows and Mac. While one is still building, the release before it
  is offered.
- When GitHub can't be read, the answer is 503, never a page that looks like a success: the updater would stop there
  instead of trying the second address.

The signature check doesn't change: the app installs only what was signed with our key, whoever hands it over.

**Order:** the website's part goes live, and is checked against 0.10.0's real files, before 0.10.1 is published.

**Who is left behind:** 0.2.2 to 0.10.0 know only GitHub. They get 0.10.1 from there as usual. Whoever hasn't updated by the
time the repository goes private has to download once by hand.

**Before going private, later:** the website's GitHub token must still be valid and cover the private repository. From then
on, downloads and updates both hang on it.

## 3. Faults

| What happens today | What will happen |
|---|---|
| A wall is picked, a room is being dragged out, and R or Delete is pressed: the picked wall turns or goes, and the new room has a gap where it stood. | While a room is being dragged out, keys for picked things do nothing. |
| An art folder is added again with another "Pixels per square": the app says "Added 0 images", nothing changes, and after a restart the art has another size. | The new number holds at once, for the Library and the open map, and the message says how many images changed. |
| The website has a fault, and the Art packs window says to check the internet connection. | It says that the website has a problem and to try again later. The connection is named only when nothing answered. |
| "Check for updates…" fails, and only the connection is blamed. | It says that the update service couldn't be reached: check the connection, or try again later. |
| Saving, renaming or deleting a room in the Library fails, and the message is the system's own error text. | A plain sentence says what didn't happen and that the room is as it was; the system's words follow. |

An open side that a GM made on purpose stays open when a room is drawn against it, as decided for rooms on 2026-12-13.

**Own art:** the number belongs to the art, not to a map. After a correction, pieces already on maps change size too, also
in projects opened later: the folder on this computer wins over what a project file carries. Keeping old maps as they look
was considered, but a ground texture has no size of its own to make up for it. The message says "Pieces on your maps change
size too".

## Approaches considered

**Updates**

1. *The website hands on GitHub's files* (chosen): no new storage, no extra step at a release, and it works for a private
   repository. It depends on the token.
2. *Copying the installers to Cloudflare at each release*: free of GitHub, but one more step that can be forgotten or fail,
   and a second key to keep.
3. *A separate public repository only for releases*: the simplest for the app, but one more repository to look after, and
   its releases would still show on GitHub.

**Reports**

1. *Opening the website's page* (chosen): one form to keep, and the screenshot upload is there already.
2. *A form inside the app*: works without leaving the map, but doubles the form, its checks and its words.

## Checks

- Unit: the update answer (addresses changed, both systems needed, 503 on every failure), the Report page's filling-in with
  good and bad values, each fault above, first seen failing.
- Browser: the Help menu, the room drag with R and with Delete, the messages.
- Live, before publishing: `/api/update` compared with GitHub's own `latest.json`, both files downloaded through it and
  their signatures checked with our public key.
- Only an installed app can show: the browser opening from Help on Windows and Mac, and the update after 0.10.1 arriving
  through the website.

## Left to the builder

Names, the split into files, and exact words that aren't quoted here.
