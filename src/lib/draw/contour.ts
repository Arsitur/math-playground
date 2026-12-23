import type { Relation } from '../math/world-types';
import type { Frame } from './frame';
import type { Path } from './sample';

/** What an equation or an inequality looks like. */
export interface Region {
  /** Where both sides are equal. */
  edge: Path[];
  /** For an inequality: polygons that together cover the places where it holds. */
  inside: Path[];
}

/*
 * Everything happens on a lattice with nodes a quarter of a pixel apart. The line is looked for in
 * cells of 8 pixels, followed in squares of 2, and only where a function ends in smaller ones.
 */
const UNIT = 0.25;
const CELL = 32;
const SQUARE = 8;

/** The places where F(x, y) compares with 0 in this way. */
export function region(f: (x: number, y: number) => number, op: Relation, frame: Frame): Region {
  return new Tracer(f, frame).trace(op);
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

type Corner = [i: number, j: number];

class Tracer {
  private readonly cols: number;
  private readonly rows: number;
  /** Values at the corners of the squares, and which of them are known. */
  private readonly values: Float64Array;
  private readonly known: Uint8Array;
  private readonly between = new Map<number, number>();
  private readonly cuts = new Map<number, Cut>();
  private readonly inside: Path[] = [];
  private fills = false;
  private sign = 1;

  constructor(
    private readonly f: (x: number, y: number) => number,
    private readonly frame: Frame
  ) {
    const side = CELL * UNIT * frame.grain;
    this.cols = Math.max(1, Math.round(frame.w / side)) * CELL;
    this.rows = Math.max(1, Math.round(frame.h / side)) * CELL;
    const nodes = (this.cols / SQUARE + 1) * (this.rows / SQUARE + 1);
    this.values = new Float64Array(nodes);
    this.known = new Uint8Array(nodes);
  }

  trace(op: Relation): Region {
    this.fills = op !== '=';
    this.sign = op[0] === '<' ? -1 : 1;
    const { cols, rows } = this;
    const done = new Set<number>();
    const queue: Corner[] = [];
    const visit = (i: number, j: number) => {
      const key = this.key(i, j);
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

  // ---------------------------------------------------------------- the lattice

  private key(i: number, j: number): number {
    return j * (this.cols + 1) + i;
  }

  private value(i: number, j: number): number {
    if (i % SQUARE || j % SQUARE) {
      const key = this.key(i, j);
      let v = this.between.get(key);
      if (v === undefined) this.between.set(key, (v = this.at(...this.place(i, j))));
      return v;
    }
    const k = (j / SQUARE) * (this.cols / SQUARE + 1) + i / SQUARE;
    if (!this.known[k]) {
      this.known[k] = 1;
      this.values[k] = this.at(...this.place(i, j));
    }
    return this.values[k];
  }

  private place(i: number, j: number): [number, number] {
    return [(i / this.cols) * this.frame.w, (j / this.rows) * this.frame.h];
  }

  private at(x: number, y: number): number {
    const v = this.f(this.frame.u(x), this.frame.v(y));
    return Number.isFinite(v) ? v : NaN;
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
      const middle = this.at(...this.place(i + size / 2, j + size / 2));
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
    const key = (2 * this.key(...from) + (from[0] === to[0] ? 1 : 0)) * 2 * SQUARE + size;
    let cut = this.cuts.get(key);
    if (!cut) this.cuts.set(key, (cut = this.findCut(from, to)));
    return cut;
  }

  private findCut(from: Corner, to: Corner): Cut {
    const [x0, y0] = this.place(...from);
    const [x1, y1] = this.place(...to);
    const at = (t: number) => this.at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    const cut = (t: number, isZero: boolean): Cut => ({
      x: x0 + (x1 - x0) * t,
      y: y0 + (y1 - y0) * t,
      isZero,
      next: []
    });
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
    const small = 1e-3 * Math.max(Math.abs(vl), Math.abs(vr));
    for (let k = 0; k < 24; k++) {
      // a straight line between the ends finds it at once, halving finds it always
      const guess = l + ((r - l) * vl) / (vl - vr);
      const m = k % 3 === 2 || !(guess > l && guess < r) ? (l + r) / 2 : guess;
      const v = at(m);
      if (Math.abs(v) <= small) return cut(m, true);
      if (Number.isNaN(v)) return cut(m, false);
      if (v < 0 === vl < 0) [l, vl] = [m, v];
      else [r, vr] = [m, v];
    }
    return cut((l + r) / 2, false);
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
    return v * this.sign > 0;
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
    for (let j = 0; j < this.rows; j += CELL) {
      let start = -1;
      for (let i = 0; i <= this.cols; i += CELL) {
        const isFull =
          i < this.cols && !done.has(this.key(i, j)) && this.holds(this.value(i, j));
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
  v: Float64Array;
}

/** The lines of equal height, between the nodes of a grid. As single pieces: x, y, x, y each. */
export function level({ cols, rows, dx, dy, v }: Heights, height: number): number[] {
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
        pieces.push(ends[e] * dx, ends[e + 1] * dy, ends[e + 2] * dx, ends[e + 3] * dy);
      }
    }
  }
  return pieces;
}
