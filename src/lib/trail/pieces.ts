import type { Piece } from '../ui/excerpt';
import { markup } from '../ui/math/render';

/** Text with formulas between dollars, cut into words and formulas. */
export function piecesOf(text: string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const found of text.matchAll(/\$\$([^$]+)\$\$|\$([^$]+)\$/g)) {
    if (found.index > at) pieces.push({ text: text.slice(at, found.index), math: false, hit: false });
    pieces.push({ text: found[1] ?? found[2], math: true, hit: false });
    at = found.index + found[0].length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), math: false, hit: false });
  return pieces;
}

/** A formula as HTML, or null when it cannot be drawn: anything may stand on a board. */
export function drawn(latex: string): string | null {
  try {
    return markup(latex, false);
  } catch {
    return null;
  }
}
