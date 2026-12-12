import { expect, test } from 'vitest';
import {
  CANVAS_SIDE_MAX_PX,
  DEFAULT_PPG,
  FREE_UPLOAD_LIMIT_BYTES,
  PPG_OPTIONS,
  ROLL20_SIDE_WARN_PX,
  checkDimensions,
  checkFileSize,
  exportPixelSize,
  largestAllowedPpg,
} from '../../../src/export/sizing';
import { createMap } from '../../../src/model/mapDoc';

test('constants match the spec', () => {
  expect(PPG_OPTIONS).toEqual([70, 140, 175]);
  expect(DEFAULT_PPG).toBe(70);
  expect(FREE_UPLOAD_LIMIT_BYTES).toBe(20 * 1024 * 1024);
  expect(ROLL20_SIDE_WARN_PX).toBe(10000);
  expect(CANVAS_SIDE_MAX_PX).toBe(16384);
});

test('export size is exact multiple of ppg', () => {
  expect(exportPixelSize(createMap({}), 70)).toEqual({ width: 2100, height: 1400 });
  expect(exportPixelSize(createMap({ width: 7, height: 3 }), 175)).toEqual({ width: 1225, height: 525 });
});

test('normal sizes have no dimension issues', () => {
  expect(checkDimensions({ width: 2100, height: 1400 })).toEqual([]);
  expect(checkDimensions({ width: 10000, height: 10000 })).toEqual([]);
});

test('100x100 at 175 is blocked, at 140 warns only', () => {
  const d = createMap({ width: 100, height: 100 });
  const at175 = checkDimensions(exportPixelSize(d, 175));
  expect(at175.some((i) => i.blocking && i.kind === 'side-over-canvas-limit')).toBe(true);
  const at140 = checkDimensions(exportPixelSize(d, 140));
  expect(at140.map((i) => i.kind)).toEqual(['side-over-roll20-limit']);
  expect(at140[0].blocking).toBe(false);
  expect(at140[0].message).toMatch(/14000/);
  expect(largestAllowedPpg(d)).toBe(140);
  expect(largestAllowedPpg(createMap({}))).toBe(175);
});

test('file over 20 MB warns without blocking', () => {
  expect(checkFileSize(20 * 1024 * 1024)).toEqual([]);
  const over = checkFileSize(20 * 1024 * 1024 + 1);
  expect(over[0].kind).toBe('file-over-free-limit');
  expect(over[0].blocking).toBe(false);
});
