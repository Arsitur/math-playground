import type { Box, Point } from '../../board/types';

/** Where everything is inside a network, in board units from its corner. */
export interface Layout {
  /** The neurons, layer by layer. */
  spots: readonly (readonly Point[])[];
  /** Their radius. */
  r: number;
  /** What the network says: a square of colours, or a curve. */
  picture: Box;
  /** The row at the bottom: buttons, the loss so far, and its number. */
  foot: Box;
  /** The part of it for the loss so far. */
  track: Box;
  /** How wide a sentence can be that stands above that row, without covering anything. */
  free: number;
}

/** Two neurons on top of each other are never further apart than this. */
const APART = 58;
const LARGEST = 17;
/** Room for the numbers along the square, and for a sentence below the network. */
const NUMBERS = { right: 22, bottom: 20 };
const GAP = 12;
/** Room for the number of the loss and for the steps. */
export const FIGURES = 112;

/**
 * The network on the left and its picture on the right, or one above the other when the object is
 * tall. `button` is how large the three buttons at the bottom are.
 */
export function layoutOf(size: { w: number; h: number }, layers: readonly number[], button: number): Layout {
  const foot = button + 6;
  const w = Math.max(size.w, 1);
  const h = Math.max(size.h - foot - GAP, 1);
  const isMap = layers[0] === 2;
  const numbers = { ...NUMBERS, right: isMap ? NUMBERS.right : 0 };
  const isWide = w >= 1.15 * h;

  let picture: Box;
  let net: Box;
  if (isWide) {
    const most = Math.min(0.55 * w, w - 120) - numbers.right;
    const tall = h - numbers.bottom;
    const wide = isMap ? Math.min(most, tall) : most;
    const high = isMap ? wide : tall;
    picture = { x: w - wide - numbers.right, y: (tall - high) / 2, w: wide, h: high };
    net = { x: 0, y: picture.y, w: picture.x, h: high };
  } else {
    const most = 0.56 * h - numbers.bottom;
    const wide = isMap ? Math.min(w - 2 * numbers.right, most) : w;
    const high = isMap ? wide : most;
    picture = { x: (w - wide) / 2, y: h - high - numbers.bottom, w: wide, h: high };
    net = { x: 0, y: 0, w, h: picture.y - GAP };
  }

  const most = Math.max(...layers);
  const columns = layers.length - 1;
  // names of the inputs on the left, and on the right the way to the picture
  const [left, right] = [LARGEST + 20, isWide ? LARGEST + 8 : LARGEST + 20];
  const across = Math.max(0, net.w - left - right) / Math.max(1, columns);
  const r = Math.max(1.5, Math.min(LARGEST, 0.41 * Math.min(APART, net.h / most), 0.29 * across));
  const spots = layers.map((neurons, l) => {
    const gap = Math.min(APART, net.h / neurons);
    const x = net.x + left + (columns ? l * across : 0);
    return Array.from({ length: neurons }, (_, j) => ({
      x,
      y: net.y + net.h / 2 + (j - (neurons - 1) / 2) * gap
    }));
  });
  const top = size.h - foot;
  const start = 3 * button + 12;
  return {
    spots,
    r,
    picture,
    foot: { x: 0, y: top, w, h: foot },
    track: { x: start, y: top + 4, w: Math.max(0, w - start - FIGURES), h: foot - 10 },
    free: isWide ? picture.x - 10 : w
  };
}

/** What somebody points at. */
export type Focus =
  /** A place in the picture. */
  | { k: 'place'; x: number; y: number }
  | { k: 'neuron'; l: number; j: number }
  /** From neuron `i` of the layer before `l` to neuron `j` of layer `l`. */
  | { k: 'weight'; l: number; j: number; i: number };

export const sameFocus = (a: Focus | null, b: Focus | null): boolean =>
  a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

/** What is at a place, no further away than `reach`. Neurons first: they cover the lines. */
export function focusAt({ spots, r, picture }: Layout, { x, y }: Point, reach: number): Focus | null {
  const isIn = (b: Box) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h;
  if (isIn(picture)) return { k: 'place', x, y };
  let best: Focus | null = null;
  let off = r + Math.min(reach, 0.6 * r + 2);
  spots.forEach((layer, l) =>
    layer.forEach((spot, j) => {
      const far = Math.hypot(spot.x - x, spot.y - y);
      if (far > off) return;
      off = far;
      best = { k: 'neuron', l, j };
    })
  );
  if (best) return best;
  off = reach;
  for (let l = 1; l < spots.length; l++) {
    const [from, to] = [spots[l - 1], spots[l]];
    // only the lines between the two layers around the pointer can be close to it
    if (!from.length || !to.length || x < from[0].x || x > to[0].x) continue;
    const part = (x - from[0].x) / (to[0].x - from[0].x);
    from.forEach((a, i) =>
      to.forEach((b, j) => {
        const slope = Math.hypot(1, (b.y - a.y) / (b.x - a.x));
        const far = Math.abs(a.y + part * (b.y - a.y) - y) / slope;
        if (far > off) return;
        off = far;
        best = { k: 'weight', l, j, i };
      })
    );
  }
  return best;
}
