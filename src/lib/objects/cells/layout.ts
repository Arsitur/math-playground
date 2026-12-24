import type { Point } from '../../board/types';

/*
 * Where the grids stand: next to one another as one writes a product, each under its formula. All
 * sizes are for an object that has not been made larger or smaller by hand.
 */

/** A cell that has room for a number. */
const CELL = 40;
/** So many of them in a row are as wide as larger matrices are as well. */
const FEW = 8;
/** A column of a thousand numbers has to be wide enough to be seen. */
const LEAST = 28;
const GAP = 34;
const UNDER = 28;
/** Longer than this, a line of grids goes on below. */
const LONGEST = 1100;
/** From the edge of the object to what is in it. */
export const AIR = 10;
/** From a formula to its grid. */
const BELOW = 9;

export interface Size {
  w: number;
  h: number;
}

/** What has to be placed: a grid with all that belongs to it. */
export interface Piece {
  /** Nothing in it: only the formula, and a box with words of this size. */
  words?: Size;
  rows: number;
  cols: number;
  /** The formula above it. */
  caption: Size;
  /** Room at its sides, for what is written along it. */
  room: { left: number; top: number; right: number; bottom: number };
}

export interface Spot extends Point, Size {
  /** One cell. */
  cell: Size;
  /** The middle of the upper edge of the formula. */
  caption: Point;
}

/** How large one cell is when the longest side of all has so many. */
export const sideFor = (n: number): number =>
  n <= FEW ? CELL : ((FEW * CELL) / n) * (1 + 0.1 * Math.log2(n / FEW));

/** The size of the cells of each grid. All are equally large, unless one is much smaller. */
export function cellsFor(pieces: readonly Pick<Piece, 'rows' | 'cols'>[]): Size[] {
  const side = sideFor(Math.max(1, ...pieces.flatMap(({ rows, cols }) => [rows, cols])));
  return pieces.map(({ rows, cols }) => ({
    w: Math.max(side, LEAST / Math.max(1, cols)),
    h: Math.max(side, LEAST / Math.max(1, rows))
  }));
}

/** A piece with what is around it, measured from the middle of its grid. */
interface Block {
  spot: Spot;
  left: number;
  right: number;
  up: number;
  down: number;
}

function blockOf({ words, rows, cols, caption, room }: Piece, cell: Size): Block {
  const [w, h] = words ? [words.w, words.h] : [cols * cell.w, rows * cell.h];
  const side = Math.max(w / 2, caption.w / 2);
  return {
    spot: { x: 0, y: 0, w, h, cell, caption: { x: 0, y: 0 } },
    left: Math.max(side, w / 2 + room.left),
    right: Math.max(side, w / 2 + room.right),
    up: h / 2 + room.top + (caption.h ? BELOW + caption.h : 0),
    down: h / 2 + room.bottom
  };
}

export interface Layout extends Size {
  spots: Spot[];
}

export function arrange(pieces: readonly Piece[]): Layout {
  const cells = cellsFor(pieces);
  const blocks = pieces.map((piece, i) => blockOf(piece, cells[i]));
  const lines: Block[][] = [];
  let long = 0;
  for (const block of blocks) {
    const w = block.left + block.right;
    if (!lines.length || long + GAP + w > LONGEST) {
      lines.push([]);
      long = -GAP;
    }
    lines[lines.length - 1].push(block);
    long += GAP + w;
  }

  let y = AIR;
  let wide = 0;
  for (const line of lines) {
    // their middles are on one line, like those of matrices in a formula
    const up = Math.max(...line.map((b) => b.up));
    const down = Math.max(...line.map((b) => b.down));
    let x = AIR;
    for (const { spot, left, right, up: own } of line) {
      const [cx, cy] = [x + left, y + up];
      spot.x = cx - spot.w / 2;
      spot.y = cy - spot.h / 2;
      spot.caption = { x: cx, y: cy - own };
      x += left + right + GAP;
    }
    wide = Math.max(wide, x - GAP + AIR);
    y += up + down + UNDER;
  }
  return { spots: blocks.map(({ spot }) => spot), w: wide, h: lines.length ? y - UNDER + AIR : 0 };
}

/** The cell at a place, or null next to all of them. */
export function cellAt(
  spots: readonly Spot[],
  sizes: readonly { rows: number; cols: number }[],
  { x, y }: Point
): { at: number; r: number; c: number } | null {
  for (const [at, spot] of spots.entries()) {
    const { rows, cols } = sizes[at];
    const c = Math.floor((x - spot.x) / spot.cell.w);
    const r = Math.floor((y - spot.y) / spot.cell.h);
    if (r >= 0 && c >= 0 && r < rows && c < cols) return { at, r, c };
  }
  return null;
}
