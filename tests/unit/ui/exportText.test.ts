import { describe, expect, test } from 'vitest';
import { doneText, hiddenText } from '../../../src/ui/exportText';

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
