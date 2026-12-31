import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

/** A call of undo or redo on a history, by its name or by a word that holds it. */
const CALL = /\bhistory\w*[!?]*\s*(\.\s*(undo|redo)|\[\s*(way|'undo'|'redo')\s*\])\s*\(/i;

test('the search finds every way to write it', () => {
  for (const s of ['this.history.undo()', 'app.history.redo ()', 'history[way]()', 'this.history!.undo()', "h.history['redo']()", 'p.history[way]()']) expect(CALL.test(s), s).toBe(true);
  for (const s of ['history.canUndo()', 'actions.undo()', 'this.histories()']) expect(CALL.test(s), s).toBe(false);
});

test('only the project undoes and redoes steps, for one can be on several floors', () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'));
  expect(files.filter((f) => CALL.test(readFileSync(join('src', f), 'utf8'))).map((f) => f.replaceAll('\\', '/'))).toEqual(['project/session.ts']);
});
