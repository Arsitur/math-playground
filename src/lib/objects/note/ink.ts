import { COLORS, type Color } from '../../board/types';

/** Colours of words. They are variables of the theme, so that a note changes with it. */

export const isColor = (name: unknown): name is Color => COLORS.includes(name as Color);

export const inkStyle = (name: unknown): string => (isColor(name) ? `color: var(--c-${name})` : '');

export const markerStyle = (name: unknown): string =>
  isColor(name) ? `--marker: var(--c-${name})` : '';
