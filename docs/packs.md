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
| `private-packs/<id>/` | a pack whose art isn't for everyone (see below); not in git here |
| `packs/out/` | what the builder makes; not in git |

In the zip: `pack.json`, `art/<piece>.webp` (more versions are `-2`, `-3`…), `maps/<id>/` and `rooms/<id>/` with the
same files as a map in a project, a picture `<id>.webp` beside each, and `cover.webp`.

A map can have more floors: `others()` in its source, like a template's. In `pack.json` it then has
`floors: { above, below }`, how many of each, and their maps are in `floors/<map>/1/`, `2/`… going up and `-1/`, `-2/`…
going down. Apps before 0.14.0 don't know of them, so such a pack needs `0.14.0`. A floor called after its map keeps the
rest of its name: "The Drowned Sun, tomb" becomes "Lost Temple, tomb" when the GM calls the map "Lost Temple".

On a map, a piece is `pack:<pack>:<piece>`. A project keeps a copy of the pack pictures it uses, so it opens on a
computer without the pack.

## Making a pack

1. `npm run pack -- <id>` puts the zip together, and says which map, room or cover pictures are still missing.
2. Those pictures are made by the app itself; run this after every change to the art, a map or a room:

   ```
   npx vite build --mode test
   npx vite preview --mode test &
   npx tsx tools/packs/pictures.mjs haunted-valley castle-nightfall 11.3,5.2,17.4
   ```

   The last part is the cover: which part of which map, as left edge, upper edge and width in squares.
   Haunted Valley's is the one above; Swallowed Temples' is `drowned-sun 9.1,4.7,22`, Wolfwinter's `stillfjord 19.5,10.6,20.4`. With `--full <dir>` it also saves
   every map, floor and room at 70 pixels a square, for looking at closely.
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

A pack that needs a new version of the app goes up right **after** that version is published: before that, the app would
tell people to get a version that isn't there yet. Leave the previous version's zip there for a week: someone may be
downloading it.

This repository is public. The pictures of a pack that isn't meant for everyone must never be put in it, not even on a
branch.

## A private pack

Its art, prompts, maps and rooms are in the private repository `map-maker-art`, checked out inside this one:

```
git clone https://github.com/ariffrahimin/map-maker-art private-packs
```

Git ignores that folder here. Each pack is a folder of it, named like the pack:

| | |
| --- | --- |
| `pieces.ts` | what each piece is asked for as: the default export, a `Piece[]`; it may import nothing that needs Vite |
| `pack.ts` | the pack: the default export, a `PackSource` as in `tools/packs/sources.ts` |
| `pictures/` | what `packs/<id>/` is for a public pack |
| `raw/` | what the painter sent, before it was cut out |
| `*.test.ts` | its own tests, which `npm test` runs too |

The builder, the painting tool and the tests find it there by themselves. Without the checkout everything else still
works, as it does on GitHub, where the tests of private packs are left out.
