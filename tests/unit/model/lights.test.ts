import { expect, test } from 'vitest';
import { DEFAULT_LIGHT, LIGHT_KINDS, lightKindOf, type LightKind } from '../../../src/model/lights';

test('a light is of a kind when radius, colour and strength are all that kind’s', () => {
  for (const k of Object.keys(LIGHT_KINDS) as LightKind[]) expect(lightKindOf(LIGHT_KINDS[k])).toBe(k);
  const { torch } = LIGHT_KINDS;
  expect(lightKindOf({ ...torch, color: torch.color.toUpperCase() })).toBe('torch');
  expect(lightKindOf({ ...torch, intensity: torch.intensity + 1e-9 })).toBe('torch');
  expect([{ radius: torch.radius + 1 }, { color: '#ffffff' }, { intensity: 1 }].map((x) => lightKindOf({ ...torch, ...x }))).toEqual([null, null, null]);
  expect(Object.values(LIGHT_KINDS).map((k) => k.label)).toEqual(['Torch', 'Candle', 'Campfire', 'Moonlight']);
});

test('what a map file without light values is read with stays as it was', () => {
  expect(DEFAULT_LIGHT).toEqual({ radius: 6, color: '#ffd9a0', intensity: 0.8 });
});
