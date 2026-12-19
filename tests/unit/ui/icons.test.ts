import { expect, test } from 'vitest';
import { ICON_PATHS } from '../../../src/ui/icons';

test('every icon is one valid stroke path', () => {
  const names = Object.keys(ICON_PATHS);
  expect(names.length).toBeGreaterThanOrEqual(24);
  for (const d of Object.values(ICON_PATHS)) expect(d).toMatch(/^M[\d\s.,\-MmLlHhVvCcSsQqTtAaZz]+$/);
});
