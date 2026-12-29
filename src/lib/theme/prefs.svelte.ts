import { COLORS, type Color } from '../board/types';
import { theme, type ThemeName } from './theme.svelte';

export type ThemeMode = 'night' | 'paper' | 'system';
export type CanvasGrid = 'dots' | 'grid' | 'none';
export type NoteFont = 'serif' | 'sans' | 'hand';
export type EraserMode = 'partial' | 'stroke';
export type HoldShapeKind = 'line' | 'rectangle' | 'circle' | 'ellipse' | 'triangle' | 'wave';
export type AiProviderPref = 'none' | 'local' | 'openai' | 'gemini' | 'anthropic';

export interface AiCloudModels {
  openai: string;
  gemini: string;
  anthropic: string;
}

export const DEFAULT_AI_LOCAL_URL = 'http://localhost:11434/v1/chat/completions';
export const DEFAULT_AI_LOCAL_MODEL = 'qwen2.5vl:7b';
export const DEFAULT_AI_CLOUD_MODELS: Readonly<AiCloudModels> = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-sonnet-4-20250514'
};

export const HOLD_SHAPE_KINDS: readonly HoldShapeKind[] = [
  'line',
  'rectangle',
  'circle',
  'ellipse',
  'triangle',
  'wave'
];

export const DEFAULT_HOLD_SHAPES: Readonly<Record<HoldShapeKind, boolean>> = {
  line: true,
  rectangle: true,
  circle: true,
  ellipse: true,
  triangle: true,
  wave: true
};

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

export const DEFAULT_COLOR_ORDER: readonly Color[] = [
  'ink',
  'blue',
  'teal',
  'green',
  'orange',
  'red',
  'yellow',
  'pink',
  'purple',
  'gray'
];

export interface PrefsState {
  themeMode: ThemeMode;
  preset: string;
  accent: string | null;
  paper: string | null;
  palette: Partial<Record<Color, string>>;
  colorOrder: Color[];
  toolbarColorCount: number;
  showToolbarColors: boolean;
  hiddenTools: string[];
  canvasGrid: CanvasGrid;
  defaultFont: NoteFont;
  defaultNoteSize: number;
  snapGuides: boolean;
  toolbarIdleMs: number;
  diskSyncDelayMs: number;
  syncFollowCamera: boolean;
  eraserMode: EraserMode;
  holdToShape: boolean;
  holdShapes: Record<HoldShapeKind, boolean>;
  shortcuts: Record<string, string>;
  aiProvider: AiProviderPref;
  aiLocalUrl: string;
  aiLocalModel: string;
  aiCloudModel: AiCloudModels;
}

const KEY = 'math-playground:prefs:v1';

export const DEFAULT_PREFS: PrefsState = {
  themeMode: 'night',
  preset: 'default-night',
  accent: null,
  paper: null,
  palette: {},
  colorOrder: [...DEFAULT_COLOR_ORDER],
  toolbarColorCount: 5,
  showToolbarColors: true,
  hiddenTools: [],
  canvasGrid: 'dots',
  defaultFont: 'serif',
  defaultNoteSize: 22,
  snapGuides: true,
  toolbarIdleMs: 1500,
  diskSyncDelayMs: 3000,
  syncFollowCamera: true,
  eraserMode: 'partial',
  holdToShape: true,
  holdShapes: { ...DEFAULT_HOLD_SHAPES },
  shortcuts: {},
  aiProvider: 'none',
  aiLocalUrl: DEFAULT_AI_LOCAL_URL,
  aiLocalModel: DEFAULT_AI_LOCAL_MODEL,
  aiCloudModel: { ...DEFAULT_AI_CLOUD_MODELS }
};

function normalizeColorOrder(raw: unknown): Color[] {
  const seen = new Set<Color>();
  const out: Color[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (COLORS.includes(item as Color) && !seen.has(item as Color)) {
        seen.add(item as Color);
        out.push(item as Color);
      }
    }
  }
  for (const c of DEFAULT_COLOR_ORDER) {
    if (!seen.has(c)) out.push(c);
  }
  return out;
}

function freshDefaults(): PrefsState {
  return {
    ...DEFAULT_PREFS,
    palette: {},
    colorOrder: [...DEFAULT_COLOR_ORDER],
    hiddenTools: [],
    holdShapes: { ...DEFAULT_HOLD_SHAPES },
    shortcuts: {},
    aiCloudModel: { ...DEFAULT_AI_CLOUD_MODELS }
  };
}

