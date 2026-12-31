# Starter art script

Dev-only. Generates the painted starter set with Google Gemini (`gemini-3-pro-image`), cleans it, and writes a contact sheet and manifest. The shipped images live in `src/assets/starter/`; this script only produces candidates in `tools/art/out/` (gitignored). An art pack's finished pictures and its `manifest.json` are copied from `out/packs/<id>/` to `packs/<id>/`, outside `src/`, so the app doesn't carry them.

## Spending limit

Every generation call costs money. At most **413** calls in total are allowed (the 303 used up to 0.13.0, and 110 more the owner agreed to on 2026-12-31, all for the Swallowed Temples pack), counted in `tools/art/.calls.log` (gitignored; one line per call, written before the request) and in `private-packs/requests.log` of the private art repository; the longer one counts. The script paints nothing when `private-packs/requests.log` isn't there (see "A private pack" in `docs/packs.md`), refuses to start a run that would pass 413 and stops mid-run at 413. Commit and push `private-packs` after each run: until then only this computer has the pictures and the count. `--allow-over` lifts the limit; use it only with the owner's approval. Cleaning (`--clean-only`), `--dry-run` and `--check` make no generation calls.

## Running

```
npm run art -- [flags]
```

| Flag | Effect |
| --- | --- |
| *(none)* | For every piece and version with no cleaned file in `out/`: if its raw file exists it is re-cleaned from `out/raw/` with no call (so a clean-up failure never costs a second call); otherwise it is generated and cleaned. Then rebuilds `sheet.png` and `manifest.json`. |
| `--only a,b-2` | Regenerates the named pieces, overwriting existing output. `tree` is all versions of tree; `tree-2` is version 2 only. Everything else is left alone. |
| `--clean-only` | Rebuilds cleaned images, sheet and manifest from `out/raw/` with zero calls. Combine with `--only` to redo some pieces. Use it after changing `clean.ts`. |
| `--dry-run` | Prints what would be generated and how many calls are used, then exits. |
| `--prompts a,b` | Prints the exact prompt and aspect ratio of each named piece as JSON, for painting it in another service. No calls. |
| `--pack <id>` | Works on an art pack (`packs/`) instead of the starter art, in `out/packs/<id>/`. Combine with the other flags. |
| `--jobs <n>` | Paints up to n pictures side by side (1 to 6, default 1). |
| `--check` | GETs the model list to test network and key. Not a generation call. |
| `--allow-over` | Allow passing 413 calls (owner approval only). |

A piece whose cleaned image fails its checks is not written (and any older cleaned file for it is removed); its raw file is kept in `out/raw/`, the failure is reported at the end and the exit code is 1. After an API error the run stops making calls.

## Pieces painted in OpenArt

The furniture and the outdoor pieces (`service: 'openart'` in `pieces.ts`) are painted with the same model through OpenArt, so this script never generates them. Get the prompt with `--prompts`, paint it with Nano Banana Pro at the printed resolution and aspect ratio, prompt enhancement off, and save the picture as `out/raw/<name>.png` (or `.jpg`, `.webp`). Then run `--clean-only --only <name>`.

## Network and key

The key is read from `GEMINI_API_KEY` and sent as `x-goog-api-key` only if set; it is never logged or written. In cloud sessions a proxy injects it, so leave the variable unset. Requests go through `HTTPS_PROXY` / `NO_PROXY` using undici's `EnvHttpProxyAgent` (Node's built-in fetch ignores them).

## Output

- `out/raw/<name>.png` - what Gemini returned, kept so cleaning can be re-run.
- `out/<name>.webp`, or `out/<name>-N.webp` for multi-version props - cleaned images: textures opaque 1536 x 1536 and seamless; props with alpha at footprint x 256 px (building pieces x 128 px), no shadow, clear border (door frame touches left and right). Roof textures (`roof-*`) are cleaned like ground textures; their rows run across the image.
- `out/sheet.png` - at most 4096 px on the long side: each texture tiled 3 x 3, each prop version on grass with the app shadow, a sample map, with labels.
- `out/manifest.json` - `{ "entries": [{ file, id, version, width, height, source: "generated", model, prompt, service?, key? }] }`, built from the files present.

## Cleaning (`clean.ts`)

- Textures: downscaled from 2K to 1536, lighting and colour evened out (8 x 8 block gain per channel, interpolated), made seamless one axis at a time (the border is replaced by a copy shifted by about half a tile, joined to the original along the cheapest cut with a short feather, so nothing is double-exposed), then evened out again, and saved as WebP at quality 98. Rejected if the saved file's seam score (edge difference vs interior difference) exceeds 1.5 or its patch score exceeds 0.12; at lower quality WebP smooths the interior detail but not the seam.
- Props: background keyed out (magenta, or green for props with purple or pink) against the shade actually painted (the border's median colour, which must be within 100 of the key colour; a darker shade of it is first lifted to the key colour), colour spill removed, trimmed, scaled and centred on footprint x 256 px. Rejected if the background was not a flat key colour or key-coloured pixels survive.

Aspect ratios: 1:1 for square footprints, 16:9 for wide ones, 9:16 for tall ones. Building pieces are cleaned at 128 px per square (`Piece.pxPerSquare`) to keep the set small.
