import { expect, test } from 'vitest';
import { folderText } from '../../../src/ui/artFolderText';

const none = { added: 0, skipped: 0, changed: 0, resized: 0 };
const why = 'that could not be used (not an image, unreadable, or larger than 8192 px)';

test.each([
  [{ ...none, added: 3 }, 'Added 3 images.'],
  [{ ...none, added: 1, skipped: 2 }, `Added 1 image, skipped 2 files ${why}.`],
  [{ ...none, skipped: 1 }, `Added 0 images, skipped 1 file ${why}.`],
  [none, 'Added 0 images.'],
  [{ ...none, changed: 40, resized: 40 }, 'Changed 40 images to 300 pixels per square. Pieces on your maps change size too.'],
  [{ ...none, changed: 1, resized: 1, skipped: 1 }, `Changed 1 image to 300 pixels per square. Pieces on your maps change size too. Skipped 1 file ${why}.`],
  [{ ...none, changed: 40 }, 'Changed 40 images.'],
  [{ ...none, added: 2, changed: 40, resized: 40 }, 'Added 2 images. Changed 40 images to 300 pixels per square. Pieces on your maps change size too.'],
])('%j says "%s"', (r, words) => {
  expect(folderText(r, 300)).toBe(words);
});