/** Parses stored prefs JSON safely, falling back field-by-field to defaults. */
export function parsePrefs(raw: string | null | undefined): PrefsState {
  if (!raw) return freshDefaults();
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
    const toolbarColorCount =
      typeof parsed.toolbarColorCount === 'number' && Number.isFinite(parsed.toolbarColorCount)
        ? Math.min(10, Math.max(1, Math.round(parsed.toolbarColorCount)))
        : DEFAULT_PREFS.toolbarColorCount;
    const diskSyncDelayMs =
      typeof parsed.diskSyncDelayMs === 'number' && parsed.diskSyncDelayMs >= 500 && parsed.diskSyncDelayMs <= 30_000
        ? parsed.diskSyncDelayMs
        : DEFAULT_PREFS.diskSyncDelayMs;
    const hiddenTools = Array.isArray(parsed.hiddenTools)
      ? [...new Set(parsed.hiddenTools.filter((t): t is string => typeof t === 'string'))]
      : [];
    const palette: Partial<Record<Color, string>> = {};
    if (parsed.palette && typeof parsed.palette === 'object') {
      for (const c of COLORS) {
        const value = (parsed.palette as Record<string, unknown>)[c];
        if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) palette[c] = value;
      }
    }
    const accent = typeof parsed.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accent) ? parsed.accent : null;
    const paper = typeof parsed.paper === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.paper) ? parsed.paper : null;
    const syncFollowCamera =
      typeof parsed.syncFollowCamera === 'boolean'
        ? parsed.syncFollowCamera
        : DEFAULT_PREFS.syncFollowCamera;
    const eraserMode: EraserMode =
      parsed.eraserMode === 'stroke' || parsed.eraserMode === 'partial'
        ? parsed.eraserMode
        : DEFAULT_PREFS.eraserMode;
    const holdShapes: Record<HoldShapeKind, boolean> = { ...DEFAULT_HOLD_SHAPES };
    if (parsed.holdShapes && typeof parsed.holdShapes === 'object' && !Array.isArray(parsed.holdShapes)) {
      for (const kind of HOLD_SHAPE_KINDS) {
        const value = (parsed.holdShapes as Record<string, unknown>)[kind];
        if (typeof value === 'boolean') holdShapes[kind] = value;
      }
    }
    const shortcuts: Record<string, string> = {};
    if (parsed.shortcuts && typeof parsed.shortcuts === 'object' && !Array.isArray(parsed.shortcuts)) {
      for (const [id, value] of Object.entries(parsed.shortcuts as Record<string, unknown>)) {
        if (id.trim().length > 0 && typeof value === 'string') {
          const combo = value.trim().toLowerCase();
          if (combo.length > 0 && combo.length <= 40) shortcuts[id] = combo;
        }
      }
    }
    const aiProvider: AiProviderPref =
      parsed.aiProvider === 'local' ||
      parsed.aiProvider === 'openai' ||
      parsed.aiProvider === 'gemini' ||
      parsed.aiProvider === 'anthropic' ||
      parsed.aiProvider === 'none'
        ? parsed.aiProvider
        : DEFAULT_PREFS.aiProvider;
    let aiLocalUrl = DEFAULT_AI_LOCAL_URL;
    if (typeof parsed.aiLocalUrl === 'string' && parsed.aiLocalUrl.trim().length > 0) {
      try {
        const u = new URL(parsed.aiLocalUrl.trim());
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          aiLocalUrl = parsed.aiLocalUrl.trim();
        }
      } catch {
        // Keep safe default on invalid URL.
      }
    }
    const aiLocalModel =
      typeof parsed.aiLocalModel === 'string' && parsed.aiLocalModel.trim().length > 0
        ? parsed.aiLocalModel.trim()
        : DEFAULT_AI_LOCAL_MODEL;
    const aiCloudModel: AiCloudModels = { ...DEFAULT_AI_CLOUD_MODELS };
    if (parsed.aiCloudModel && typeof parsed.aiCloudModel === 'object' && !Array.isArray(parsed.aiCloudModel)) {
      for (const key of ['openai', 'gemini', 'anthropic'] as const) {
        const value: unknown = parsed.aiCloudModel[key];
        if (typeof value === 'string' && value.trim().length > 0) {
          aiCloudModel[key] = value.trim();
        }
      }
    }
    return {
      themeMode,
      preset: typeof parsed.preset === 'string' ? parsed.preset : DEFAULT_PREFS.preset,
      accent,
      paper,
      palette,
      colorOrder: normalizeColorOrder(parsed.colorOrder),
      toolbarColorCount,
      showToolbarColors:
        typeof parsed.showToolbarColors === 'boolean'
          ? parsed.showToolbarColors
          : DEFAULT_PREFS.showToolbarColors,
      hiddenTools,
      canvasGrid,
      defaultFont,
      defaultNoteSize,
      snapGuides: typeof parsed.snapGuides === 'boolean' ? parsed.snapGuides : DEFAULT_PREFS.snapGuides,
      toolbarIdleMs,
      diskSyncDelayMs,
      syncFollowCamera,
      eraserMode,
      holdToShape: typeof parsed.holdToShape === 'boolean' ? parsed.holdToShape : DEFAULT_PREFS.holdToShape,
      holdShapes,
      shortcuts,
      aiProvider,
      aiLocalUrl,
      aiLocalModel,
      aiCloudModel
    };
  } catch {
    return freshDefaults();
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
    if (typeof localStorage === 'undefined') return freshDefaults();
    const raw = localStorage.getItem(KEY);
    if (raw) return parsePrefs(raw);
    // Respect prior theme selection on upgrade from v0.1.0-beta.1.
    const legacy = localStorage.getItem('math-playground:theme');
    if (legacy === 'paper') return { ...freshDefaults(), themeMode: 'paper', preset: 'default-paper' };
  } catch {
    // Ignore storage errors in private windows.
  }
  return freshDefaults();
}

