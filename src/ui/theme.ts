import type { SettingsStore, ThemeChoice } from '../settings/settings';

export type { ThemeChoice };

export type ThemeMode = 'light' | 'dark';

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
  /** What only the GM sees. */
  gm: string;
  accent: string;
  accentText: string;
  /** Background of the selected tool, row or chip. */
  selected: string;
  /** Behind the map. */
  backdrop: string;
  /** The line round what is picked on the map, and the edge under it: one of the two shows on any ground. */
  mark: string;
  markEdge: string;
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
    text: '#2a2119', muted: '#6a5944', faint: '#6d5c46', gm: '#6b32ad', accent: '#9c2e1b', accentText: '#fbf5e8',
    selected: '#ecd8b8', backdrop: '#d8ccb0', mark: '#9c2e1b', markEdge: '#ffffff', danger: '#a3261b', radius: '3px',
    fontBody: "'Source Sans 3', system-ui, sans-serif", fontHead: "'EB Garamond', Georgia, serif",
    bodySize: '14px', headSize: '20px', headWeight: '600', headStyle: 'italic', headCase: 'none', headTrack: '0',
  },
  dark: {
    bg: '#121418', bar: '#15181c', panel: '#181b20', raised: '#22262d', field: '#101215', line: '#2c3139',
    text: '#e8eaed', muted: '#9ba4af', faint: '#8a939f', gm: '#c19df2', accent: '#f08c4e', accentText: '#1c1007',
    selected: '#352419', backdrop: '#0b0d10', mark: '#f39a62', markEdge: '#000000', danger: '#f2756a', radius: '4px',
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
    '--text': t.text, '--muted': t.muted, '--faint': t.faint, '--gm': t.gm, '--accent': t.accent, '--accent-text': t.accentText,
    '--selected': t.selected, '--backdrop': t.backdrop, '--danger': t.danger, '--radius': t.radius,
    '--font-body': t.fontBody, '--font-head': t.fontHead, '--body-size': t.bodySize, '--head-size': t.headSize,
    '--head-weight': t.headWeight, '--head-style': t.headStyle, '--head-case': t.headCase, '--head-track': t.headTrack,
  };
}

export interface MediaLike {
  matches: boolean;
  addEventListener(type: 'change', cb: () => void): void;
}

export interface ThemeController {
  choice(): ThemeChoice;
  mode(): ThemeMode;
  /** Resolves false when the choice couldn't be saved. */
  set(c: ThemeChoice): Promise<boolean>;
  onChange(cb: (mode: ThemeMode) => void): () => void;
}

/**
 * Keeps the theme: the saved choice (System unless one was saved), following the computer's
 * light/dark setting live while the choice is System. `apply` runs at start and on every change
 * of the look.
 */
export function createThemeController(settings: SettingsStore, media: MediaLike, apply: (mode: ThemeMode) => void): ThemeController {
  const choice = () => settings.get().theme;
  let mode = resolveTheme(choice(), media.matches);
  const listeners = new Set<(mode: ThemeMode) => void>();
  apply(mode);

  const update = () => {
    const next = resolveTheme(choice(), media.matches);
    if (next === mode) return;
    mode = next;
    apply(mode);
    listeners.forEach((cb) => cb(mode));
  };
  media.addEventListener('change', update);
  settings.onChange((_s, changed) => { if (changed.has('theme')) update(); });

  return {
    choice,
    mode: () => mode,
    set: (c) => settings.set({ theme: c }),
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

/** Puts one look's colours and type onto the page. */
export function applyTheme(mode: ThemeMode): void {
  const html = document.documentElement;
  html.dataset.theme = mode;
  for (const [k, v] of Object.entries(cssVariables(THEMES[mode]))) html.style.setProperty(k, v);
}
