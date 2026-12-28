import { expect, test } from 'vitest';
import { folderText } from '../../../src/ui/artFolderText';

const none = { added: 0, skipped: 0, resized: 0, moved: 0 };
const why = 'that could not be used (not an image, unreadable, or larger than 8192 px)';
const size = 'Pieces on your maps change size too.';

test.each([
  [{ ...none, added: 3 }, 'Added 3 images.'],
  [{ ...none, added: 1, skipped: 2 }, `Added 1 image. Skipped 2 files ${why}.`],
  [{ ...none, skipped: 1 }, `Added 0 images. Skipped 1 file ${why}.`],
  [none, 'Added 0 images.'],
  [{ ...none, resized: 40 }, `Changed 40 images to 300 pixels per square. ${size}`],
  [{ ...none, resized: 1, skipped: 1 }, `Changed 1 image to 300 pixels per square. ${size} Skipped 1 file ${why}.`],
  [{ ...none, moved: 40 }, 'Moved 40 images to Textures.'],
  [{ added: 2, skipped: 0, resized: 1, moved: 40 }, `Added 2 images. Changed 1 image to 300 pixels per square. ${size} Moved 40 images to Textures.`],
])('%j says "%s"', (r, words) => {
  expect(folderText(r, { category: 'ground', pxPerSquare: 300 })).toBe(words);
});

test('moved to the other list', () => {
  expect(folderText({ ...none, moved: 1 }, { category: 'object', pxPerSquare: 300 })).toBe('Moved 1 image to Objects.');
});
