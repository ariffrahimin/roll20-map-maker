// A pack for the tests: four plain pictures, one map and one room. `npm run pack -- --small` writes it to tests/fixtures.
import { MapBuilder } from '../../src/templates/builder';
import type { PackSource } from './buildPack';

const p = (name: string) => `pack:small-pack:${name}`;
const GREEN = '#4f7a3a';
const tower = (name: string, ground: string) => new MapBuilder(name, 10, 10, ground);

export const SMALL_PACK: PackSource = {
  name: 'Small pack', version: 1, needs: '0.9.0', blurb: 'Four things to test with.',
  pieces: [
    { name: 'test-tree', kind: 'prop', footprint: { w: 2, h: 2 }, versions: 3, pxPerSquare: 64 },
    { name: 'test-lawn', kind: 'texture', footprint: { w: 6, h: 6 }, versions: 1, pxPerSquare: 64 },
    { name: 'test-circle', kind: 'prop', footprint: { w: 3, h: 3 }, versions: 1, pxPerSquare: 64 },
    { name: 'test-house', kind: 'prop', footprint: { w: 3, h: 4 }, versions: 1, pxPerSquare: 64 },
  ],
  info: {
    'test-tree': { words: ['oak'] },
    'test-circle': { flat: true, under: true, words: ['magic'] },
    'test-house': { label: "Tester's house", sight: [[[16, 16], [176, 16], [176, 240], [16, 240]]] },
  },
  maps: [{
    id: 'test-glade', blurb: 'Three trees round a house.',
    build: () => new MapBuilder('Test glade', 14, 12, p('test-lawn'))
      .obj(p('test-tree'), 3, 3, 0, 1, 0).obj(p('test-tree'), 11, 3, 0, 1, 1).obj(p('test-tree'), 3, 9, 0, 1, 2).obj(p('test-house'), 7, 6).light(11, 9, 4, '#ffb060').doc,
  }, {
    id: 'test-tower', blurb: 'A tower with a lookout and a vault.',
    build: () => tower('Test tower', p('test-lawn')).room(3, 3, 6, 6).opening('door', 5.5, 7).obj('stairs-up', 4, 4).obj('trapdoor', 6.5, 4.5).obj(p('test-house'), 1.5, 5).doc,
    others: () => ({
      above: [tower('Test tower, lookout', 'solid-rock').room(3, 3, 6, 6).obj('stairs-down', 4, 4, 180).obj(p('test-circle'), 5, 5).doc],
      below: [tower('Test tower, vault', 'cave-rock').room(3, 3, 6, 6).obj('stairs-up', 6.5, 4.5, 0, 0.5).obj(p('test-tree'), 4.5, 5.5, 0, 1, 1).doc],
    }),
  }],
  rooms: [{
    id: 'test-room', name: 'Test room', w: 5, h: 4, words: ['cell'],
    build: () => new MapBuilder('Test room', 7, 6, 'grass').room(1, 1, 5, 4, { floor: p('test-lawn') }).opening('door', 3.5, 5).obj(p('test-circle'), 3.5, 3).obj('chest', 1.8, 1.8).light(3.5, 3, 4, '#ffb060').doc,
  }],
};

const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`;
const tree = (colour: string) => svg(128, 128, `<circle cx="64" cy="64" r="56" fill="${colour}"/><circle cx="64" cy="64" r="12" fill="#3a2a1a"/>`);

/** Its pictures as SVG, by the name of the file. */
export const SMALL_PICTURES: Record<string, string> = {
  'test-tree-1.webp': tree('#c03030'), 'test-tree-2.webp': tree('#3050c0'), 'test-tree-3.webp': tree('#c0a030'),
  'test-lawn.webp': svg(384, 384, `<rect width="384" height="384" fill="${GREEN}"/>${Array.from({ length: 36 }, (_, i) => `<circle cx="${(i % 6) * 64 + 32}" cy="${Math.floor(i / 6) * 64 + 32}" r="6" fill="#6f9a5a"/>`).join('')}`),
  'test-circle.webp': svg(192, 192, '<circle cx="96" cy="96" r="84" fill="none" stroke="#a02060" stroke-width="12"/>'),
  'test-house.webp': svg(192, 256, '<rect x="16" y="16" width="160" height="224" fill="#5a4a6a"/><path d="M96 16V240" stroke="#2a2030" stroke-width="6"/>'),
  'maps/test-glade.webp': svg(140, 120, `<rect width="140" height="120" fill="${GREEN}"/>`),
  'maps/test-tower.webp': svg(100, 100, `<rect width="100" height="100" fill="${GREEN}"/><rect x="30" y="30" width="40" height="40" fill="#777"/>`),
  'rooms/test-room.webp': svg(140, 120, '<rect width="140" height="120" fill="#777"/>'),
  'cover.webp': svg(320, 200, `<rect width="320" height="200" fill="${GREEN}"/><circle cx="160" cy="100" r="60" fill="#c03030"/>`),
};
