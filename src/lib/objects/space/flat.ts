import { cross, dot, plus, unit, type V3 } from './lens';
import type { Skin } from './model';

/** Longer than this a triangle cannot be sorted well among others. The box is 2 wide. */
const LONGEST = 0.24;

/** Surfaces with straight edges, out of corners in the measure of the box. */
export class Sheets {
  readonly #at: number[] = [];
  readonly #normal: number[] = [];
  readonly #index: number[] = [];

  get isEmpty(): boolean {
    return this.#index.length === 0;
  }

  /** So many corners there are so far, to colour what was added in between. */
  get corners(): number {
    return this.#at.length / 3;
  }

  /** Four corners, one after the other around it. */
  quad(a: V3, b: V3, c: V3, d: V3): void {
    const normal = unit(cross(plus(b, a, -1), plus(d, a, -1)));
    const parts = (p: V3, q: V3) => Math.max(1, Math.ceil(Math.max(...p.map((x, k) => Math.abs(x - q[k]))) / LONGEST));
    const cols = Math.max(parts(a, b), parts(d, c));
    const rows = Math.max(parts(a, d), parts(b, c));
    const first = this.corners;
    for (let j = 0; j <= rows; j++) {
      const [left, right] = [plus(a, plus(d, a, -1), j / rows), plus(b, plus(c, b, -1), j / rows)];
      for (let i = 0; i <= cols; i++) this.#corner(plus(left, plus(right, left, -1), i / cols), normal);
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = first + j * (cols + 1) + i;
        this.#index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
      }
    }
  }

  triangle(a: V3, b: V3, c: V3, normal: V3 = unit(cross(plus(b, a, -1), plus(c, a, -1)))): void {
    const long = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
    const most = Math.max(ab, bc, ca);
    if (most > LONGEST * 1.5) {
      // across its longest side
      const [p, q, r] = most === ab ? [a, b, c] : most === bc ? [b, c, a] : [c, a, b];
      const m = plus(p, plus(q, p, -1), 0.5);
      this.triangle(p, m, r, normal);
      this.triangle(m, q, r, normal);
      return;
    }
    const first = this.corners;
    for (const p of [a, b, c]) this.#corner(p, normal);
    this.#index.push(first, first + 1, first + 2);
  }

  /** Any polygon that lies in a plane, also one with bays. */
  polygon(places: readonly V3[]): void {
    const ring = places.filter((p, k) => k === 0 || Math.hypot(...plus(p, places[k - 1], -1)) > 1e-12);
    if (ring.length > 1 && Math.hypot(...plus(ring[0], ring[ring.length - 1], -1)) < 1e-12) ring.pop();
    if (ring.length < 3) return;
    // which way it looks, summed up over its edges
    let normal: V3 = [0, 0, 0];
    ring.forEach((p, k) => (normal = plus(normal, cross(p, ring[(k + 1) % ring.length]))));
    normal = unit(normal);
    const left = [...ring];
    const turn = (a: V3, b: V3, c: V3) => dot(cross(plus(b, a, -1), plus(c, a, -1)), normal);
    const isEar = (k: number) => {
      const [a, b, c] = [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]];
      if (turn(a, b, c) <= 0) return false;
      return !left.some(
        (p) => p !== a && p !== b && p !== c && turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0
      );
    };
    while (left.length > 2) {
      const found = left.findIndex((_, k) => isEar(k));
      // it crosses itself: better something than nothing
      const k = Math.max(0, found);
      this.triangle(left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length], normal);
      left.splice(k, 1);
    }
  }

  get skin(): Skin {
    return {
      at: Float32Array.from(this.#at),
      normal: Float32Array.from(this.#normal),
      net: new Float32Array(this.#at.length).fill(0.5),
      index: Uint32Array.from(this.#index)
    };
  }

  #corner(at: V3, normal: V3): void {
    this.#at.push(...at);
    this.#normal.push(...normal);
  }
}

/** The part of a polygon that is inside the box. */
export function clipped(places: readonly V3[]): V3[] {
  let ring = [...places];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      const room = (p: V3) => 1 - side * p[axis];
      ring = ring.flatMap((p, k) => {
        const q = ring[(k + 1) % ring.length];
        const [a, b] = [room(p), room(q)];
        const kept = a >= 0 ? [p] : [];
        return a >= 0 !== b >= 0 ? [...kept, plus(p, plus(q, p, -1), a / (a - b))] : kept;
      });
    }
  }
  return ring;
}