class Prefs {
  themeMode = $state<ThemeMode>('night');
  preset = $state<string>('default-night');
  accent = $state<string | null>(null);
  paper = $state<string | null>(null);
  palette = $state<Partial<Record<Color, string>>>({});
  colorOrder = $state<Color[]>([...DEFAULT_COLOR_ORDER]);
  toolbarColorCount = $state<number>(5);
  showToolbarColors = $state<boolean>(true);
  hiddenTools = $state<string[]>([]);
  canvasGrid = $state<CanvasGrid>('dots');
  defaultFont = $state<NoteFont>('serif');
  defaultNoteSize = $state<number>(22);
  snapGuides = $state<boolean>(true);
  toolbarIdleMs = $state<number>(1500);
  diskSyncDelayMs = $state<number>(3000);
  syncFollowCamera = $state<boolean>(true);
  eraserMode = $state<EraserMode>('partial');
  holdToShape = $state<boolean>(true);
  holdShapes = $state<Record<HoldShapeKind, boolean>>({ ...DEFAULT_HOLD_SHAPES });
  shortcuts = $state<Record<string, string>>({});
  aiProvider = $state<AiProviderPref>('none');
  aiLocalUrl = $state<string>(DEFAULT_AI_LOCAL_URL);
  aiLocalModel = $state<string>(DEFAULT_AI_LOCAL_MODEL);
  aiCloudModel = $state<AiCloudModels>({ ...DEFAULT_AI_CLOUD_MODELS });
  /** Updated on every save so Settings can flash a quiet auto-saved indicator. */
  savedAt = $state<number>(0);

  #mediaStop: (() => void) | null = null;
  #booting = true;

  constructor() {
    const initial = readStored();
    this.#load(initial);
    if (typeof document !== 'undefined') {
      this.apply();
      this.#watchSystem();
    }
    this.#booting = false;
  }

