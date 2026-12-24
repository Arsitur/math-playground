import { heatBytes, heatOf, scaleFor, type Scale } from '../../draw/colors';
import type { Ctx } from '../../draw/picture';
import { Batch, type Plan, type Samples } from '../../math/net';
import type { Colors } from '../../theme/theme.svelte';

/**
 * A network looked at in many places at once: all over the square when it has two inputs, along
 * the axis when it has one. What every neuron says there comes with it for free.
 */
export interface Seen {
  /** Places along each side. */
  n: number;
  batch: Batch;
}

/** Asks a network all over the picture. Null when it has too many inputs for one. */
export function lookOver(
  plan: Plan,
  params: ArrayLike<number>,
  [from, to]: readonly [number, number],
  n: number
): Seen | null {
  const [inputs] = plan.layers;
  if (inputs > 2) return null;
  const count = inputs === 2 ? n * n : n;
  const places = new Float64Array(inputs * count);
  // from edge to edge, both included
  const at = (k: number) => from + (k / (n - 1)) * (to - from);
  if (inputs === 1) for (let k = 0; k < n; k++) places[k] = at(k);
  else {
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        places[row * n + col] = at(col);
        // the first row is the one at the top
        places[count + row * n + col] = at(n - 1 - row);
      }
    }
  }
  const batch = new Batch(plan, count);
  batch.forward(params, places);
  return { n, batch };
}

/** What one neuron says, place by place. */
export const saidBy = ({ batch }: Seen, l: number, j: number): Float64Array =>
  batch.said[l].subarray(j * batch.count, (j + 1) * batch.count);

/** Colours for what the network says: those of the points it learns from. */
export const scaleOf = (samples: Samples | null): Scale =>
  (samples && scaleFor(samples.targets)) || { low: -1, high: 1, signed: true };

/** Colours for what one neuron says: around zero, as strong as it gets. */
export function scaleOfNeuron(said: Float64Array, { activation, layers }: Plan, l: number): Scale {
  const isBent = l > 0 && l < layers.length - 1 && (activation === 'tanh' || activation === 'sigmoid');
  let high = isBent ? 1 : 0;
  if (!isBent) for (const a of said) if (Math.abs(a) > high) high = Math.abs(a);
  return { low: -high || -1, high: high || 1, signed: true };
}

const palettes = new WeakMap<Colors, Map<boolean, Uint8ClampedArray>>();

/** The 256 colours of a scale. */
export function paletteOf(colors: Colors, scale: Scale): Uint8ClampedArray {
  let both = palettes.get(colors);
  if (!both) palettes.set(colors, (both = new Map()));
  let palette = both.get(scale.signed);
  if (!palette) both.set(scale.signed, (palette = heatBytes(colors, scale)));
  return palette;
}

/** The colour of one number. */
export function colorAt(colors: Colors, scale: Scale, value: number): string {
  const palette = paletteOf(colors, scale);
  const k = 3 * heatOf(value, scale);
  return `rgb(${palette[k]} ${palette[k + 1]} ${palette[k + 2]})`;
}

/** A small picture for every neuron, side by side in one large one. */
export interface Tiles {
  has(l: number, j: number): boolean;
  /** Paints the picture of a neuron as a square of this size. */
  paint(ctx: Ctx, l: number, j: number, x: number, y: number, size: number): void;
}

/** What each of these neurons says all over the square, as colours. */
export function tilesOf(
  seen: Seen,
  plan: Plan,
  colors: Colors,
  scale: Scale,
  which: readonly (readonly [l: number, j: number])[]
): Tiles {
  const { n } = seen;
  const across = Math.max(1, Math.ceil(Math.sqrt(which.length)));
  const down = Math.max(1, Math.ceil(which.length / across));
  const image = new ImageData(across * n, down * n);
  const { data, width } = image;
  const places = new Map<string, readonly [number, number]>();
  which.forEach(([l, j], t) => {
    const [left, top] = [(t % across) * n, Math.floor(t / across) * n];
    places.set(`${l} ${j}`, [left, top]);
    const said = saidBy(seen, l, j);
    const mine = l === plan.layers.length - 1 ? scale : scaleOfNeuron(said, plan, l);
    const palette = paletteOf(colors, mine);
    for (let row = 0; row < n; row++) {
      let at = 4 * ((top + row) * width + left);
      for (let k = row * n; k < (row + 1) * n; k++, at += 4) {
        const color = 3 * heatOf(said[k], mine);
        data[at] = palette[color];
        data[at + 1] = palette[color + 1];
        data[at + 2] = palette[color + 2];
        data[at + 3] = 255;
      }
    }
  });
  const from = new OffscreenCanvas(image.width, image.height);
  from.getContext('2d')!.putImageData(image, 0, 0);
  return {
    has: (l, j) => places.has(`${l} ${j}`),
    paint(ctx, l, j, x, y, size) {
      const place = places.get(`${l} ${j}`);
      if (!place) return;
      ctx.imageSmoothingQuality = 'medium';
      // from the middle of the first pixel to that of the last, which are at the very edges
      ctx.drawImage(from, place[0] + 0.5, place[1] + 0.5, n - 1, n - 1, x, y, size, size);
    }
  };
}
