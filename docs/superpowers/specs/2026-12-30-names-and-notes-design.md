# 0.12.0 "Names and notes": design

A GM writes on the map. **Names** are for the players: "The Miller's Rest" over an inn. **Notes** are for the GM alone: a number
in a room, and what is in it. The app has no text today, and since 0.11.0 the GM's picture shows where a secret is, but not
what it does.

![Above, a village with five names in five kinds of letters. Below, a crypt with seven numbers, the panel of one note, and the list of all.](img/2026-12-30-names-and-notes.webp)

*A mock-up on two of the app's own maps. The letters and the violet numbers are as proposed; the panels are only sketched.*

**Goals:** a name in two actions, click and type; a whole dungeon keyed in one go; the notes in Roll20 without typing them again.

**Not in it:** new art; text along a curve; speech bubbles or signs behind a name; names on the twelve finished maps; handouts for
players; the GM's titles on the GM's picture (numbers only, so that it stays readable).

**It would have failed if** a number or a word of a note reached the players, or a GM lost notes they had written.

## 1. The Text tool

One new tool in the rail, **Text** (key **N**), with a choice on the right: **Name** or **Note**.

**A click on the map** puts one there and the cursor in its field on the right. What is typed shows on the map at once.
Esc goes back to the map; so does a click, which then sets down the next one. A click on one that is there picks it instead.
A name left empty is taken away again. From the click to leaving the field is one step for Undo.

Both lie where they are clicked, without snapping, like lights.

**A name** has:

- its text, up to 120 letters; Enter ends it, Shift+Enter begins a new line;
- its letters: Storybook, Carved, Old script, By hand or Plain;
- a size, from 0.3 to 6 squares high, also with `[` and `]`;
- a colour: five to choose from, or the GM's own. An edge in the opposite tone goes round the letters by itself, so that they can
  be read on any ground;
- an angle, also with R and Shift+R.

A new name starts with what the last one had.

**A note** has a number, a title and a text (up to 4,000 letters). A new one gets the highest number and one more. The number
can be changed; if another note has it, the two swap, so no number is there twice. Taking a note away leaves the others'
numbers alone, because a text may say "the key to room 7". An empty note stays: a bare number is useful too.

With Note chosen, the panel lists the **notes on this map**, by number and title. A click on one picks it and brings it into view.
Under the list is **Copy notes** (see 3).

## 2. On the map

- Names lie above everything, roofs too, and notes above the names.
- Select works on both as on an object: pick, box, drag, copy, duplicate, delete, undo. A double click goes to the text.
- They go along with a house that is boxed and moved, and with a map that changes its size; one whose middle is cut off goes, and
  the window that asks about it counts it.
- **Turning a house** takes them to their new place, but their letters stay as they were: never upside down, never mirrored.
- **A copied note** keeps its text and gets the next free number, also on another map and out of a saved room. Several get theirs
  in their old order.
- The Layers panel shows a row **Notes** ("Only for the GM · 7 notes") and a row **Names** at the top, once the map has any. They can be
  hidden and locked, but not moved, renamed or deleted. Hidden ones stay out of every file, like other hidden layers.

## 3. Export

**The players' map**, .uvtt or image, has the names in its picture. It has no number, no title and no text of a note, neither in the
picture nor in the file.

**The GM's picture** has the numbers, beside the secrets it has today. A map with notes counts as one with secrets: the export
window says "Hidden from players: 1 secret door, 7 notes", and offers the GM's picture. **Image only** for the GM shows
names, numbers and secrets.

**The texts** go to Roll20 by **Copy notes**, in the list and in the message at the end of an export. It copies all notes, each as a
heading ("3. Robbers' niche") with its text below. The message says what to do with them:

> Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.

What Roll20 can do, from its [help page on Map Pins](https://help.roll20.net/hc/en-us/articles/36271267343639-Map-Pins) and the
[wiki page on handouts](https://wiki.roll20.net/Handout), as a web search quotes them:

- GM Notes of a handout are seen by the GM alone.
- A heading dragged from a handout onto the map makes a pin there, and one from the GM Notes a pin for the GM. So each heading can be
  dragged onto its number, and a click on the pin then shows the note. Free accounts can do it too.

Not known from this: whether headings are still headings after pasting. If they aren't, the list can still be read, but makes no
pins. So the app only promises the handout; the website's guide describes the pins once someone has tried it.

## 4. Files and older versions

- Names and notes are saved in the map's own part of the project file, beside its layers. An older version opens the map,
  doesn't show them, and **keeps them when it saves**. Tried with 0.11.0's reader and writer.
- Nothing leaks there: what an older version doesn't know, it can't export.
- If a house is moved in an older version, or the map's size changed, its names and notes stay where they were.
- A saved room keeps its names and notes. An older version sets the room down without them.
- A damaged name or note is put right or left out; it never keeps a map from opening.
- A project or room given to another GM has the notes in it. The guide says so.

## 5. Finding it

- Searching the Library for "text", "name", "label", "note" or "number" offers the Text tool, as "door" does the Walls tool.
- N is in the Shortcuts list and can be changed. If the GM already gave N to something else, theirs stays.
- The website's guide gets a section "Names and notes"; the testers' checklist, the features page and the change log too.

## Approaches

**Where names and notes live**

1. **In two lists of their own, above everything (picked).** A name over a roof can be read. Older versions keep what they don't know.
   They can't be put between two layers.
2. As objects on the object layers. They could lie under a tree, but a roof would cover the inn's name, and an older version shows
   each as a missing picture.
3. As a new kind of layer. The tidiest in the Layers panel, but every older version refuses the whole map as damaged.

**Keeping notes from the players**

1. **Two kinds of text, one always for the GM (picked).** Nothing to remember, so nothing to forget.
2. One kind, with a mark "Only for the GM". Simpler to build, and one forgotten mark is a leak.

**Where the typing happens**

1. **In the panel on the right (picked).** The same place for a name and a long note, and it works for turned letters and far zoomed out.
2. On the map itself. More direct for names, but no place for a note's text, and a second way to do the same. It can be added later.

**Getting the notes to Roll20**

1. **Copy and paste (picked).** One button, one paste, and headings that may become pins.
2. A text file. A third Save window at every export, and it has to be opened and copied anyway.
3. Inside the .uvtt. No sign was found that Roll20 reads notes from it, and it is the players' file.

## Checks

- **No leak:** the players' picture of a map with notes is the same, pixel by pixel, as that of the map without them; and neither
  the .uvtt nor its picture's data holds a word or number of a note. For Solid wall and Roll20 door, and for an image.
- The names in an export are the same letters in the same place as on the screen, at every resolution, also right after the start,
  before the letters were ever shown.
- Accents and other alphabets: what a kind of letters lacks is drawn with the plain ones, never as empty boxes where the computer
  has the letter at all.
- Files: 0.11.0's own reader and writer keep names and notes. Autosave, the recovery copy, a copied map and a saved room have them.
- Copy, turn, mirror, map size, box select, undo and the Layers panel, with names and notes among other things.
- 200 notes and 100 names on the largest map: moving and zooming stays as smooth as without.
- Copy notes on Windows and Mac: pasted into a plain field and into one that takes headings.
- **By a tester, in Roll20:** paste the notes into GM Notes, and drag a heading onto its number.

## Left to the builder

The five colours, the numbers' size, how letters are drawn so that they stay sharp, the wording of the messages, and which letters
exactly are bundled. In the mock-up they are EB Garamond (in the app already), Cinzel, Uncial Antiqua, Caveat and Source Sans (in
the app already). All are under the Open Font License, and the three new ones add about 0.2 MB.
