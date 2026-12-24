import type { Colors } from '../../theme/theme.svelte';
import type { ToolName } from '../store.svelte';
import type { Camera, Point } from '../types';

export type PointerKind = 'mouse' | 'pen' | 'touch';

/** One reading of a pointer. */
export interface Sample extends Point {
  /** 0 to 1; 0.5 for a mouse. */
  pressure: number;
}

/** What a tool is told about the pointer. Moves come at most once per frame. */
export interface Press {
  /** On the board. */
  at: Point;
  /** On the screen, in CSS pixels from the corner of the board. */
  screen: Point;
  kind: PointerKind;
  /** Everything the pointer went through since the last call, on the board, oldest first. */
  samples: readonly Sample[];
  /** Where it will probably be next. Only for drawing ahead. */
  ahead: readonly Point[];
  /** 2 for the second click of a double click. */
  clicks: number;
  shift: boolean;
  /** Turns snapping off. */
  alt: boolean;
  /** ctrl, or cmd on a Mac. */
  mod: boolean;
  /** What was under the pointer when it went down. */
  on: Under;
}

/** What the page has under the pointer. */
export interface Under {
  /** The object it belongs to. */
  object: string | null;
  /** The idea whose title it is. */
  title: string | null;
}

export const NOTHING: Under = { object: null, title: null };

/**
 * Read off the way that an event takes through the page. Whoever got the event first may have
 * taken the element off the page by now; its way is still the one it took.
 */
export function underOf(path: readonly EventTarget[]): Under {
  const find = (name: 'object' | 'ideaTitle') => {
    for (const e of path) {
      const found = e instanceof HTMLElement ? e.dataset[name] : undefined;
      if (found) return found;
    }
    return null;
  };
  return { object: find('object'), title: find('ideaTitle') };
}

/**
 * What the pointer does while a tool is active. The board takes care of panning, zooming, palms
 * and extra fingers, and only passes on what is meant for the tool; when a press turns out to be
 * something else (a pinch), the tool is asked to `cancel`.
 */
export interface Tool {
  readonly name: ToolName;
  /** A CSS cursor. Read again on every move. */
  readonly cursor: string;
  down(press: Press): void;
  move(press: Press): void;
  up(press: Press): void;
  /** Forget the press as if it had never happened. */
  cancel(): void;
  /** Moves without pressing; null when the pointer leaves. */
  hover?(press: Press | null): void;
  /** Draws on top of the board in CSS pixels. `ask` for a frame when it changes. */
  paint?(ctx: CanvasRenderingContext2D, camera: Camera, colors: Colors): void;
  /** Called when another tool is chosen. */
  leave?(): void;
}

/** How far a pointer may drift before a press counts as a drag, in CSS pixels. */
export const slopOf = (kind: PointerKind): number => (kind === 'mouse' ? 3 : kind === 'pen' ? 5 : 9);

/** How far off a click may be and still hit something, in CSS pixels. */
export const reachOf = (kind: PointerKind): number => (kind === 'mouse' ? 5 : kind === 'pen' ? 8 : 14);
