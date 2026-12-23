import { board } from '../board/current.svelte';
import { isColor } from './actions';

const KEY = 'math-playground:inks';
type Name = keyof typeof board.inks;
const NAMES = Object.keys(board.inks) as Name[];

/** Picks up the pens as they were left last time. */
export function recallInks(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const name of NAMES) {
      const ink = saved[name] as { color?: unknown; size?: unknown } | undefined;
      if (isColor(ink?.color)) board.inks[name].color = ink.color;
      const size = ink?.size;
      if (typeof size === 'number' && size > 0 && size < 500) board.inks[name].size = size;
    }
  } catch {
    // nothing saved, or storage is off: the pens start out as new
  }
}

/** Remembers the pens. Reads them, so an effect that calls this follows them. */
export function keepInks(): void {
  const inks = Object.fromEntries(
    NAMES.map((name) => [name, { color: board.inks[name].color, size: board.inks[name].size }])
  );
  try {
    localStorage.setItem(KEY, JSON.stringify(inks));
  } catch {
    // storage is off: they are as new next time
  }
}
