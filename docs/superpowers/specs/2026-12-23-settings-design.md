# Settings and shortcuts (0.6.0): design

Date: 2026-12-23. Status: approved by the owner 2026-12-23.

## Intent

Testers complained that the app has no settings. The owner asked for:

- a place for settings;
- a key map, so people can see which shortcuts there are;
- a way for people to set their own keys.

What the app has today:

- The theme is the only choice that is remembered, and it is in the View menu. The grid and the export choices
  start afresh each time.
- There are about 30 shortcuts. They are learned from menus, hover hints and panel texts, and none can be changed.

Success: a tester who asks "is there a key for that?" finds the answer in the app in a few seconds. A GM used to
another map maker changes the keys they keep getting wrong, once, and never thinks about it again.

**Still open:** which settings testers went looking for. The owner can ask in Discord, "What did you go looking for
in settings?" The answers may add rows to the General and Editing tabs. They don't change the rest.

## What the GM gets

### The Settings window

One window over the map, with four tabs down its left side. It opens from:

- **File → Settings…**, or Ctrl+, (Cmd+, on a Mac);
- **File → Keyboard shortcuts…**, or `?`, which open it on the Shortcuts tab;
- a **Settings** link on the start screen. Both keys work there too.

Every change applies at once and is remembered on this computer. There is no Save or Cancel, only **Done**; Esc
also closes the window. Settings are never written into a project, so opening someone else's map changes nothing.

| Tab | Setting | Choices | At first |
|---|---|---|---|
| General | Theme | System, Light, Dark | System |
| | Text size | Normal, Large | Normal |
| | Save a recovery copy every | 1, 5 or 10 minutes | 1 minute, as today |
| | Check for updates at start | on, off | on, as today |
| Editing | Show the grid at start | on, off | on, as today |
| | Snap to the grid | on, off | on, as today |
| | Wheel zoom speed | Slow, Normal, Fast | Normal, as today |
| | Reverse the wheel's direction | on, off | off |
| Export | What to export | Roll20 map file, Image only | Roll20 map file |
| | Resolution | the export window's choices | 70 px a square |
| | Image format | PNG, WebP | PNG |

- **Theme** stays in the View menu too. Both show the same choice.
- **Text size: Large** makes the text and buttons of the panels, menus and windows about 15% bigger. The map and
  its export don't change. Everything still fits in the smallest window, 1024×700.
- **The recovery copy** is what the start screen offers after a crash. It is not the same as Save, and one line
  under the setting says so.
- **Show the grid at start** is separate from the Grid button, which still shows or hides it for now.
- **Snap to the grid: off** turns around what Alt does when placing and moving things: free without Alt, snapped
  with it. The panel texts that mention Alt change with it. Rooms, painted squares and copied rooms always keep to
  whole squares. Where Alt means erase (rooms, caves, Scatter), it still does.
- **Export** settings are what the export window starts with. A different choice made there holds until the app
  closes, as today. Changing the setting replaces it.

### The Shortcuts tab

```
 Shortcuts   [ Search by name or key        ]

 Tools       Select                  V            Change
             Paint                   B            Change
 Objects     Rotate                  R            Change
             Rotate back             Shift+R      Change
             Delete                  Del  or  ⌫   Change
 Map         Undo                    Ctrl+Z       Change
             Redo                    Ctrl+Y       Change  Reset     <- changed by the GM
             Move the map (hold)     Space        Change
 Fixed       Copy                    Ctrl+C
             Finish a shape          Enter

                                        Reset all shortcuts
```

It lists everything the keyboard does, in the words the menus use:

- **Tools:** Select V, Paint B, Walls W, Rooms O, Scatter T, Paths P, Lights L.
- **Objects:** Rotate R, Rotate back Shift+R, Bigger `]`, Smaller `[`, Flip F, Bring forward Ctrl+`]`,
  Send back Ctrl+`[`, Duplicate Ctrl+D, Delete (Delete or Backspace). Bigger and Smaller also set the cave brush.
  While a path is being drawn, Delete takes back its last point.
- **Map:** Undo Ctrl+Z, Redo Ctrl+Shift+Z or Ctrl+Y, Show or hide the grid G, Move the map Space (held).
- **Project:** New project Ctrl+Shift+N, New map Ctrl+N, Open Ctrl+O, Save Ctrl+S, Save as Ctrl+Shift+S, Export
  Ctrl+E, Settings Ctrl+`,`, Keyboard shortcuts `?`.
- **Fixed keys**, shown without a Change button: Copy, Cut, Paste, Esc (cancel) and Enter (finish).
- **With the mouse**, also fixed: Shift-click, Alt while placing, Alt-drag to erase, the wheel, the middle button.

