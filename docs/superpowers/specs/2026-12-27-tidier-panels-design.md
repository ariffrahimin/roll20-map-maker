# Tidier panels (0.8.1): design

Date: 2026-12-27. Status: waiting for the owner's approval. The owner agreed to the outline and chose that **Layers stay on
top** of the right panel.

## Intent

0.8.0 made the work on the map easier. The panels beside it still get in the way: what a GM picks is pushed out of sight,
the Library finds only exact names, and messages are small and gone too soon.

Success, on a laptop window of 1366 × 768 with normal text: pick a barrel in The Crossing Inn, and all its settings show
without scrolling. Type "fire" in the Library, and the brazier, the hearth and the campfire are there. Draw a room of 6 × 4
from corner to corner, and it is 6 × 4.

Not a goal: new tools, new art, a new look. The map file doesn't change.

![The right panel in 0.8.0 and a mock-up of 0.8.1](img/2026-12-27-right-panel.webp)

## What the GM gets

### 1. Boxes as big as they are drawn

Measured in 0.8.0: a box dragged from one grid corner to another is always one square too large in both directions.

- An end of the box within a quarter of a square of a grid line counts as on that line. Further in, it takes the square under
  the pointer, as today. Beside another room's wall the reach stays 0.4, as in 0.8.0.
- With both ends on the same line, the box is one square wide, on the side where the drag ends. This is today's rule at walls.
- The same goes for Alt-drag, which erases rooms, and for the Rectangle in Paint. They have the same fault.
- The outline and the size by the pointer show the result before letting go, as today.

### 2. The right panel

Layers stay on top. Below them:

| | Shown |
|---|---|
| Select, nothing picked | a short help, then Map |
| Select, something picked | its settings, and one line with its keys at the end |
| Object in the hand | its name, how to place it, turn and mirror; as today |
| Another tool, nothing picked | the tool's settings, then Map |
| Another tool, something picked | the tool's settings, then the picked thing's. For Scatter, Paths and Lights a picked thing of their own kind takes the place of the tool's settings |

- **Map** holds the name, the size and "Borders between textures", which is a setting of the whole map. It moves there from Paint.
- **Several things that differ** say so: a number box is empty with "Mixed" in it, a list shows "Mixed", a row of buttons has
  none lit, a slider's number reads "Mixed". Choosing a value gives it to all, as one undo step. Leaving a "Mixed" box
  empty changes nothing.
- **Order:** Bring forward, Send back, To front and To back are all there. Today two are only keys and two are only buttons.
- Buttons with a key show it in their tip, Delete too.
- Number boxes and the map's name keep the cursor after a change made with the keyboard.

### 3. Layers

- **Picking something doesn't open its layer's list.** When the GM has it open, it scrolls to what is picked.
- **The list runs from top to bottom like the layers:** objects with the topmost first, then scatter areas, then roads and rivers.
- **Shift-click** in the list adds or takes away, as on the map. Dragging one of several picked things takes them all to the
  other layer, as one undo step.
- **The line shows where a dragged layer lands:** below the row when dragging down, above it when dragging up. For things
  dropped on a layer the whole row is marked.
- "Layers" and the plus stay in sight while the list scrolls.
- Greyed-out choices in a layer's menu say why in their tip.
- **The marked layer is the one the tool works on:** Rooms marks Walls, Scatter and Paths mark the object layer used last. With
  no object layer nothing changes until one is needed. Room floors keep going to the paint layer used last.

### 4. The Library

- **Other words find things.** Each built-in piece and texture gets a few, such as "fire" for the brazier, hearth, campfire,
  torch stand, forge and stove. Every word typed has to be found in the name or group, or at the start of one of these words.
- **Things that aren't pictures** get a line above the results: "Doors, windows and openings are in the Walls tool", with
  a button that goes there with Door, Window or Opening chosen. Likewise for rooms, floors, roofs and caves (Rooms), roads
  and rivers (Paths), lights (Lights) and forests (Scatter).
- **No results** says so under the search box, and why: "No matches in Dungeon", with "Search everything". When the other
  tab has some: "3 in Textures", with a button.
