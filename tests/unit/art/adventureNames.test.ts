import { expect, test } from 'vitest';
import { ADVENTURE_NAMES } from './adventureNames';

test.each(['Icewind Dale', 'Auril', 'the Frostmaiden', 'Ten-Towns', 'Ten Towns', 'Bryn Shander', 'Ythryn', 'Reign of Winter', 'Irrisen', 'Skyrim', 'Curse of Strahd', 'Chult'])(
  'a pack may not use %s', (name) => expect(name).toMatch(ADVENTURE_NAMES));

test('the names in our own packs are free', () => {
  expect('Wolfwinter, Stillfjord, The Ice-Held Ship, Swallowed Temples, The Drowned Sun, Heron Crossing, Haunted Valley, ten longhouses, towns in winter').not.toMatch(ADVENTURE_NAMES);
});
