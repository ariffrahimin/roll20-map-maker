import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../../src/templates/templates';
import { templateThumb } from '../../../src/templates/thumbs';

describe('templateThumb', () => {
  it('every template has a picture', () => {
    for (const t of TEMPLATES) {
      const url = templateThumb(t.id);
      expect(typeof url, t.id).toBe('string');
      expect(url!.length, t.id).toBeGreaterThan(0);
    }
  });

  it('an unknown id has none', () => {
    expect(templateThumb('nope')).toBeUndefined();
  });
});