- **Each object shows its size** under its name: "6 × 8".
- "Add art folder…" stays in sight at the bottom. Added pictures show without ".png".
- The group "Starter" is called "Basics". Textures without a second group show no group buttons.

### 5. Scatter

Brush size, Density and Size come before the list of objects. In the list the chosen ones come first, then the rest from A to
Z, with a search box that knows the Library's words. Chosen ones always stay in sight. The search and the place in the list
stay when a box is ticked.

### 6. Lights

- **The Lights tool shows what the next light will be:** Torch, Candle, Campfire or Moonlight, and its radius, colour and
  strength. Changing one of those by hand leaves no kind lit.
- The next light keeps the last settings, also those changed on a light just placed, until the app is closed. The first is a Torch.
- A picked light can be given one of the four kinds too.
- Start values, to be judged in a picture: Torch 4 squares at 50%, Candle 2 at 40%, Campfire 6 at 60%, Moonlight 10 at 35%, in
  pale blue. Four torches three squares apart must leave the floor's pattern visible. Today they wash it out.
- Lights in finished maps and in older files stay as they are.

### 7. Messages

- They show over the lower edge of the map, in normal text, and stay 5 to 9 seconds, longer for longer ones. They never catch a
  click meant for the map, apart from their button.
- "Walls is locked" has an **Unlock** button, "Walls is hidden" a **Show** button. Each is one undo step.
- A click with Select that takes nothing but lies on something on a locked layer says that the layer is locked. Today nothing happens.
- Saving, copying and all others use the same place. A new message takes the place of the last one.
- Screen readers hear them as before.

### 8. Words and looks

| Today | 0.8.1 |
|---|---|
| "sq", "squares", "(squares)" | squares |
| Strength 0.50, Density 0.60, Hardness, Edges, Intensity | 50%, 60%, … |
| Brush / Size | Brush size |
| Rotation (°), Scale 1 | Angle (°), Size 100% |
| Path | River, Dirt road, … (its style), or "Road or river" for a custom one |
| Wall, "3 segment(s)" | Wall |
| "Painting: Flagstone (slot 2)" | Flagstone, with its picture |
| "All 8 ground slots are in use" | "This layer already has 8 textures" |
| Props | Objects |
| Bank, "darker edge" | Darker banks |
| "Exports at 70 px a square" | 70 px a square |

- Tick boxes stand right before their words.
- Small grey text reads at 4.5 : 1 or more on every panel colour, in both looks, also on the marked layer. The eye and the lock
  reach 3 : 1. A menu's choice reached by keys has the same ring as elsewhere.
- Left over from 0.8.0: the ring round a light is round at every zoom, and no picture of a door stays while the map is moved.

## Not in this update

- Arrow keys, a right-click menu, handles for turning and sizing, scrolling to move the map, text on the map.
- Hiding the side panels, and small pictures for wall styles and roofs.
- Removing an added art folder: maps may still use its pictures.
- Working the Layers list by keys alone; stronger edges round boxes and buttons, which would change the look.
- Saved rooms (0.9.0).

## Approaches

- **The right panel.** (a) Layers on top and shut, (b) the picked thing on top, (c) two tabs. With (b) Layers jump with every
  click; (c) costs a click each time. **(a), chosen by the owner.**
- **Boxes.** (a) Ends snap to a line near them; (b) always round both ends to lines. With (b), a drag from the middle of one
  square to the middle of the next can come out empty. **(a).**
- **Search words.** (a) A list by hand in the code; (b) loose spelling. (b) finds things nobody meant and still no brazier for
  "fire". **(a).**
- **Light kinds.** (a) Worked out from the light's values; (b) stored in the map. (b) changes the file format. **(a).**

## Rules

- The file format stays version 2. Files go both ways between 0.8.0 and 0.8.1.
- Each act is one undo step. Looking, searching, and opening a list are none.
- The panels follow a pick on the largest finished map in at most 50 ms, measured with the speed tests.
- Nothing is cut off at 1024 × 700, in both looks and with Large text: what doesn't fit scrolls.
- Keys a GM changed show with their new key in every tip and help line.
