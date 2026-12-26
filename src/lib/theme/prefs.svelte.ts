import { COLORS, type Color } from '../board/types';
import { theme, type ThemeName } from './theme.svelte';

export type ThemeMode = 'night' | 'paper' | 'system';
export type CanvasGrid = 'dots' | 'grid' | 'none';
export type NoteFont = 'serif' | 'sans' | 'hand';

export interface ThemePreset {
  id: string;
  label: string;
  base: ThemeName;
  paper: string;
  accent: string;
  palette?: Partial<Record<Color, string>>;
}

/** Curated, accessible presets (neutral surfaces, crisp math contrast). */
export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'default-night',
    label: 'Default Night',
    base: 'night',
    paper: '#0f1012',
    accent: '#58c4dd'
  },
  {
    id: 'default-paper',
    label: 'Default Paper',
    base: 'paper',
    paper: '#ffffff',
    accent: '#1b7a99'
  },
  {
    id: 'slate',
    label: 'Slate Minimal',
    base: 'night',
    paper: '#11161d',
    accent: '#7aa2f7',
    palette: { blue: '#7aa2f7', teal: '#5ec2b7', green: '#9ece6a', orange: '#ff9e64', red: '#f7768e', purple: '#bb9af7' }
  },
  {
    id: 'warm-paper',
    label: 'Warm Paper',
    base: 'paper',
    paper: '#fbf7f0',
    accent: '#b45309',
    palette: { ink: '#292524', blue: '#1d6f8a', teal: '#0f766e', orange: '#b45309', red: '#b91c1c' }
  },
  {
    id: 'solarized',
    label: 'Solarized Dark',
    base: 'night',
    paper: '#002b36',
    accent: '#2aa198',
    palette: {
      ink: '#eee8d5',
      blue: '#268bd2',
      teal: '#2aa198',
      green: '#859900',
      yellow: '#b58900',
      orange: '#cb4b16',
      red: '#dc322f',
      pink: '#d33682',
      purple: '#6c71c4'
    }
  },
  {
    id: 'chalk',
    label: 'Chalk Board',
    base: 'night',
    paper: '#1c2421',
    accent: '#7fd1ae',
    palette: { ink: '#f2f0e6', blue: '#7cc6fe', teal: '#7fd1ae', yellow: '#f7dc6f', pink: '#f194b4' }
  }
];

export interface PrefsState {
  themeMode: ThemeMode;
  preset: string;
  accent: string | null;
  paper: string | null;
  palette: Partial<Record<Color, string>>;
  canvasGrid: CanvasGrid;
  defaultFont: NoteFont;
  defaultNoteSize: number;
  snapGuides: boolean;
  toolbarIdleMs: number;
}

const KEY = 'math-playground:prefs:v1';

export const DEFAULT_PREFS: PrefsState = {
  themeMode: 'night',
  preset: 'default-night',
  accent: null,
  paper: null,
  palette: {},
  canvasGrid: 'dots',
  defaultFont: 'serif',
  defaultNoteSize: 22,
  snapGuides: true,
  toolbarIdleMs: 1500
};

/** Parses stored prefs JSON safely, falling back field-by-field to defaults. */
export function parsePrefs(raw: string | null | undefined): PrefsState {
  if (!raw) return { ...DEFAULT_PREFS, palette: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<PrefsState>;
    const themeMode: ThemeMode =
      parsed.themeMode === 'paper' || parsed.themeMode === 'system' || parsed.themeMode === 'night'
        ? parsed.themeMode
        : DEFAULT_PREFS.themeMode;
    const canvasGrid: CanvasGrid =
      parsed.canvasGrid === 'grid' || parsed.canvasGrid === 'none' || parsed.canvasGrid === 'dots'
        ? parsed.canvasGrid
        : DEFAULT_PREFS.canvasGrid;
    const defaultFont: NoteFont =
      parsed.defaultFont === 'sans' || parsed.defaultFont === 'hand' || parsed.defaultFont === 'serif'
        ? parsed.defaultFont
        : DEFAULT_PREFS.defaultFont;
    const defaultNoteSize =
      typeof parsed.defaultNoteSize === 'number' && parsed.defaultNoteSize >= 12 && parsed.defaultNoteSize <= 64
        ? parsed.defaultNoteSize
        : DEFAULT_PREFS.defaultNoteSize;
    const toolbarIdleMs =
      typeof parsed.toolbarIdleMs === 'number' && parsed.toolbarIdleMs >= 0 && parsed.toolbarIdleMs <= 10_000
        ? parsed.toolbarIdleMs
        : DEFAULT_PREFS.toolbarIdleMs;
    const palette: Partial<Record<Color, string>> = {};
    if (parsed.palette && typeof parsed.palette === 'object') {
      for (const c of COLORS) {
        const value = (parsed.palette as Record<string, unknown>)[c];
        if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) palette[c] = value;
      }
    }
    const accent = typeof parsed.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accent) ? parsed.accent : null;
    const paper = typeof parsed.paper === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.paper) ? parsed.paper : null;
    return {
      themeMode,
      preset: typeof parsed.preset === 'string' ? parsed.preset : DEFAULT_PREFS.preset,
      accent,
      paper,
      palette,
      canvasGrid,
      defaultFont,
      defaultNoteSize,
      snapGuides: typeof parsed.snapGuides === 'boolean' ? parsed.snapGuides : DEFAULT_PREFS.snapGuides,
      toolbarIdleMs
    };
  } catch {
    return { ...DEFAULT_PREFS, palette: {} };
  }
}

function hexToRgbTriplet(hex: string): string | null {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
  if (!m) return null;
  return `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}`;
}