On a Mac the list shows ⌘ and ⇧. Search finds names ("rotate") and keys ("ctrl+d").

**Changing a key.** Click Change, and the row says "Press the new keys". The next press is the new shortcut. Esc or a
click elsewhere leaves it as it was.

- **If the keys are free**, they are set at once. A new key replaces both keys of Redo or Delete.
- **If another action has them**, the row says so: "B is Paint. Swap them?" with **Swap** and **Cancel**. Swap gives
  Paint this row's old key, so nothing loses its key by accident.
- **If they can't be used**, the row says why and waits for another press. That covers the fixed keys; keys the
  computer needs itself (Cmd+Q, Cmd+W, Cmd+H, Cmd+M, Cmd+A, Ctrl+A, Tab, the Windows key); and anything with Alt, which
  types special characters on many keyboards.
- Move the map is held down, so it takes a single key without Ctrl, Cmd or Shift. A swap that would break this is
  refused, with the reason.

**Going back.** A row the GM changed has **Reset**. If its first key is now used elsewhere, Reset offers the same swap.
**Reset all shortcuts** asks first.

**Everywhere else.** Menus, hover hints and the texts in the right-hand panel always name the current keys. The first
press after a change already works, without a restart.

## Rules behind it

- One shared list holds every action, its name, group and first keys. The app, the menus, the hints and the Shortcuts
  tab all read it, so a shortcut can't exist without being listed.
- A key belongs to one action. The same action may do the matching thing in several tools, like Bigger and Smaller.
- Keys go by what is printed on them, as today, not by their place on the keyboard. Caps Lock makes no difference.
  For symbols, such as `?` or `[`, the Shift, AltGr or Option needed to type them doesn't count.
- As today, a press with an extra Shift still works when no other action has that key: Shift+P picks Paths.
  Delete and Space also work with Ctrl or Cmd held (settled while planning).
- In the installed app, Ctrl+R and F5 never reload the window, which would close the open project (settled while
  planning: today Ctrl+R rotates when something is selected, and does whatever the window likes otherwise).
- Shortcuts never fire while typing in a field, or while a window or the start screen is open, except for the start
  screen's own four: New project, Open, Settings and Keyboard shortcuts.
- Only changes are saved, so a later version can improve a first key for everyone who left it alone. If a later
  version's new shortcut wants a key the GM already uses, the GM's choice wins and the new one shows "No key".
- Settings live in the settings file that holds the theme today. A missing or damaged value falls back to its first
  value, alone, with no error window. If the file can't be written, the change still holds until the app closes, and
  the window says it couldn't be saved.

## Goals

- Every key the app reacts to on the map is in the list, and every one in the list works.
- Someone who changes nothing notices no difference, except for the new menu items and keys.
- The Settings window can be used with the keyboard alone, in the light and dark themes, at both text sizes.

## Non-goals

- Keys for things that have none today, such as zoom. Easy to add later, once the list exists.
- Several key sets, ready-made sets that copy other map makers, and sharing keys between computers.
- Changing mouse buttons, or what Shift and Alt do.
- Settings for one map or project, language, and units.
- Default sizes, textures or wall looks for the tools. Likely the next thing testers ask for.

## Anti-goals (failure even if it works)

- A GM who locks themselves out: no way to open Settings, or a key that does nothing without saying why.
- A hint that names the old key after it was changed.
- A settings window so full that the shortcuts are hard to find.

## Constraints

- Same stack and tests as today; no new dependencies and no new art. The map format doesn't change.
- Copy, cut and paste stay fixed because a Mac also handles them itself. A changed key could act twice.
- Going back to 0.5.0 keeps the theme and ignores the rest.

## Approaches

- **A. One shared list of actions, with settings and changeable keys together (picked by the owner).** The list can't
  drift from what the keys do. Most of the work is moving today's keys, now in eight tool files and the app, into it.
- **B. Settings and a read-only key list first, changeable keys later.** Out sooner. But the read-only list would be
  written by hand beside the real keys, then thrown away, and testers asked for both.
- **C. A separate window for shortcuts.** Each window is simpler, but there are two places to look, and "there are
  no settings" was the complaint.

## Order of work

1. The shared list, with every key doing what it does today.
2. Saved settings, and the window with its first three tabs.
3. The Shortcuts tab, changing keys, and hints that follow.
4. README, change log page, version 0.6.0.

A problem that testers report in 0.5.0 goes first, as 0.5.1.

## Left to the builder

- The window's look, within the current light and dark themes, and the exact size of Large.
- The Slow and Fast wheel speeds.
- Exact wording, as long as names match the menus.
