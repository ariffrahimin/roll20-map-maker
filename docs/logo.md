# The logo

A round tower seen from above, like the maps people make: its open door makes it a **C**, with a light inside.

| Where | File |
|---|---|
| Beside the name in the app | `src/ui/logo.ts` (battlements, no joints between the stones) |
| Browser tab | `src/favicon.svg` (a plain wall, so that it holds at 16 pixels) |
| App icon on Windows and Linux | `src-tauri/icons/logo-windows.svg` |
| App icon on the Mac | `src-tauri/icons/logo-mac.svg` (the same in the margin that Mac icons have) |

`npx tauri icon <file>.svg -o <a folder outside the project>` makes the pictures. `icon.icns` comes from the Mac drawing, the
rest from the other. Up to 48 pixels, `32x32.png`, `Square44x44Logo.png` and the small pictures in `icon.ico` use the simpler
walls of `logo.ts` and `favicon.svg` instead, which stay clear at that size.

The website has its own copies: `tools/site/layout.mjs`, `public/favicon.svg` and `public/apple-touch-icon.png`.
