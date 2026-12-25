import type { Relation } from '../math/world-types';
import { clipArea, clipLine } from './clip';
import type { Frame } from './frame';
import { CELL, Lattice, SQUARE, type Corner } from './lattice';
import type { Path } from './sample';
import { touching } from './touching';

/** What an equation or an inequality looks like. */
export interface Region {
  /** Where both sides are equal. */
  edge: Path[];
  /** Places where they are, although they are not around them: x, y, x, y … */
  points: Path;
  /**
   * Polygons that together cover the places where it holds. For an equation, those where both sides
   * are the same all over, as in `|x| = x`.
   */
  inside: Path[];
}

/**
 * The places where F(x, y) compares with 0 in this way. `size` tells how large the two sides are
 * whose difference F is.
 */
export function region(
  f: (x: number, y: number) => number,
  op: Relation,
  frame: Frame,
  size?: (x: number, y: number) => number
): Region {
  // `a > b` is `b < a`, and `a <= b` is `b >= a`. Then 0 belongs to what is above it in both
  const isTurned = op === '>' || op === '<=';
  const lattice = new Lattice(isTurned ? (x, y) => -f(x, y) : f, frame, size);
  const isEquation = op === '=';
  const tracer = new Tracer(lattice, isEquation ? 'none' : op.endsWith('=') ? 'above' : 'below');
  const { edge, inside } = tracer.trace();
  const { lines, points } = touching(lattice, isEquation ? 'both' : 'below');
  edge.push(...lines);
  if (isEquation && lattice.isFlat) {
    const isIn = (u: number, v: number) => {
      const value = lattice.clean(u, v);
      return Number.isNaN(value) ? NaN : value === 0 ? -1 : 1;
    };
    const area = new Tracer(new Lattice(isIn, frame), 'below', true).trace();
    edge.push(...area.edge);
    inside.push(...area.inside);
  }
  return {
    edge: edge.flatMap((line) => clipLine(line, frame)),
    points,
    inside: inside.map((area) => clipArea(area, frame)).filter((area) => area.length)
  };
}

/** Where the line, or the end of the function, cuts a side of a square. */
interface Cut {
  x: number;
  y: number;
  /** F really is 0 here, and does not jump over it. */
  isZero: boolean;
  /** The next points of the line: at most one on either side. */
  next: Cut[];
}

/** Follows the line where a function changes its sign. */
class Tracer {
  private readonly cuts = new Map<number, Cut>();
  private readonly inside: Path[] = [];
  private readonly fills: boolean;

  /** What is filled: everything below 0, or 0 and everything above it. With `jumps`, those are lines as well. */
  constructor(
    private readonly lattice: Lattice,
    private readonly filled: 'none' | 'below' | 'above',
    private readonly jumps = false
  ) {
    this.fills = filled !== 'none';
  }

  trace(): Omit<Region, 'points'> {
    const { cols, rows } = this.lattice;
    const done = new Set<number>();
    const queue: Corner[] = [];
    const visit = (i: number, j: number) => {
      const key = this.lattice.key(i, j);
      if (i < 0 || j < 0 || i >= cols || j >= rows || done.has(key)) return;
      done.add(key);
      queue.push([i, j]);
    };
    for (let j = 0; j < rows; j += CELL) {
      for (let i = 0; i < cols; i += CELL) if (this.isBusy(i, j)) visit(i, j);
    }
    // wherever the line leaves a cell it is followed into the next
    for (let cell = queue.pop(); cell; cell = queue.pop()) this.cell(...cell, visit);
    if (this.fills) this.fillTheRest(done);
    return { edge: this.lines(), inside: this.inside };
  }

  private value(i: number, j: number): number {
    return this.lattice.value(i, j);
  }

  private place(i: number, j: number): [number, number] {
    return [this.lattice.x(i), this.lattice.y(j)];
  }

  /** Whether the line may pass through a cell. */
  private isBusy(i: number, j: number): boolean {
    const corners = cornersOf(i, j, CELL).map((c) => this.value(...c));
    const middle = this.value(i + CELL / 2, j + CELL / 2);
    const all = [...corners, middle];
    const missing = all.filter(Number.isNaN).length;
    if (missing) return missing < all.length;
    if (all.some((v) => v < 0) && all.some((v) => v >= 0)) return true;
    // it may come in and turn around: is it likely to reach 0 before the corners?
    const spread = Math.max(...all) - Math.min(...all);
    return Math.min(...all.map(Math.abs)) < spread;
  }

  // ---------------------------------------------------------------- following the line

