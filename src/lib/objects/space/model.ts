/**
 * What a picture in space is made of, before any graphics card is asked. All places are in the
 * measure of the box: from -1 to 1 along every axis.
 */
import { inBox, type V3 } from './lens';

/** A surface of small triangles. */
export interface Skin {
  /** Three numbers for every corner. */
  readonly at: Float32Array;
  /** What stands upright on it there. How long it is does not matter. */
  readonly normal: Float32Array;
  /** Thin lines run over it wherever one of these three is a whole number. */
  readonly net: Float32Array;
  /** Three corners for every triangle. */
  readonly index: Uint32Array;
}

/** A surface with its colours: one for every corner. */
export interface Dyed {
  readonly skin: Skin;
  readonly ink: Uint32Array;
  /** How strong the lines on it are, from 0 to 1. */
  readonly net: number;
}

/** Lines that are as thick on screen wherever they are, some with a tip at their end. */
export interface Strokes {
  readonly n: number;
  /** From where to where: six numbers each. */
  readonly ends: Float32Array;
  /** How thick, and how long the tip is, in board units. Dashes when it is less than 0. */
  readonly form: Float32Array;
  readonly ink: Uint32Array;
}

export interface Dots {
  readonly n: number;
  readonly at: Float32Array;
  /** Half of how wide it is, in board units. */
  readonly size: Float32Array;
  readonly ink: Uint32Array;
}

/** Columns: boxes along the axes. */
export interface Blocks {
  readonly n: number;
  readonly from: Float32Array;
  /** How far they go from there. */
  readonly size: Float32Array;
  readonly ink: Uint32Array;
}

/** A word next to a place in the box. */
export interface Word {
  readonly text: string;
  readonly at: V3;
  /** From that place to the middle of the word on screen, in board units. */
  readonly off?: readonly [dx: number, dy: number];
  /** It stands on the side of its place that looks away from here, however the box is turned. */
  readonly from?: V3;
  readonly size: number;
  /** The name of a quantity. */
  readonly italic: boolean;
  readonly ink: number;
}

/** One thing to draw. */
export interface Piece {
  readonly skins?: readonly Dyed[];
  readonly strokes?: Strokes;
  readonly dots?: Dots;
  readonly blocks?: Blocks;
  readonly words?: readonly Word[];
}

/** A solid colour `#rrggbb` as the four bytes a graphics card reads. */
export function pack(hex: string, opacity = 1): number {
  const n = parseInt(hex.slice(1), 16);
  const alpha = Math.round(Math.min(1, Math.max(0, opacity)) * 255);
  return (((n >> 16) & 255) | (n & 0xff00) | ((n & 255) << 16) | (alpha << 24)) >>> 0;
}

/** The same with less of it showing. */
export const veiled = (ink: number, opacity: number): number =>
  ((ink & 0xffffff) | (Math.round((ink >>> 24) * Math.min(1, Math.max(0, opacity))) << 24)) >>> 0;

/** All of a surface in one colour. */
export function dyed(skin: Skin, ink: number, net = 1): Dyed {
  return { skin, ink: new Uint32Array(skin.at.length / 3).fill(ink), net };
}

export interface Look {
  ink: number;
  width: number;
  /** Length of the arrow's tip. */
  tip?: number;
  dashed?: boolean;
}

/** Collects lines and points, and cuts them off where the box ends. */
export class Pen {
  readonly #ends: number[] = [];
  readonly #form: number[] = [];
  readonly #lineInk: number[] = [];
  readonly #dots: number[] = [];
  readonly #sizes: number[] = [];
  readonly #dotInk: number[] = [];

  line(a: V3, b: V3, { ink, width, tip = 0, dashed = false }: Look): void {
    const ray = { from: a, way: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as V3 };
    const inside = inBox(ray, EDGE);
    if (!inside || !(inside[0] < 1 && inside[1] > 0)) return;
    const [from, to] = [Math.max(0, inside[0]), Math.min(1, inside[1])];
    const at = (t: number, k: number) => a[k] + ray.way[k] * t;
    this.#ends.push(at(from, 0), at(from, 1), at(from, 2), at(to, 0), at(to, 1), at(to, 2));
    // an arrow whose end is outside has no tip to show
    this.#form.push(dashed ? -width : width, to === 1 ? tip : 0);
    this.#lineInk.push(ink);
  }

  /** A line that goes on outside of the box: an axis, for example. */
  free(a: V3, b: V3, { ink, width, tip = 0, dashed = false }: Look): void {
    this.#ends.push(...a, ...b);
    this.#form.push(dashed ? -width : width, tip);
    this.#lineInk.push(ink);
  }

