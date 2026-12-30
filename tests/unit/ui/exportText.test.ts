import { describe, expect, test } from 'vitest';
import { doneFloorsText, doneText, failedText, hiddenText } from '../../../src/ui/exportText';

const MB = 1024 * 1024, uvtt = { kind: 'uvtt', ppg: 70, format: 'png' } as const, image = { ...uvtt, kind: 'image' } as const;
const map = { name: 'Keep.uvtt', bytes: 2.5 * MB, asPng: false, across: 20, down: 14 }, gm = { ...map, name: 'Keep (GM only).png', bytes: MB };
const TODAY = 'Saved Keep.uvtt (2.5 MB). In Roll20, open the Page Menu and upload it as a Universal VTT file: the map, walls, doors, windows and lights come in together.';

describe('what is hidden from players', () => {
  test.each([
    [{ doors: 1, notes: 0, layers: [] }, 'Hidden from players: 1 secret door.'],
    [{ doors: 2, notes: 0, layers: [{ name: 'GM only', things: 4 }] }, 'Hidden from players: 2 secret doors, 4 things on "GM only".'],
    [{ doors: 0, notes: 0, layers: [{ name: 'GM only', things: 1 }, { name: 'Empty', things: 0 }, { name: 'Notes', things: 2 }] }, 'Hidden from players: 1 thing on "GM only", 2 things on "Notes".'],
    [{ doors: 1, notes: 7, layers: [] }, 'Hidden from players: 1 secret door, 7 notes.'],
    [{ doors: 0, notes: 1, layers: [{ name: 'GM only', things: 1 }] }, 'Hidden from players: 1 note, 1 thing on "GM only".'],
  ])('%j', (s, text) => expect(hiddenText(s)).toBe(text));
  test('on several floors is counted together', () => {
    const gm = (things: number) => ({ name: 'GM only', things });
    expect(hiddenText({ doors: 1, notes: 2, layers: [gm(3)] }, { doors: 0, notes: 0, layers: [] }, { doors: 1, notes: 0, layers: [gm(1), { name: 'Traps', things: 2 }] })).toBe('Hidden from players: 2 secret doors, 2 notes, 4 things on "GM only", 2 things on "Traps".');
  });
});

describe('the words after an export of a building', () => {
  const three = { folder: 'My maps', floors: 3, gm: 0, asPng: false, page: { across: 24, down: 16 }, left: [] };
  const NOW = 'Saved 3 maps to My maps. In Roll20, make a page for each floor, open its Page Menu and upload its file there. Squares lie the same on every page.';
  test('say how the floors come into Roll20', () => {
    expect(doneFloorsText(three, uvtt, 0, 0)).toEqual([NOW]);
    expect(doneFloorsText({ ...three, page: null }, uvtt, 0, 0)).toEqual([NOW.replace(' Squares lie the same on every page.', '')]);
    expect(doneFloorsText(three, image, 0, 0)).toEqual(['Saved 3 pictures to My maps. In Roll20, make a page of 24 × 16 squares for each floor, drop its picture onto the Map layer and size it to fill the page. Squares lie the same on every page.']);
    expect(doneFloorsText({ ...three, asPng: true, page: null }, image, 0, 0)).toEqual(['Saved 3 pictures to My maps. This system cannot write WebP, so the images were saved as PNG. In Roll20, make a page as large as its map for each floor, drop its picture onto the Map layer and size it to fill the page.']);
    expect(doneFloorsText(three, { ...image, audience: 'gm' }, 2, 0)).toEqual(['Saved 3 pictures to My maps. They show the secrets too, so keep them away from the players.']);
  });
  test('secrets, floors left out and notes come after', () => {
    expect(doneFloorsText({ ...three, gm: 2, left: ['Attic'] }, uvtt, 1, 4)).toEqual([
      NOW, 'Attic can’t be opened, so it was left out.',
      'Secret doors are solid wall. When the players find one, delete that piece of wall on the Dynamic Lighting layer.',
      "Saved 2 pictures for the GM there too. In Roll20, choose the GM Info Overlay layer, drop each on its floor's page and size it to fill the page. Only you see it there.",
      'Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.',
    ]);
    expect(doneFloorsText({ ...three, gm: 1 }, { ...uvtt, secretDoors: 'door' }, 2, 0).slice(1)).toEqual([
      'These maps have 2 secret doors, and players can see them for now. In Roll20, right-click each one and turn on Secret before players come to the page.',
      "Saved 1 picture for the GM there too. In Roll20, choose the GM Info Overlay layer, drop it on its floor's page and size it to fill the page. Only you see it there.",
    ]);
  });
  test('or say what went wrong', () => {
    expect(failedText('Maps', ['a.uvtt', 'b.uvtt'], 3, 'The disk is full.')).toBe('2 of 3 files were saved in Maps: a.uvtt, b.uvtt. Then this went wrong: The disk is full.');
    expect(failedText('Maps', [], 3, 'No.')).toBe('None of the 3 files was saved in Maps. This went wrong: No.');
  });
});

describe('the words after an export', () => {
  test('without secrets are those of before', () => {
    expect(doneText({ map }, uvtt, 0, 0)).toEqual([TODAY]);
    expect(doneText({ map: { ...map, name: 'Keep.png', asPng: true } }, image, 0, 0)).toEqual(['Saved Keep.png (2.5 MB). This system cannot write WebP, so the image was saved as PNG. In Roll20, set the page size to 20 × 14 squares, then drop the image onto the Map layer and size it to fill the page.']);
  });
  test('say what to do with secret doors', () => {
    expect(doneText({ map }, uvtt, 1, 0)).toEqual([TODAY, 'Secret doors are solid wall. When the players find one, delete that piece of wall on the Dynamic Lighting layer.']);
    expect(doneText({ map }, { ...uvtt, secretDoors: 'door' }, 2, 0)[1]).toBe('This map has 2 secret doors, and players can see them for now. In Roll20, right-click each one and turn on Secret before players come to the page.');
    expect(doneText({ map }, { ...uvtt, secretDoors: 'door' }, 1, 0)[1]).toBe('This map has 1 secret door, and players can see it for now. In Roll20, right-click it and turn on Secret before players come to the page.');
    // An image has no doors to open.
    expect(doneText({ map }, image, 2, 0)).toHaveLength(1);
  });
  test("say where the GM's picture goes", () => {
    expect(doneText({ map, gm }, uvtt, 0, 0)).toEqual([TODAY, "Saved Keep (GM only).png (1.0 MB). In Roll20, choose the GM Info Overlay layer, drop the picture on the page and size it to fill the page. Only you see it there."]);
    expect(doneText({ map, gm: 'cancelled' }, uvtt, 0, 0)).toEqual([TODAY, "The map was saved. The GM's picture wasn't."]);
  });
  test('say last what to do with the notes', () => {
    const last = 'Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.';
    expect(doneText({ map, gm }, uvtt, 1, 7).at(-1)).toBe(last);
    expect(doneText({ map }, uvtt, 0, 1)).toEqual([TODAY, last]);
    expect(doneText({ map: gm }, { ...image, audience: 'gm' }, 0, 2)).toHaveLength(2);
    expect(doneText({ map }, image, 0, 2).at(-1)).toBe(last);
  });
  test('warn that a picture for the GM shows the secrets', () => {
    expect(doneText({ map: gm }, { ...image, audience: 'gm' }, 2, 0)).toEqual(['Saved Keep (GM only).png (1.0 MB). It shows the secrets too, so keep it away from the players.']);
  });
});