  private cell(i: number, j: number, visit: (i: number, j: number) => void): void {
    for (let dj = 0; dj < CELL; dj += SQUARE) {
      let start = -1;
      for (let di = 0; di <= CELL; di += SQUARE) {
        const isFull = di < CELL && this.square(i + di, j + dj, SQUARE);
        if (isFull && start < 0) start = di;
        if (isFull || start < 0) continue;
        this.box(i + start, j + dj, i + di, j + dj + SQUARE);
        start = -1;
      }
    }
    if (this.changes(i, j, 1, 0)) visit(i, j - CELL);
    if (this.changes(i, j + CELL, 1, 0)) visit(i, j + CELL);
    if (this.changes(i, j, 0, 1)) visit(i - CELL, j);
    if (this.changes(i + CELL, j, 0, 1)) visit(i + CELL, j);
  }

  /** Whether the line crosses this side of a cell. */
  private changes(i: number, j: number, di: number, dj: number): boolean {
    let before = this.value(i, j);
    for (let k = SQUARE; k <= CELL; k += SQUARE) {
      const v = this.value(i + di * k, j + dj * k);
      if (before < 0 !== v < 0) return true;
      before = v;
    }
    return false;
  }

  /** True when all of it is on the side that gets filled, which is then up to the caller. */
  private square(i: number, j: number, size: number): boolean {
    const p = this.value(i, j);
    const q = this.value(i + size, j);
    const r = this.value(i + size, j + size);
    const s = this.value(i, j + size);
    if (!Number.isNaN(p + q + r + s) && p < 0 === q < 0 && q < 0 === r < 0 && r < 0 === s < 0) {
      return this.fills && this.holds(p) && this.holds(q) && this.holds(r) && this.holds(s);
    }
    const corners = cornersOf(i, j, size);
    const values = [p, q, r, s];
    const missing = values.filter(Number.isNaN).length;
    if (missing === 4) return false;
    if (missing && size > 1) {
      const half = size / 2;
      for (const [ci, cj] of cornersOf(i, j, half)) {
        if (this.square(ci, cj, half)) this.box(ci, cj, ci + half, cj + half);
      }
      return false;
    }
    const cuts = corners.map((a, k) => this.cut(a, corners[(k + 1) % 4], size));
    if (this.fills) this.fill(corners, values, cuts);
    const zeros = cuts.filter((cut) => cut?.isZero) as Cut[];
    if (zeros.length === 2) link(zeros[0], zeros[1]);
    if (zeros.length === 4) {
      // the line passes twice: on which sides of the middle?
      const middle = this.lattice.of(this.lattice.u(i + size / 2), this.lattice.v(j + size / 2));
      const isJoined = middle < 0 === values[0] < 0;
      link(zeros[0], zeros[isJoined ? 1 : 3]);
      link(zeros[2], zeros[isJoined ? 3 : 1]);
    }
    return false;
  }

  /** Where the sign changes between two neighbours. */
  private cut(a: Corner, b: Corner, size: number): Cut | undefined {
    const [va, vb] = [this.value(...a), this.value(...b)];
    if (Number.isNaN(va) && Number.isNaN(vb)) return undefined;
    if (!Number.isNaN(va + vb) && va < 0 === vb < 0) return undefined;
    const isForward = a[0] < b[0] || a[1] < b[1];
    const [from, to] = isForward ? [a, b] : [b, a];
    const key = (2 * this.lattice.key(...from) + (from[0] === to[0] ? 1 : 0)) * 2 * SQUARE + size;
    let cut = this.cuts.get(key);
    if (!cut) this.cuts.set(key, (cut = this.findCut(from, to)));
    return cut;
  }

  private findCut(from: Corner, to: Corner): Cut {
    const { lattice } = this;
    const [u0, v0, u1, v1] = [lattice.u(from[0]), lattice.v(from[1]), lattice.u(to[0]), lattice.v(to[1])];
    const place = (t: number) => [u0 + (u1 - u0) * t, v0 + (v1 - v0) * t] as const;
    const at = (t: number) => lattice.of(...place(t));
    const cut = (t: number, isZero: boolean): Cut => {
      const [u, v] = place(t);
      return { x: lattice.frame.x(u), y: lattice.frame.y(v), isZero, next: [] };
    };
    let [l, r, vl, vr] = [0, 1, this.value(...from), this.value(...to)];
    if (Number.isNaN(vl + vr)) {
      const isLeft = Number.isNaN(vr);
      for (let k = 0; k < 6; k++) {
        const m = (l + r) / 2;
        if (Number.isNaN(at(m)) === isLeft) r = m;
        else l = m;
      }
      return cut((l + r) / 2, false);
    }
    // when it is 0 up to the very end, what counts is where that begins
    const isLevel = vl === 0 || vr === 0;
    const small = 1e-3 * Math.max(Math.abs(vl), Math.abs(vr));
    for (let k = 0; k < 24; k++) {
      // a straight line between the ends finds it at once, halving finds it always
      const guess = l + ((r - l) * vl) / (vl - vr);
      const m = k % 3 === 2 || !(guess > l && guess < r) ? (l + r) / 2 : guess;
      const v = at(m);
      if (Math.abs(v) <= small && !(isLevel && v === 0)) return cut(m, true);
      if (Number.isNaN(v)) return cut(m, false);
      if (v < 0 === vl < 0) [l, vl] = [m, v];
      else [r, vr] = [m, v];
    }
    return cut((l + r) / 2, isLevel || this.jumps);
  }

