import { expect, test } from 'vitest';
import type { Platform } from '../../../src/platform/types';
import { SETTINGS_KEY, openSettings } from '../../../src/settings/settings';
import { THEMES, contrastRatio, createThemeController, cssVariables, resolveTheme, type MediaLike, type ThemeMode } from '../../../src/ui/theme';

function mem(initial?: string) {
  const store = new Map<string, Uint8Array>();
  if (initial !== undefined) store.set(SETTINGS_KEY, new TextEncoder().encode(initial));
  const p = {
    appDataWrite: async (k: string, d: Uint8Array) => void store.set(k, d),
    appDataRead: async (k: string) => store.get(k) ?? null,
  } as unknown as Platform;
  const saved = () => JSON.parse(new TextDecoder().decode(store.get(SETTINGS_KEY)!));
  return { p, saved };
}

function media(dark: boolean) {
  let cb: (() => void) | null = null;
  const m: MediaLike & { fire(dark: boolean): void } = {
    matches: dark,
    addEventListener: (_t, f) => { cb = f; },
    fire(d) { m.matches = d; cb?.(); },
  };
  return m;
}

test('every text colour passes 4.5:1 on every surface it sits on', () => {
  for (const t of Object.values(THEMES)) {
    for (const bg of [t.bg, t.bar, t.panel, t.raised, t.field, t.selected]) {
      expect(contrastRatio(t.text, bg)).toBeGreaterThanOrEqual(4.5);
      if (bg === t.bg) continue; // nothing small and grey stands on it
      expect(contrastRatio(t.muted, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.faint, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.gm, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(t.accent, t.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.accent, t.selected)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.accentText, t.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.danger, t.panel)).toBeGreaterThanOrEqual(4.5);
  }
});

test('tokens are the spec values', () => {
  expect(THEMES.light.accent).toBe('#9c2e1b');
  expect(THEMES.dark.accent).toBe('#f08c4e');
  expect(THEMES.light.panel).toBe('#f6efdf');
  expect(THEMES.dark.panel).toBe('#181b20');
  expect(THEMES.light.backdrop).toBe('#d8ccb0');
  expect(THEMES.dark.backdrop).toBe('#0b0d10');
});

test('cssVariables names every token as a custom property', () => {
  const v = cssVariables(THEMES.dark);
  expect(v['--accent']).toBe('#f08c4e');
  expect(v['--accent-text']).toBe('#1c1007');
  expect(v['--font-head']).toContain('IBM Plex Sans Condensed');
  expect(Object.keys(v).every((k) => k.startsWith('--'))).toBe(true);
});

test('contrastRatio matches known pairs', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
  expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
});

test('resolveTheme', () => {
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
  expect(resolveTheme('light', true)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
});

test('follows the system setting live', async () => {
  const { p } = mem();
  const m = media(false);
  const applied: ThemeMode[] = [];
  const c = createThemeController(await openSettings(p), m, (mode) => applied.push(mode));
  expect(c.choice()).toBe('system');
  expect(applied).toEqual(['light']);
  m.fire(true);
  expect(c.mode()).toBe('dark');
  expect(applied).toEqual(['light', 'dark']);
});

test('an explicit choice ignores the system and is saved', async () => {
  const { p, saved } = mem();
  const m = media(false);
  const applied: ThemeMode[] = [];
  const c = createThemeController(await openSettings(p), m, (mode) => applied.push(mode));
  const heard: ThemeMode[] = [];
  c.onChange((mode) => heard.push(mode));
  await c.set('dark');
  expect(saved()).toEqual({ theme: 'dark' });
  m.fire(false);
  expect(c.mode()).toBe('dark');
  expect(applied).toEqual(['light', 'dark']);
  expect(heard).toEqual(['dark']);
});

test('a saved choice is used at start', async () => {
  const { p } = mem('{"theme":"dark"}');
  const c = createThemeController(await openSettings(p), media(false), () => {});
  expect(c.choice()).toBe('dark');
  expect(c.mode()).toBe('dark');
});

test('bad settings fall back to system', async () => {
  for (const raw of ['not json', '{"theme":"purple"}', '[1,2]', 'null']) {
    const { p } = mem(raw);
    const c = createThemeController(await openSettings(p), media(true), () => {});
    expect(c.choice()).toBe('system');
    expect(c.mode()).toBe('dark');
  }
});

test('a failing settings read falls back to system', async () => {
  const p = { appDataRead: async () => { throw new Error('disk'); }, appDataWrite: async () => {} } as unknown as Platform;
  const c = createThemeController(await openSettings(p), media(false), () => {});
  expect(c.choice()).toBe('system');
});

test('saving keeps other settings keys', async () => {
  const { p, saved } = mem('{"theme":"light","other":1}');
  const c = createThemeController(await openSettings(p), media(false), () => {});
  await c.set('dark');
  expect(saved()).toEqual({ theme: 'dark', other: 1 });
});
