import { expect, test } from 'vitest';
import { callsUsed, planRun, whyNotPaint, type Job } from '../../../tools/art/plan';
import { PIECES, aspectFor, buildPrompt, resolutionFor, stemFor } from '../../../tools/art/pieces';
import { STARTER_PROPS } from '../../../src/assets/starterArt';
import { DUNGEON, DUNGEON_TEXTURES } from './dungeonSet';
import { FURNITURE } from './furnitureSet';
import { OUTDOORS } from './outdoorSet';

const stems = (jobs: Job[]): string[] => jobs.map((j) => stemFor(j.piece, j.version));
const stem = (j: Job): string => stemFor(j.piece, j.version);

test('requests are counted by the longest log there is, so that a new computer starts where the last one stopped', () => {
  const log = '2026\tpalm-1\tm\n'.repeat(303);
  expect([callsUsed([log, '']), callsUsed(['', log]), callsUsed([log, `${log}2026\tpalm-2\tm\n`]), callsUsed(['', '\n']), callsUsed([])]).toEqual([303, 303, 304, 0, 0]);
});

test('nothing is painted where the lasting count of requests is missing: it would start at 0 again', () => {
  const run = { todo: 5, used: 0, limit: 413, counted: false, allowOver: false };
  expect(whyNotPaint(run)).toMatch(/private-packs\/requests\.log.*docs\/packs\.md/s);
  expect(whyNotPaint({ ...run, allowOver: true })).toMatch(/requests\.log/);
  expect(whyNotPaint({ ...run, todo: 0 })).toBeNull();
  expect(whyNotPaint({ ...run, counted: true })).toBeNull();
});

test('a run that would pass the limit is refused unless the owner agreed', () => {
  const run = { todo: 11, used: 403, limit: 413, counted: true, allowOver: false };
  expect(whyNotPaint(run)).toMatch(/414.*413/s);
  expect([whyNotPaint({ ...run, todo: 10 }), whyNotPaint({ ...run, allowOver: true })]).toEqual([null, null]);
});

test('a default run generates everything that is missing', () => {
  const plan = planRun(null, { cleaned: () => false, raw: () => false });
  const made = (elsewhere: boolean) => PIECES.filter((p) => !!p.service === elsewhere).reduce((n, p) => n + p.versions, 0);
  expect(plan.generate).toHaveLength(made(false));
  expect(plan.elsewhere).toHaveLength(made(true));
  expect(plan.reclean).toEqual([]);
});

test('a raw file without a cleaned file is re-cleaned, not regenerated', () => {
  const plan = planRun(null, {
    cleaned: (j) => !['grass', 'tree-2'].includes(stem(j)),
    raw: (j) => stem(j) === 'grass',
  });
  expect(stems(plan.reclean)).toEqual(['grass']);
  expect(stems(plan.generate)).toEqual(['tree-2']);
});

test('--only regenerates the named pieces even when raw and cleaned files exist', () => {
  const plan = planRun(['tree-2', 'crate'], { cleaned: () => true, raw: () => true });
  expect(stems(plan.generate)).toEqual(['tree-2', 'crate-1', 'crate-2']);
  expect(plan.reclean).toEqual([]);
});

test('prop prompts ask for no text and carry no version number', () => {
  // Gemini painted "Version 1 of 2" into an image when the prompt numbered the versions.
  for (const p of PIECES.filter((q) => q.kind === 'prop')) {
    for (let v = 1; v <= p.versions; v++) {
      const prompt = buildPrompt(p, v);
      expect(prompt, p.name).not.toMatch(/version\s*\d|\d\s*of\s*\d/i);
      expect(prompt, p.name).toContain('no text');
    }
  }
});

test('texture prompts never mention battle-map squares', () => {
  // with "six by six battle-map squares" in the prompt, Gemini painted a grid over grass and cave rock
  for (const p of PIECES.filter((q) => q.kind === 'texture')) {
    expect(buildPrompt(p), p.name).not.toMatch(/square/i);
    expect(buildPrompt(p), p.name).toContain('No grid');
  }
});