function resolveTheme(mode: ThemeMode): ThemeName {
  if (mode !== 'system') return mode;
  if (typeof window === 'undefined' || !window.matchMedia) return 'night';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'night';
}

function readStored(): PrefsState {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS, palette: {} };
    const raw = localStorage.getItem(KEY);
    if (raw) return parsePrefs(raw);
    // Respect prior theme selection on upgrade from v0.1.0-beta.1.
    const legacy = localStorage.getItem('math-playground:theme');
    if (legacy === 'paper') return { ...DEFAULT_PREFS, themeMode: 'paper', preset: 'default-paper', palette: {} };
  } catch {
    // Ignore storage errors in private windows.
  }
  return { ...DEFAULT_PREFS, palette: {} };
}

class Prefs {
  themeMode = $state<ThemeMode>('night');
  preset = $state<string>('default-night');
  accent = $state<string | null>(null);
  paper = $state<string | null>(null);
  palette = $state<Partial<Record<Color, string>>>({});
  canvasGrid = $state<CanvasGrid>('dots');
  defaultFont = $state<NoteFont>('serif');
  defaultNoteSize = $state<number>(22);
  snapGuides = $state<boolean>(true);
  toolbarIdleMs = $state<number>(1500);

  #mediaStop: (() => void) | null = null;

  constructor() {
    const initial = readStored();
    this.#load(initial);
    if (typeof document !== 'undefined') {
      this.apply();
      this.#watchSystem();
    }
  }

  #load(next: PrefsState) {
    this.themeMode = next.themeMode;
    this.preset = next.preset;
    this.accent = next.accent;
    this.paper = next.paper;
    this.palette = { ...next.palette };
    this.canvasGrid = next.canvasGrid;
    this.defaultFont = next.defaultFont;
    this.defaultNoteSize = next.defaultNoteSize;
    this.snapGuides = next.snapGuides;
    this.toolbarIdleMs = next.toolbarIdleMs;
  }

  #save() {
    try {
      const snapshot: PrefsState = {
        themeMode: this.themeMode,
        preset: this.preset,
        accent: this.accent,
        paper: this.paper,
        palette: { ...this.palette },
        canvasGrid: this.canvasGrid,
        defaultFont: this.defaultFont,
        defaultNoteSize: this.defaultNoteSize,
        snapGuides: this.snapGuides,
        toolbarIdleMs: this.toolbarIdleMs
      };
      localStorage.setItem(KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage errors.
    }
  }

  #watchSystem() {
    this.#mediaStop?.();
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      if (this.themeMode === 'system') this.apply();
    };
    mq.addEventListener?.('change', onChange);
    this.#mediaStop = () => mq.removeEventListener?.('change', onChange);
  }

  /** Applies CSS variables onto `document.documentElement` and refreshes canvas colors. */
  apply() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const base = resolveTheme(this.themeMode);
    theme.set(base);

    // Clear overrides before re-applying active ones.
    root.style.removeProperty('--accent');
    root.style.removeProperty('--paper');
    root.style.removeProperty('--grid');
    root.style.removeProperty('--grid-strong');
    for (const c of COLORS) root.style.removeProperty(`--c-${c}`);

    if (this.paper) root.style.setProperty('--paper', this.paper);
    for (const c of COLORS) {
      const hex = this.palette[c];
      if (hex) root.style.setProperty(`--c-${c}`, hex);
    }
    if (this.accent) {
      root.style.setProperty('--accent', this.accent);
      const rgb = hexToRgbTriplet(this.accent);
      if (rgb) {
        root.style.setProperty('--grid', `rgb(${rgb} / 0.16)`);
        root.style.setProperty('--grid-strong', `rgb(${rgb} / 0.34)`);
      }
    }
    theme.refresh();
    this.#save();
  }

  setThemeMode(mode: ThemeMode) {
    this.themeMode = mode;
    if (mode === 'paper' && this.preset === 'default-night') {
      this.preset = 'default-paper';
      this.paper = null;
      this.accent = null;
      this.palette = {};
    } else if (mode === 'night' && this.preset === 'default-paper') {
      this.preset = 'default-night';
      this.paper = null;
      this.accent = null;
      this.palette = {};
    }
    this.apply();
  }

  applyPreset(id: string) {
    const preset = THEME_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    this.preset = preset.id;
    this.themeMode = preset.base;
    this.paper = id === 'default-night' || id === 'default-paper' ? null : preset.paper;
    this.accent = id === 'default-night' || id === 'default-paper' ? null : preset.accent;
    this.palette = preset.palette ? { ...preset.palette } : {};
    this.apply();
  }

  setAccent(hex: string | null) {
    this.accent = hex;
    this.preset = 'custom';
    this.apply();
  }

  setPaper(hex: string | null) {
    this.paper = hex;
    this.preset = 'custom';
    this.apply();
  }

  setPaletteColor(color: Color, hex: string) {
    this.palette = { ...this.palette, [color]: hex };
    this.preset = 'custom';
    this.apply();
  }

  resetColors() {
    const base = resolveTheme(this.themeMode);
    this.preset = base === 'paper' ? 'default-paper' : 'default-night';
    this.accent = null;
    this.paper = null;
    this.palette = {};
    this.apply();
  }

  update(patch: Partial<Pick<PrefsState, 'canvasGrid' | 'defaultFont' | 'defaultNoteSize' | 'snapGuides' | 'toolbarIdleMs'>>) {
    Object.assign(this, patch);
    this.#save();
  }

  resetAll() {
    this.#load({ ...DEFAULT_PREFS, palette: {} });
    this.apply();
  }
}

export const prefs = new Prefs();
