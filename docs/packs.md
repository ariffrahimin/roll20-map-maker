# Art packs

An art pack is one zip file with pieces, finished maps and rooms. It isn't part of the app: people download it from
the website in **Library › Art packs…**, and the app keeps it on their computer.

## What is where

| | |
| --- | --- |
| `packs/<id>/` | the pack's pictures: `<piece>.webp`, or `<piece>-1.webp`, `-2`… for a piece with versions; `maps/`, `rooms/` and `cover.webp` |
| `tools/art/packs/` | what each piece is asked for as, what it is called and does on a map, and the pack's maps and rooms |
| `tools/packs/sources.ts` | the packs there are: name, version, the oldest app that can read it, and its few words |
| `src/packs/packFile.ts` | the format: what the app reads, and what it refuses |
| `packs/out/` | what the builder makes; not in git |

In the zip: `pack.json`, `art/<piece>.webp` (more versions are `-2`, `-3`…), `maps/<id>/` and `rooms/<id>/` with the
same files as a map in a project, a picture `<id>.webp` beside each, and `cover.webp`.

On a map, a piece is `pack:<pack>:<piece>`. A project keeps a copy of the pack pictures it uses, so it opens on a
computer without the pack.

## Making a pack

1. `npm run pack -- <id>` puts the zip together, and says which map, room or cover pictures are still missing.
2. Those pictures are made by the app itself; run this after every change to the art, a map or a room:

   ```
   npx vite build --mode test
   npx vite preview --mode test &
   node tools/packs/pictures.mjs haunted-valley castle-nightfall 11.3,5.2,17.4
   ```

   The last part is the cover: which part of which map, as left edge, upper edge and width in squares.
3. `npm run pack -- <id>` again. `packs/out/` now has `<id>-<version>.zip`, `<id>-<version>.webp` (the cover) and
   `packs.json` with its size and checksum.

`npm run pack -- --small` makes the small pack the tests use, `tests/fixtures/small-pack.zip`.

## A new version

- Raise `version` in `tools/packs/sources.ts`. The app offers an update when the website's number is higher.
- **Keep every piece's name and size.** Maps point at pieces by name; a piece that is gone shows as missing art, and one
  of another size moves what is on people's maps. New pieces can be added freely.
- Raise `needs` only when the pack uses something older apps can't read. They then say which version is needed.

## Onto the website

The website hands the packs out from a private R2 bucket at Cloudflare, `map-maker-packs`; its own repository doesn't
hold them. Upload the three files from `packs/out/` there: the zip and its picture first, `packs.json` last, because
the app offers a pack as soon as the list names it. `packs.json` lists the packs that were built together, so name them
all: `npm run pack -- haunted-valley another-pack`. Then run `node tools/check-packs.mjs` in the site's repository.

Do this **before** publishing an app release that needs the pack. Leave the previous version's zip there for a week:
someone may be downloading it.

This repository is public. The pictures of a pack that isn't meant for everyone must never be put in it, not even on a
branch.