  #load(next: PrefsState) {
    this.themeMode = next.themeMode;
    this.preset = next.preset;
    this.accent = next.accent;
    this.paper = next.paper;
    this.palette = { ...next.palette };
    this.colorOrder = [...next.colorOrder];
    this.toolbarColorCount = next.toolbarColorCount;
    this.showToolbarColors = next.showToolbarColors;
    this.hiddenTools = [...next.hiddenTools];
    this.canvasGrid = next.canvasGrid;
    this.defaultFont = next.defaultFont;
    this.defaultNoteSize = next.defaultNoteSize;
    this.snapGuides = next.snapGuides;
    this.toolbarIdleMs = next.toolbarIdleMs;
    this.diskSyncDelayMs = next.diskSyncDelayMs;
    this.syncFollowCamera = next.syncFollowCamera;
    this.eraserMode = next.eraserMode;
    this.holdToShape = next.holdToShape;
    this.holdShapes = { ...next.holdShapes };
    this.shortcuts = { ...next.shortcuts };
    this.aiProvider = next.aiProvider;
    this.aiLocalUrl = next.aiLocalUrl;
    this.aiLocalModel = next.aiLocalModel;
    this.aiCloudModel = { ...next.aiCloudModel };
  }

  #save() {
    try {
      const snapshot: PrefsState = {
        themeMode: this.themeMode,
        preset: this.preset,
        accent: this.accent,
        paper: this.paper,
        palette: { ...this.palette },
        colorOrder: [...this.colorOrder],
        toolbarColorCount: this.toolbarColorCount,
        showToolbarColors: this.showToolbarColors,
        hiddenTools: [...this.hiddenTools],
        canvasGrid: this.canvasGrid,
        defaultFont: this.defaultFont,
        defaultNoteSize: this.defaultNoteSize,
        snapGuides: this.snapGuides,
        toolbarIdleMs: this.toolbarIdleMs,
        diskSyncDelayMs: this.diskSyncDelayMs,
        syncFollowCamera: this.syncFollowCamera,
        eraserMode: this.eraserMode,
        holdToShape: this.holdToShape,
        holdShapes: { ...this.holdShapes },
        shortcuts: { ...this.shortcuts },
        aiProvider: this.aiProvider,
        aiLocalUrl: this.aiLocalUrl,
        aiLocalModel: this.aiLocalModel,
        aiCloudModel: { ...this.aiCloudModel }
      };
      localStorage.setItem(KEY, JSON.stringify(snapshot));
      if (!this.#booting) this.savedAt = Date.now();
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

  moveColor(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return;
    if (fromIndex < 0 || fromIndex >= this.colorOrder.length) return;
    const clamped = Math.max(0, Math.min(this.colorOrder.length - 1, toIndex));
    const next = [...this.colorOrder];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(clamped, 0, moved);
    this.colorOrder = next;
    this.#save();
  }

  setToolbarColors(show: boolean, count?: number) {
    this.showToolbarColors = show;
    if (count !== undefined) {
      this.toolbarColorCount = Math.min(10, Math.max(1, Math.round(count)));
    }
    this.#save();
  }

  toggleTool(id: string) {
    const has = this.hiddenTools.includes(id);
    this.hiddenTools = has
      ? this.hiddenTools.filter((t) => t !== id)
      : [...this.hiddenTools, id];
    this.#save();
  }

  toggleHoldShape(kind: HoldShapeKind) {
    this.holdShapes = { ...this.holdShapes, [kind]: !this.holdShapes[kind] };
    this.#save();
  }

  setShortcut(id: string, combo: string) {
    const clean = combo.trim().toLowerCase();
    if (!id.trim() || !clean) return;
    this.shortcuts = { ...this.shortcuts, [id]: clean };
    this.#save();
  }

  resetShortcut(id: string) {
    if (!(id in this.shortcuts)) return;
    const next = { ...this.shortcuts };
    delete next[id];
    this.shortcuts = next;
    this.#save();
  }

  resetAllShortcuts() {
    if (Object.keys(this.shortcuts).length === 0) return;
    this.shortcuts = {};
    this.#save();
  }

  update(
    patch: Partial<
      Pick<
        PrefsState,
        | 'canvasGrid'
        | 'defaultFont'
        | 'defaultNoteSize'
        | 'snapGuides'
        | 'toolbarIdleMs'
        | 'diskSyncDelayMs'
        | 'syncFollowCamera'
        | 'eraserMode'
        | 'holdToShape'
        | 'aiProvider'
        | 'aiLocalUrl'
        | 'aiLocalModel'
        | 'aiCloudModel'
      >
    >
  ) {
    if (patch.aiLocalUrl !== undefined) {
      try {
        const u = new URL(patch.aiLocalUrl.trim());
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          this.aiLocalUrl = patch.aiLocalUrl.trim();
        }
      } catch {
        // Ignore invalid local endpoint URL updates.
      }
      const { aiLocalUrl: _skip, ...rest } = patch;
      patch = rest;
    }
    if (patch.aiCloudModel !== undefined) {
      this.aiCloudModel = {
        openai: patch.aiCloudModel.openai?.trim() || this.aiCloudModel.openai,
        gemini: patch.aiCloudModel.gemini?.trim() || this.aiCloudModel.gemini,
        anthropic: patch.aiCloudModel.anthropic?.trim() || this.aiCloudModel.anthropic
      };
      const { aiCloudModel: _skip, ...rest } = patch;
      patch = rest;
    }
    if (patch.aiLocalModel !== undefined) {
      const trimmed = patch.aiLocalModel.trim();
      if (trimmed) this.aiLocalModel = trimmed;
      const { aiLocalModel: _skip, ...rest } = patch;
      patch = rest;
    }
    Object.assign(this, patch);
    this.#save();
  }

  resetAll() {
    this.#load(freshDefaults());
    this.apply();
  }
}

export const prefs = new Prefs();
