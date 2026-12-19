import type { Platform } from '../platform/types';

export type ThemeMode = 'light' | 'dark';
export type ThemeChoice = 'system' | ThemeMode;

/** One look's colours and type. Colours are `#rrggbb`. */
export interface ThemeTokens {
  bg: string;
  /** Top bar, tool rail, status bar. */
  bar: string;
  panel: string;
  /** Hover, selected tab, raised buttons. */
  raised: string;
  /** Inputs. */
  field: string;
  line: string;
  text: string;
  muted: string;
  /** Quiet icons (lock, eye) and control edges. */
  faint: string;
  accent: string;
  accentText: string;
  /** Background of the selected tool, row or chip. */
  selected: string;
  /** Behind the map. */
  backdrop: string;
  danger: string;
  radius: string;
  fontBody: string;
  fontHead: string;
  bodySize: string;
  headSize: string;
  headWeight: string;
  headStyle: string;
  headCase: string;
  headTrack: string;
}

/** Light is "Field journal", dark is "Slate and ember" (see the new-look design). */
export const THEMES: Record<ThemeMode, ThemeTokens> = {
  light: {
    bg: '#e7dcc4', bar: '#efe6d2', panel: '#f6efdf', raised: '#ebe1ca', field: '#fffaf0', line: '#d2c3a2',
    text: '#2a2119', muted: '#6a5944', faint: '#8f7d61', accent: '#9c2e1b', accentText: '#fbf5e8',
    selected: '#ecd8b8', backdrop: '#d8ccb0', danger: '#a3261b', radius: '3px',
    fontBody: "'Source Sans 3', system-ui, sans-serif", fontHead: "'EB Garamond', Georgia, serif",
    bodySize: '14px', headSize: '20px', headWeight: '600', headStyle: 'italic', headCase: 'none', headTrack: '0',
  },
  dark: {
    bg: '#121418', bar: '#15181c', panel: '#181b20', raised: '#22262d', field: '#101215', line: '#2c3139',
    text: '#e8eaed', muted: '#9ba4af', faint: '#6f7884', accent: '#f08c4e', accentText: '#1c1007',
    selected: '#352419', backdrop: '#0b0d10', danger: '#f2756a', radius: '4px',
    fontBody: "'IBM Plex Sans', system-ui, sans-serif", fontHead: "'IBM Plex Sans Condensed', 'IBM Plex Sans', sans-serif",
    bodySize: '13px', headSize: '12px', headWeight: '600', headStyle: 'normal', headCase: 'uppercase', headTrack: '0.09em',
  },
};

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};

/** WCAG contrast ratio of two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeMode {
  return choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice;
}

/** The tokens as CSS custom properties, for `document.documentElement.style`. */
export function cssVariables(t: ThemeTokens): Record<string, string> {
  return {
    '--bg': t.bg, '--bar': t.bar, '--panel': t.panel, '--raised': t.raised, '--field': t.field, '--line': t.line,
    '--text': t.text, '--muted': t.muted, '--faint': t.faint, '--accent': t.accent, '--accent-text': t.accentText,
    '--selected': t.selected, '--backdrop': t.backdrop, '--danger': t.danger, '--radius': t.radius,
    '--font-body': t.fontBody, '--font-head': t.fontHead, '--body-size': t.bodySize, '--head-size': t.headSize,
    '--head-weight': t.headWeight, '--head-style': t.headStyle, '--head-case': t.headCase, '--head-track': t.headTrack,
  };
}

/** App settings file, shared with any later settings: writes keep keys they don't know. */
export const SETTINGS_KEY = 'settings.json';

export interface MediaLike {
  matches: boolean;
  addEventListener(type: 'change', cb: () => void): void;
}

export interface ThemeController {
  choice(): ThemeChoice;
  mode(): ThemeMode;
  set(c: ThemeChoice): Promise<void>;
  onChange(cb: (mode: ThemeMode) => void): () => void;
}

const isChoice = (v: unknown): v is ThemeChoice => v === 'system' || v === 'light' || v === 'dark';

async function readSettings(p: Platform): Promise<Record<string, unknown>> {
  try {
    const raw = await p.appDataRead(SETTINGS_KEY);
    if (!raw) return {};
    const data: unknown = JSON.parse(new TextDecoder().decode(raw));
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Keeps the theme: the saved choice (System unless one was saved), following the computer's
 * light/dark setting live while the choice is System. `apply` runs at start and on every change
 * of the look.
 */
export async function createThemeController(p: Platform, media: MediaLike, apply: (mode: ThemeMode) => void): Promise<ThemeController> {
  const settings = await readSettings(p);
  let choice: ThemeChoice = isChoice(settings.theme) ? settings.theme : 'system';
  let mode = resolveTheme(choice, media.matches);
  const listeners = new Set<(mode: ThemeMode) => void>();
  apply(mode);

  const update = () => {
    const next = resolveTheme(choice, media.matches);
    if (next === mode) return;
    mode = next;
    apply(mode);
    listeners.forEach((cb) => cb(mode));
  };
  media.addEventListener('change', update);

  return {
    choice: () => choice,
    mode: () => mode,
    async set(c) {
      choice = c;
      update();
      const current = await readSettings(p);
      await p.appDataWrite(SETTINGS_KEY, new TextEncoder().encode(JSON.stringify({ ...current, theme: c })));
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