  /** The unbroken pieces of the line. */
  private lines(): Path[] {
    const lines: Path[] = [];
    const seen = new Set<Cut>();
    const walk = (start: Cut) => {
      const line: Path = [];
      let at: Cut | undefined = start;
      let last: Cut | undefined;
      while (at) {
        seen.add(at);
        line.push(at.x, at.y);
        const [here, before]: [Cut, Cut | undefined] = [at, last];
        const onward: Cut[] = here.next.filter((cut) => cut !== before);
        last = here;
        at = onward.find((cut) => !seen.has(cut));
        if (!at && onward.includes(start) && line.length > 4) line.push(start.x, start.y);
      }
      if (line.length > 2) lines.push(line);
    };
    for (const cut of this.cuts.values()) if (cut.next.length === 1 && !seen.has(cut)) walk(cut);
    for (const cut of this.cuts.values()) if (cut.next.length && !seen.has(cut)) walk(cut);
    return lines;
  }

  // ---------------------------------------------------------------- filling

  private holds(v: number): boolean {
    return this.filled === 'below' ? v < 0 : v >= 0;
  }

  private fill(corners: Corner[], values: number[], cuts: (Cut | undefined)[]): void {
    const shape: Path = [];
    corners.forEach((corner, k) => {
      if (this.holds(values[k])) shape.push(...this.place(...corner));
      const cut = cuts[k];
      if (cut && this.holds(values[k]) !== this.holds(values[(k + 1) % 4])) shape.push(cut.x, cut.y);
    });
    if (shape.length > 4) this.inside.push(shape);
  }

  /** The cells the line does not touch, in runs as long as possible. */
  private fillTheRest(done: ReadonlySet<number>): void {
    const { cols, rows } = this.lattice;
    for (let j = 0; j < rows; j += CELL) {
      let start = -1;
      for (let i = 0; i <= cols; i += CELL) {
        const isFull = i < cols && !done.has(this.lattice.key(i, j)) && this.holds(this.value(i, j));
        if (isFull && start < 0) start = i;
        if (isFull || start < 0) continue;
        this.box(start, j, i, j + CELL);
        start = -1;
      }
    }
  }

  private box(i0: number, j0: number, i1: number, j1: number): void {
    const [x0, y0] = this.place(i0, j0);
    const [x1, y1] = this.place(i1, j1);
    this.inside.push([x0, y0, x1, y0, x1, y1, x0, y1]);
  }
}

const cornersOf = (i: number, j: number, size: number): Corner[] => [
  [i, j],
  [i + size, j],
  [i + size, j + size],
  [i, j + size]
];

function link(a: Cut, b: Cut): void {
  a.next.push(b);
  b.next.push(a);
}

/** Heights at the nodes of a grid, row by row. */
export interface Heights {
  cols: number;
  rows: number;
  /** Distance between two nodes. */
  dx: number;
  dy: number;
  /** Where the first one is. */
  x?: number;
  y?: number;
  v: Float64Array;
}

/** The lines of equal height, between the nodes of a grid. As single pieces: x, y, x, y each. */
export function level({ cols, rows, dx, dy, x = 0, y = 0, v }: Heights, height: number): number[] {
  const pieces: number[] = [];
  const ends: number[] = [];
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const k = r * cols + c;
      const [p, q, s, t] = [v[k] - height, v[k + 1] - height, v[k + cols + 1] - height, v[k + cols] - height];
      if (Number.isNaN(p + q + s + t)) continue;
      ends.length = 0;
      if (p < 0 !== q < 0) ends.push(c + p / (p - q), r);
      if (q < 0 !== s < 0) ends.push(c + 1, r + q / (q - s));
      if (t < 0 !== s < 0) ends.push(c + t / (t - s), r + 1);
      if (p < 0 !== t < 0) ends.push(c, r + p / (p - t));
      if (ends.length === 8 && (p + q + s + t < 0) !== p < 0) ends.push(...ends.splice(0, 2));
      for (let e = 0; e + 3 < ends.length; e += 4) {
        pieces.push(x + ends[e] * dx, y + ends[e + 1] * dy, x + ends[e + 2] * dx, y + ends[e + 3] * dy);
      }
    }
  }
  return pieces;
}