test('pieces include the roof textures and buildings at their footprints', () => {
  const by = (n: string) => PIECES.find((p) => p.name === n)!;
  for (const n of ['roof-thatch', 'roof-slate', 'roof-wood', 'roof-flat']) {
    expect(by(n), n).toMatchObject({ kind: 'texture', footprint: { w: 6, h: 6 }, versions: 1 });
    expect(buildPrompt(by(n))).not.toMatch(/ground/i);
  }
  expect(buildPrompt(by('roof-thatch'))).toMatch(/laid in straight rows that run horizontally across the image/);
  const buildings: Record<string, [number, number]> = {
    cottage: [4, 6], house: [6, 8], tavern: [8, 12], barn: [6, 10], windmill: [4, 4],
    'windmill-sails': [10, 10], 'round-tower': [6, 6], 'square-tower': [6, 6], gatehouse: [8, 6],
  };
  for (const [n, [w, h]] of Object.entries(buildings)) {
    expect(by(n), n).toMatchObject({ kind: 'prop', footprint: { w, h }, versions: 1, pxPerSquare: 128 });
    // The app places them at the same footprints.
    expect(STARTER_PROPS[n], n).toMatchObject({ w, h });
  }
});

test('the dungeon pack is in the set at its footprints and versions', () => {
  for (const [n, [w, h, versions]] of Object.entries(DUNGEON)) {
    expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'prop', footprint: { w, h }, versions });
  }
  for (const n of DUNGEON_TEXTURES) expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'texture', versions: 1 });
});

test('a piece can describe each version differently', () => {
  const by = (n: string) => PIECES.find((p) => p.name === n)!;
  expect(buildPrompt(by('pillar'), 1)).toMatch(/round/i);
  expect(buildPrompt(by('pillar'), 2)).toMatch(/square/i);
  expect(buildPrompt(by('sarcophagus'), 1)).toMatch(/closed/i);
  expect(buildPrompt(by('sarcophagus'), 2)).toMatch(/open/i);
  for (const p of PIECES) if (p.versionPrompts) expect(p.versionPrompts, p.name).toHaveLength(p.versions);
});

test('the furniture is in the set at its footprints', () => {
  expect(Object.keys(FURNITURE)).toHaveLength(25);
  for (const [n, [w, h]] of Object.entries(FURNITURE)) {
    expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'prop', footprint: { w, h }, versions: 1, service: 'openart' });
  }
});

test('pieces painted in OpenArt are never generated here, only cleaned', () => {
  expect(planRun(['armchair'], { cleaned: () => true, raw: () => true })).toMatchObject({ generate: [], reclean: [] });
  expect(stems(planRun(['armchair', 'crate-1'], { cleaned: () => false, raw: () => false }).elsewhere)).toEqual(['armchair']);
  const plan = planRun(null, { cleaned: (j) => stem(j) !== 'armchair', raw: (j) => stem(j) === 'armchair' });
  expect(stems(plan.reclean)).toEqual(['armchair']);
  expect(plan.elsewhere).toEqual([]);
});

test('red and purple pieces are painted on green', () => {
  for (const p of PIECES.filter((q) => q.kind === 'prop' && /\b(wine red|crimson|purple|pink)\b/.test(q.prompt.replace(/no (pink|purple)/g, '')))) {
    expect(p.key, p.name).toBe('green');
  }
});

test('the outdoor pieces are in the set at their footprints', () => {
  expect(Object.keys(OUTDOORS)).toHaveLength(21);
  for (const [n, [w, h]] of Object.entries(OUTDOORS)) {
    expect(PIECES.find((p) => p.name === n), n).toMatchObject({ kind: 'prop', footprint: { w, h }, versions: n === 'pine' ? 2 : 1, service: 'openart' });
  }
  // Fences join up, so their rails run to the picture's edges.
  expect(PIECES.filter((p) => p.name in OUTDOORS && p.edgeToEdge).map((p) => p.name)).toEqual(['fence', 'gate']);
});

test('a long piece is painted in the widest picture, a large one at twice the size', () => {
  const by = (name: string) => PIECES.find((p) => p.name === name)!;
  expect(['long-table', 'bar-counter', 'wooden-bridge', 'stone-bridge', 'bed', 'stool'].map((n) => aspectFor(by(n))))
    .toEqual(['21:9', '21:9', '21:9', '16:9', '9:16', '1:1']);
  expect(['wooden-bridge', 'stone-bridge', 'large-tent', 'covered-wagon', 'cart', 'jetty', 'tent'].map((n) => resolutionFor(by(n))))
    .toEqual(['2K', '2K', '2K', '2K', '1K', '1K', '1K']);
});
