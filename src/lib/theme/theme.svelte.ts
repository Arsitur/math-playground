import { COLORS, type Color } from '../board/types';

export type ThemeName = 'night' | 'paper';

/** Colours as real values, for canvases. Read `theme.colors` inside an effect to follow changes. */
export interface Colors extends Record<Color, string> {
  paper: string;
  dot: string;
  surface: string;
  line: string;
  muted: string;
  faint: string;
  accent: string;
  grid: string;
  gridStrong: string;
}

const KEY = 'math-playground:theme';

function saved(): ThemeName {
  try {
    return localStorage.getItem(KEY) === 'paper' ? 'paper' : 'night';
  } catch {
    return 'night';
  }
}

function readColors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const get = (name: string) => css.getPropertyValue(name).trim();
  const named = Object.fromEntries(COLORS.map((c) => [c, get(`--c-${c}`)])) as Record<Color, string>;
  return {
    ...named,
    paper: get('--paper'),
    dot: get('--dot'),
    surface: get('--surface'),
    line: get('--line'),
    muted: get('--muted'),
    faint: get('--faint'),
    accent: get('--accent') || named.blue,
    grid: get('--grid'),
    gridStrong: get('--grid-strong')
  };
}

class Theme {
  name = $state<ThemeName>('night');
  colors = $state.raw<Colors>({} as Colors);

  constructor() {
    if (typeof document === 'undefined') return;
    this.set(saved());
  }

  set(name: ThemeName) {
    document.documentElement.dataset.theme = name;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', name === 'night' ? '#0f1012' : '#ffffff');
    this.name = name;
    this.colors = readColors();
    try {
      localStorage.setItem(KEY, name);
    } catch {
      // private windows: the choice just does not stick
    }
  }

  refresh() {
    if (typeof document === 'undefined') return;
    this.colors = readColors();
  }

  toggle() {
    this.set(this.name === 'night' ? 'paper' : 'night');
  }
}

export const theme = new Theme();

/** CSS colour of a palette name. Follows the theme by itself. */
export const cssColor = (c: Color | undefined): string => `var(--c-${c ?? 'ink'})`;