  /** From place to place, with a gap where there is none. */
  path(places: Iterable<V3 | null>, look: Look): void {
    let last: V3 | null = null;
    for (const p of places) {
      if (p && last) this.line(last, p, look);
      last = p;
    }
  }

  dot(at: V3, ink: number, size: number): void {
    if (!isInside(at)) return;
    this.#dots.push(...at);
    this.#sizes.push(size);
    this.#dotInk.push(ink);
  }

  /** The strokes and dots so far. */
  get piece(): Pick<Piece, 'strokes' | 'dots'> {
    const [lines, dots] = [this.#lineInk.length, this.#dotInk.length];
    return {
      ...(lines && {
        strokes: {
          n: lines,
          ends: Float32Array.from(this.#ends),
          form: Float32Array.from(this.#form),
          ink: Uint32Array.from(this.#lineInk)
        }
      }),
      ...(dots && {
        dots: {
          n: dots,
          at: Float32Array.from(this.#dots),
          size: Float32Array.from(this.#sizes),
          ink: Uint32Array.from(this.#dotInk)
        }
      })
    };
  }
}

/** Collects boxes along the axes, and cuts them off where the box around them ends. */
export class Crates {
  readonly #from: number[] = [];
  readonly #size: number[] = [];
  readonly #ink: number[] = [];

  /** From a corner to the opposite one. A box without any height is a sheet. */
  add(a: V3, b: V3, ink: number): void {
    const low = a.map((x, k) => Math.max(-1, Math.min(x, b[k])));
    const size = a.map((x, k) => Math.min(1, Math.max(x, b[k])) - low[k]);
    // also when one of the numbers is none
    if (!size.every((long) => long >= 0) || size.filter((long) => long > 0).length < 2) return;
    this.#from.push(...low);
    this.#size.push(...size);
    this.#ink.push(ink);
  }

  get piece(): Pick<Piece, 'blocks'> {
    const n = this.#ink.length;
    if (!n) return {};
    const [from, size] = [Float32Array.from(this.#from), Float32Array.from(this.#size)];
    return { blocks: { n, from, size, ink: Uint32Array.from(this.#ink) } };
  }
}

/** What lies exactly on a side of the box still belongs to it. */
const EDGE = 1 + 1e-7;
export const isInside = ([x, y, z]: V3): boolean =>
  Math.abs(x) <= EDGE && Math.abs(y) <= EDGE && Math.abs(z) <= EDGE;

/**
 * The triangles of a surface from the furthest to the closest, for something that one can see
 * through. `towards` points to the eye. Writes into `to`, and returns how many of them are
 * `behind` the floor, as the eye sees it: those come first.
 */
export function backToFront(
  at: Float32Array,
  index: Uint32Array,
  triangles: number,
  towards: V3,
  floor: number,
  to: Uint32Array
): number {
  if (depth.length < triangles) {
    depth = new Float32Array(triangles * 2);
    keys = new Uint16Array(triangles * 2);
  }
  const [x, y, z] = towards;
  let low = Infinity;
  let high = -Infinity;
  for (let t = 0, i = 0; t < triangles; t++, i += 3) {
    const a = 3 * index[i];
    const b = 3 * index[i + 1];
    const c = 3 * index[i + 2];
    const d =
      x * (at[a] + at[b] + at[c]) +
      y * (at[a + 1] + at[b + 1] + at[c + 1]) +
      z * (at[a + 2] + at[b + 2] + at[c + 2]);
    depth[t] = d;
    if (d < low) low = d;
    if (d > high) high = d;
  }
  // sorted by counting: two passes, however many there are
  counts.fill(0);
  const k = high > low ? (HALF - 1) / (high - low) : 0;
  let behind = 0;
  for (let t = 0, i = 0; t < triangles; t++, i += 3) {
    const height = at[3 * index[i] + 2] + at[3 * index[i + 1] + 2] + at[3 * index[i + 2] + 2];
    // everything on the far side of the floor before everything on this side
    const isNear = (height - 3 * floor) * z >= 0;
    if (!isNear) behind++;
    const key = (((depth[t] - low) * k) | 0) + (isNear ? HALF : 0);
    keys[t] = key;
    counts[key]++;
  }
  for (let key = 0, sum = 0; key < counts.length; key++) {
    const many = counts[key];
    counts[key] = sum;
    sum += many;
  }
  for (let t = 0, i = 0; t < triangles; t++, i += 3) {
    const j = 3 * counts[keys[t]]++;
    to[j] = index[i];
    to[j + 1] = index[i + 1];
    to[j + 2] = index[i + 2];
  }
  return behind;
}

/** So many depths are told apart, on each side of the floor. */
const HALF = 32768;
const counts = new Uint32Array(2 * HALF);
let depth = new Float32Array(0);
let keys = new Uint16Array(0);
