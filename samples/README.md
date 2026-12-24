# Roll20 import test

`roll20-test.uvtt` and `roll20-test.dd2vtt` are the same small test map (10 × 8 squares, 70 px per square). They hold:

- a light floor with faint grid lines, and a **dark square in the top-left corner**
- one rectangular room drawn as dark bands, which is where the walls should be
- a **door** (brown band) in the middle of the bottom wall
- a **window** (light-blue band) in the middle of the top wall
- a **light** (yellow dot) in the centre of the room

Regenerate them with `npm run sample:uvtt`.

## How to test (Free Roll20 account)

1. Download `roll20-test.uvtt` from this folder. On GitHub, open the file and use the download button.
2. Go to roll20.net, sign in, and create a new game (or open an empty test game). Launch it.
3. In the game, open the **Page Menu**, the page toolbar at the top of the screen. Look for an option to upload a **UVTT** or **Universal VTT** file, and choose `roll20-test.uvtt`.
   - If the upload is refused, try `roll20-test.dd2vtt` instead.
   - If you can't find any UVTT option, take a screenshot of the Page Menu.
4. Check each of these:
   1. **Upload accepted?** (yes / no, with any error message)
   2. **Grid alignment:** does the dark top-left square fill exactly one Roll20 grid square, and do the faint lines match Roll20's grid?
   3. **Walls:** switch to the Dynamic Lighting layer. Are there wall lines on top of the dark bands?
   4. **Door:** is there a door on the brown band (bottom wall)? Can you open it?
   5. **Window:** is there a window on the light-blue band (top wall), or did it come in as a door or a wall?
   6. **Light:** is there a light source at the yellow dot? Drop a token in the room with vision and see whether the room lights up.
5. Report the six answers (screenshots help).

## Second test: a file exported by the app

`app-export.uvtt` was exported by the app itself. It's a 12 × 10 map with a stone room, a door (bottom), a window (top), a table, a chest, a tree and one light over the table. Upload it the same way and check the same six things. Walls are drawn in the image and also come in as Dynamic Lighting walls, so the two should sit exactly on top of each other.

Regenerate it with the test build running (`npx vite build --mode test && npx vite preview --mode test`), then run `node tools/make-app-export.mjs`.

## Results

2026-12-24: the owner reports that a map from Map Maker was loaded into Roll20 and everything lined up perfectly.
Not written down: the app's version, the kind of Roll20 account, and how doors, windows and lights came in one by one.
