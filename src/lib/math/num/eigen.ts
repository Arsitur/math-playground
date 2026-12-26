/**
 * Eigenvalues and eigenvectors: the directions a matrix only stretches, and by how much.
 *
 * Values and vectors come in the same order, largest |λ| first, so that A vᵢ = λᵢ vᵢ holds place
 * by place. When a matrix has fewer directions than values (a shear), a direction is repeated.
 */

import { tick } from '../clock';
import { complex, type Complex, type Matrix } from '../value';
import { cabs } from './complex';
import { kernelWhole, mulWhole, rankWhole, toWhole, type Whole } from './exact';
import { det, rank } from './linalg';

export interface Eigen {
  values: Complex[];
  /** Unit length. */
  vectors: Complex[][];
}

const EPS = Number.EPSILON;
/** Up to this size, repeated and whole eigenvalues are confirmed exactly. */
const EXACT_UP_TO = 8;

const known = new WeakMap<Matrix, Eigen>();

export function eigen(a: Matrix): Eigen {
  let out = known.get(a);
  if (!out) known.set(a, (out = work(a)));
  return out;
}

interface Found {
  value: Complex;
  vector: Complex[];
}

function work(a: Matrix): Eigen {
  const n = a.rows;
  if (a.d.some((x) => !Number.isFinite(x))) {
    const none = complex(NaN, 0);
    return {
      values: new Array<Complex>(n).fill(none),
      vectors: Array.from({ length: n }, () => new Array<Complex>(n).fill(none))
    };
  }
  const found = n === 1 ? alone(a) : n === 2 ? pair(a) : many(a);
  const sorted = inOrder(found);
  return {
    values: sorted.map((f) => f.value),
    vectors: sorted.map((f) => settled(f.vector))
  };
}

const real = (x: number): Complex => complex(x, 0);
const alone = (a: Matrix): Found[] => [{ value: real(a.d[0]), vector: [real(1)] }];

// ---------------------------------------------------------------------------------------------
// order and sign
// ---------------------------------------------------------------------------------------------

/**
 * Largest |λ| first. Values that are equally large (a pair of conjugates, ±λ, a rotation in space)
 * go by real part and then by imaginary part, largest first.
 */
function inOrder(found: Found[]): Found[] {
  const bySize = [...found].sort((p, q) => cabs(q.value) - cabs(p.value));
  const tie = 1e-9 * (bySize.length ? cabs(bySize[0].value) : 0);
  const out: Found[] = [];
  for (let i = 0; i < bySize.length; ) {
    let j = i + 1;
    while (j < bySize.length && cabs(bySize[j - 1].value) - cabs(bySize[j].value) <= tie) j++;
    out.push(
      ...bySize.slice(i, j).sort((p, q) => {
        const gap = q.value.re - p.value.re;
        return Math.abs(gap) > tie ? gap : q.value.im - p.value.im;
      })
    );
    i = j;
  }
  return out;
}

/**
 * v and -v are equally good eigenvectors, and one that flips while a number is dragged is
 * distracting. The sign comes from the side of a plane that avoids all the usual directions: axes
 * and diagonals, along which eigenvectors like to lie, are well inside.
 */
export function sideOf(v: readonly number[]): 1 | -1 {
  let side = 0;
  let weight = 1;
  for (const x of v) {
    side += x * weight;
    weight *= 1 + Math.SQRT2;
  }
  return side < 0 ? -1 : 1;
}

function settled(v: Complex[]): Complex[] {
  const size = Math.sqrt(v.reduce((s, z) => s + z.re * z.re + z.im * z.im, 0));
  if (v.every((z) => z.im === 0)) {
    const k = size * sideOf(v.map((z) => z.re));
    return v.map((z) => real(z.re === 0 ? 0 : z.re / k));
  }
  // complex: turn it until its largest entry is a positive real number
  let lead = v[0];
  for (const z of v) if (cabs(z) > cabs(lead) * (1 + 1e-6)) lead = z;
  const k = cabs(lead) * size;
  return v.map((z) =>
    z === lead
      ? real(cabs(lead) / size)
      : complex((z.re * lead.re + z.im * lead.im) / k, (z.im * lead.re - z.re * lead.im) / k)
  );
}

// ---------------------------------------------------------------------------------------------
// two by two
// ---------------------------------------------------------------------------------------------

function pair(m: Matrix): Found[] {
  const [a, b, c, d] = m.d;
  const mid = (a + d) / 2;
  const half = (a - d) / 2;
  const square = half * half + b * c;
  // equal up to rounding means equal: otherwise a shear gets two almost equal directions
  const same = Math.abs(square) <= 4 * EPS * (half * half + Math.abs(b * c));
  if (same && b === 0 && c === 0) {
    return [
      { value: real(a), vector: [real(1), real(0)] },
      { value: real(d), vector: [real(0), real(1)] }
    ];
  }
  if (!same && square < 0) {
    const w = Math.sqrt(-square);
    return [w, -w].map((im) => ({
      value: complex(mid, im),
      vector: Math.abs(b) >= Math.abs(c)
        ? [real(b), complex(-half, im)]
        : [complex(half, im), real(c)]
    }));
  }
  const spread = same ? 0 : Math.sqrt(square);
  // the one further from zero first, the other from the product, which loses no digits
  const far = mid < 0 ? mid - spread : mid + spread;
  const area = det(m);
  const other = mid < 0 ? mid + spread : mid - spread;
  const near = far !== 0 && Math.abs(mid) > spread / 2 ? area / far : other;
  return [far, same ? far : near].map((raw) => {
    const value = tidy(raw, m);
    const p = [b, value - a];
    const q = [value - d, c];
    const [x, y] = Math.hypot(p[0], p[1]) >= Math.hypot(q[0], q[1]) ? p : q;
    const vector = x === 0 && y === 0 ? [real(1), real(0)] : [real(x), real(y)];
    return { value: real(value), vector };
  });
}

/** 0.15 + 0.85 is 1: prefer a short decimal when it is an eigenvalue just as well. */
function tidy(value: number, m: Matrix): number {
  const short = Math.round(value * 1e6) / 1e6;
  if (short === value) return value;
  const [a, b, c, d] = m.d;
  if (Math.abs(short - value) > 1e-13 * Math.max(...m.d.map(Math.abs))) return value;
  return Math.abs((a - short) * (d - short) - b * c) <= 1e-15 * (Math.abs(a * d) + Math.abs(b * c))
    ? short
    : value;
}

// ---------------------------------------------------------------------------------------------
// larger ones
// ---------------------------------------------------------------------------------------------

function many(a: Matrix): Found[] {
  const n = a.rows;
  const symmetric = isSymmetric(a);
  const spectral = symmetric ? jacobi(a) : null;
  const form = symmetric ? null : hessenberg(a);
  let values: Complex[] = spectral ? spectral.values.map(real) : francis(form!.h);

  const whole = n <= EXACT_UP_TO ? toWhole(a) : null;
  const found: Found[] = [];
  if (whole) {
    for (const group of wholeValues(whole, values)) {
      values = without(values, group.value, group.times);
      const basis = symmetric ? orthogonal(group.basis) : group.basis;
      for (let k = 0; k < group.times; k++) {
        found.push({ value: real(group.value), vector: basis[k % basis.length].map(real) });
      }
    }
  } else {
    // a matrix that flattens space has 0 as an eigenvalue, not something like 10⁻¹⁷
    const flat = n - rank(a);
    const small = [...values].sort((p, q) => cabs(p) - cabs(q)).slice(0, flat);
    values = values.map((z) => (small.includes(z) ? real(0) : z));
  }

  if (spectral) {
    const free = spectral.values.map((_, k) => k);
    for (const z of values) {
      // the vector that belongs to this value, not used yet
      let best = 0;
      free.forEach((_, i) => {
        const gap = (j: number) => Math.abs(spectral.values[free[j]] - z.re);
        if (gap(i) < gap(best)) best = i;
      });
      const [k] = free.splice(best, 1);
      found.push({ value: z, vector: spectral.vectors[k].map(real) });
    }
    return found;
  }

  const seen: Complex[] = [];
  for (const z of values) {
    if (z.im < 0) continue;
    const copy = seen.filter((s) => cabs(complex(s.re - z.re, s.im - z.im)) < 1e-9 * cabs(z)).length;
    seen.push(z);
    const vector = inverseIteration(form!, z, copy);
    found.push({ value: z, vector });
    if (z.im > 0) {
      found.push({
        value: complex(z.re, -z.im),
        vector: vector.map((w) => complex(w.re, -w.im))
      });
    }
  }
  return found;
}

function isSymmetric(a: Matrix): boolean {
  const n = a.rows;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const x = a.d[i * n + j];
      const y = a.d[j * n + i];
      if (Math.abs(x - y) > 4 * EPS * Math.max(Math.abs(x), Math.abs(y))) return false;
    }
  }
  return true;
}

function without(values: Complex[], value: number, times: number): Complex[] {
  const gap = (z: Complex) => Math.hypot(z.re - value, z.im);
  return [...values].sort((p, q) => gap(p) - gap(q)).slice(times);
}

/**
 * Which of the approximate values stand for a whole number (or a short decimal), decided without
 * rounding. A repeated eigenvalue comes out of the numerical method as a small cloud around it;
 * this puts it back together, with a clean basis of directions.
 */
function wholeValues(
  a: Whole,
  approximate: readonly Complex[]
): { value: number; times: number; basis: number[][] }[] {
  const n = a.rows;
  const tried = new Set<bigint>();
  const out = [];
  for (const z of approximate) {
    const guess = Math.round(z.re * a.scale);
    if (!Number.isSafeInteger(guess) || Math.abs(z.im * a.scale) > 0.5) continue;
    const m = BigInt(guess);
    if (tried.has(m)) continue;
    tried.add(m);
    const shifted = a.d.map((row, i) => row.map((x, j) => (i === j ? x - m : x)));
    if (rankWhole(shifted, n) === n) continue;
    // how often it is repeated: what is left after shifting again and again
    let power = shifted;
    for (let k = 1; k < n; k *= 2) power = mulWhole(power, power);
    out.push({
      value: guess / a.scale,
      times: n - rankWhole(power, n),
      basis: kernelWhole(shifted, n)
    });
  }
  return out;
}

/** Gram–Schmidt. For a symmetric matrix the directions can always be chosen at right angles. */
function orthogonal(basis: number[][]): number[][] {
  const out: number[][] = [];
  for (const v of basis) {
    let w = v;
    for (const u of out) {
      const uu = u.reduce((s, x) => s + x * x, 0);
      const k = w.reduce((s, x, i) => s + x * u[i], 0) / uu;
      w = w.map((x, i) => {
        const y = x - k * u[i];
        return Math.abs(y) < 1e-14 * (Math.abs(x) + Math.abs(k * u[i])) ? 0 : y;
      });
    }
    out.push(w);
  }
  return out;
}

/** Jacobi's method: turn one pair of axes at a time until nothing is left off the diagonal. */
function jacobi(a: Matrix): { values: number[]; vectors: number[][] } {
  const n = a.rows;
  const m = Array.from({ length: n }, (_, i) =>
    Float64Array.from({ length: n }, (_, j) => (a.d[i * n + j] + a.d[j * n + i]) / 2)
  );
  const v = Array.from({ length: n }, (_, i) => {
    const row = new Float64Array(n);
    row[i] = 1;
    return row;
  });
  let turned = true;
  for (let sweep = 0; turned && sweep < 60; sweep++) {
    turned = false;
    for (let p = 0; p < n - 1; p++) {
      tick(n * n);
      for (let q = p + 1; q < n; q++) {
        const mp = m[p];
        const mq = m[q];
        const g = mp[q];
        if (Math.abs(g) <= 1e-17 * (Math.abs(mp[p]) + Math.abs(mq[q])) || Math.abs(g) < 1e-300) {
          continue;
        }
        turned = true;
        const theta = (mq[q] - mp[p]) / (2 * g);
        const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        const pp = mp[p] - t * g;
        const qq = mq[q] + t * g;
        const vp = v[p];
        const vq = v[q];
        for (let k = 0; k < n; k++) {
          const x = mp[k];
          const y = mq[k];
          mp[k] = c * x - s * y;
          mq[k] = s * x + c * y;
          const x2 = vp[k];
          const y2 = vq[k];
          vp[k] = c * x2 - s * y2;
          vq[k] = s * x2 + c * y2;
        }
        for (let k = 0; k < n; k++) {
          m[k][p] = mp[k];
          m[k][q] = mq[k];
        }
        mp[p] = pp;
        mq[q] = qq;
        mp[q] = 0;
        mq[p] = 0;
      }
    }
  }
  return { values: m.map((row, i) => row[i]), vectors: v.map((row) => Array.from(row)) };
}

// ---------------------------------------------------------------------------------------------
// not symmetric: Hessenberg form, shifted QR, inverse iteration
// ---------------------------------------------------------------------------------------------

interface Hessenberg {
  /** Zero below the first diagonal under the main one. */
  h: Float64Array[];
  /** A = Q H Qᵀ */
  q: Float64Array[];
}

function hessenberg(a: Matrix): Hessenberg {
  const n = a.rows;
  const h = Array.from({ length: n }, (_, i) =>
    Float64Array.from({ length: n }, (_, j) => a.d[i * n + j])
  );
  const q = Array.from({ length: n }, (_, i) => {
    const row = new Float64Array(n);
    row[i] = 1;
    return row;
  });
  const u = new Float64Array(n);
  for (let k = 0; k < n - 2; k++) {
    tick(n * n);
    let size = 0;
    for (let i = k + 2; i < n; i++) size = Math.max(size, Math.abs(h[i][k]));
    if (size === 0) continue;
    size = Math.max(size, Math.abs(h[k + 1][k]));
    let norm = 0;
    for (let i = k + 1; i < n; i++) {
      u[i] = h[i][k] / size;
      norm += u[i] * u[i];
    }
    const g = u[k + 1] > 0 ? -Math.sqrt(norm) : Math.sqrt(norm);
    norm -= u[k + 1] * g;
    u[k + 1] -= g;
    // mirror from the left, then from the right
    for (let j = k; j < n; j++) {
      let f = 0;
      for (let i = k + 1; i < n; i++) f += u[i] * h[i][j];
      f /= norm;
      for (let i = k + 1; i < n; i++) h[i][j] -= f * u[i];
    }
    for (const rows of [h, q]) {
      for (let i = 0; i < n; i++) {
        const row = rows[i];
        let f = 0;
        for (let j = k + 1; j < n; j++) f += row[j] * u[j];
        f /= norm;
        for (let j = k + 1; j < n; j++) row[j] -= f * u[j];
      }
    }
    for (let i = k + 2; i < n; i++) h[i][k] = 0;
  }
  return { h, q };
}

/** All eigenvalues of a Hessenberg matrix: Francis' double shift, as in EISPACK's hqr. */
function francis(given: readonly Float64Array[]): Complex[] {
  const h = given.map((row) => row.slice());
  const out: Complex[] = [];
  let norm = 0;
  h.forEach((row, i) => {
    for (let j = Math.max(i - 1, 0); j < h.length; j++) norm += Math.abs(row[j]);
  });
  let shift = 0;
  let last = h.length - 1;
  let tries = 0;
  while (last >= 0) {
    tick(last * last);
    // the smallest block at the bottom that is cut off from the rest
    let l = last;
    for (; l > 0; l--) {
      const s = Math.abs(h[l - 1][l - 1]) + Math.abs(h[l][l]) || norm;
      if (Math.abs(h[l][l - 1]) <= EPS * s) {
        h[l][l - 1] = 0;
        break;
      }
    }
    let x = h[last][last];
    if (l === last) {
      out.push(real(x + shift));
      last--;
      tries = 0;
      continue;
    }
    let y = h[last - 1][last - 1];
    let w = h[last][last - 1] * h[last - 1][last];
    if (l === last - 1) {
      const p = (y - x) / 2;
      const q = p * p + w;
      const z = Math.sqrt(Math.abs(q));
      if (q >= 0) {
        const far = p + (p < 0 ? -z : z);
        out.push(real(x + shift + far), real(far === 0 ? x + shift : x + shift - w / far));
      } else {
        out.push(complex(x + shift + p, z), complex(x + shift + p, -z));
      }
      last -= 2;
      tries = 0;
      continue;
    }
    if (tries > 0 && tries % 10 === 0) {
      // going round in circles: an odd shift breaks the pattern
      shift += x;
      for (let i = 0; i <= last; i++) h[i][i] -= x;
      const s = Math.abs(h[last][last - 1]) + Math.abs(h[last - 1][last - 2]);
      x = y = 0.75 * s;
      w = -0.4375 * s * s;
    }
    if (++tries > 300) {
      out.push(...Array.from({ length: last + 1 }, () => real(NaN)));
      return out;
    }
    step(h, l, last, x, y, w);
  }
  return out;
}

/** One double QR step on rows and columns l … last. */
function step(h: Float64Array[], l: number, last: number, x: number, y: number, w: number): void {
  let p = 0;
  let q = 0;
  let r = 0;
  let m = last - 2;
  for (; m >= l; m--) {
    const z = h[m][m];
    const a = x - z;
    const b = y - z;
    p = (a * b - w) / h[m + 1][m] + h[m][m + 1];
    q = h[m + 1][m + 1] - z - a - b;
    r = h[m + 2][m + 1];
    const s = Math.abs(p) + Math.abs(q) + Math.abs(r) || 1;
    p /= s;
    q /= s;
    r /= s;
    if (m === l) break;
    const here = Math.abs(h[m][m - 1]) * (Math.abs(q) + Math.abs(r));
    const around = Math.abs(h[m - 1][m - 1]) + Math.abs(z) + Math.abs(h[m + 1][m + 1]);
    if (here <= EPS * Math.abs(p) * around) break;
  }
  for (let i = m + 2; i <= last; i++) {
    h[i][i - 2] = 0;
    if (i > m + 2) h[i][i - 3] = 0;
  }
  for (let k = m; k < last; k++) {
    const three = k !== last - 1;
    if (k !== m) {
      p = h[k][k - 1];
      q = h[k + 1][k - 1];
      r = three ? h[k + 2][k - 1] : 0;
      x = Math.abs(p) + Math.abs(q) + Math.abs(r);
      if (x === 0) continue;
      p /= x;
      q /= x;
      r /= x;
    }
    const s = p < 0 ? -Math.hypot(p, q, r) : Math.hypot(p, q, r);
    if (s === 0) continue;
    if (k !== m) h[k][k - 1] = -s * x;
    else if (l !== m) h[k][k - 1] = -h[k][k - 1];
    p += s;
    x = p / s;
    y = q / s;
    const z = r / s;
    q /= p;
    r /= p;
    for (let j = k; j <= last; j++) {
      let f = h[k][j] + q * h[k + 1][j];
      if (three) {
        f += r * h[k + 2][j];
        h[k + 2][j] -= f * z;
      }
      h[k + 1][j] -= f * y;
      h[k][j] -= f * x;
    }
    const end = Math.min(last, k + 3);
    for (let i = l; i <= end; i++) {
      const row = h[i];
      let f = x * row[k] + y * row[k + 1];
      if (three) {
        f += z * row[k + 2];
        row[k + 2] -= f * r;
      }
      row[k + 1] -= f * q;
      row[k] -= f;
    }
  }
}

/**
 * The direction that belongs to an eigenvalue: solving (H - λ) x = b blows up along it, whatever
 * b is. Another start for every copy of a repeated value finds another direction, if there is one.
 */
function inverseIteration({ h, q }: Hessenberg, value: Complex, copy: number): Complex[] {
  const n = h.length;
  tick(n * n);
  const re = h.map((row) => row.slice());
  const im = h.map(() => new Float64Array(n));
  let norm = 0;
  for (let i = 0; i < n; i++) {
    re[i][i] -= value.re;
    im[i][i] = -value.im;
    for (let j = Math.max(0, i - 1); j < n; j++) norm = Math.max(norm, Math.abs(h[i][j]));
  }
  const tiny = EPS * (norm || 1);
  const swapped: boolean[] = [];
  const factor: [re: number, im: number][] = [];
  for (let k = 0; k < n; k++) {
    if (k < n - 1) {
      swapped[k] =
        Math.hypot(re[k + 1][k], im[k + 1][k]) > Math.hypot(re[k][k], im[k][k]);
      if (swapped[k]) {
        [re[k], re[k + 1]] = [re[k + 1], re[k]];
        [im[k], im[k + 1]] = [im[k + 1], im[k]];
      }
    }
    if (Math.hypot(re[k][k], im[k][k]) < tiny) {
      re[k][k] = tiny;
      im[k][k] = 0;
    }
    if (k === n - 1) break;
    const [fr, fi] = over(re[k + 1][k], im[k + 1][k], re[k][k], im[k][k]);
    factor[k] = [fr, fi];
    for (let j = k + 1; j < n; j++) {
      re[k + 1][j] -= fr * re[k][j] - fi * im[k][j];
      im[k + 1][j] -= fr * im[k][j] + fi * re[k][j];
    }
  }
  const xr = Float64Array.from({ length: n }, (_, i) => 1 + copy * Math.cos(1.7 * copy * (i + 1)));
  const xi = new Float64Array(n);
  for (let round = 0; round < 3; round++) {
    for (let k = 0; k < n - 1; k++) {
      if (swapped[k]) {
        [xr[k], xr[k + 1]] = [xr[k + 1], xr[k]];
        [xi[k], xi[k + 1]] = [xi[k + 1], xi[k]];
      }
      const [fr, fi] = factor[k];
      xr[k + 1] -= fr * xr[k] - fi * xi[k];
      xi[k + 1] -= fr * xi[k] + fi * xr[k];
    }
    for (let k = n - 1; k >= 0; k--) {
      let sr = xr[k];
      let si = xi[k];
      for (let j = k + 1; j < n; j++) {
        sr -= re[k][j] * xr[j] - im[k][j] * xi[j];
        si -= re[k][j] * xi[j] + im[k][j] * xr[j];
      }
      [xr[k], xi[k]] = over(sr, si, re[k][k], im[k][k]);
    }
    let size = 0;
    for (let k = 0; k < n; k++) size = Math.max(size, Math.abs(xr[k]), Math.abs(xi[k]));
    for (let k = 0; k < n; k++) {
      xr[k] /= size;
      xi[k] /= size;
    }
  }
  return q.map((row) => {
    let sr = 0;
    let si = 0;
    for (let j = 0; j < n; j++) {
      sr += row[j] * xr[j];
      si += row[j] * xi[j];
    }
    // rounding of the turn back: entries this small are zero
    return complex(Math.abs(sr) < 1e-15 ? 0 : sr, Math.abs(si) < 1e-15 ? 0 : si);
  });
}

/** (a + bi) / (c + di) */
function over(a: number, b: number, c: number, d: number): [number, number] {
  if (d === 0) return [a / c, b / c];
  if (Math.abs(c) >= Math.abs(d)) {
    const r = d / c;
    const s = c + d * r;
    return [(a + b * r) / s, (b - a * r) / s];
  }
  const r = c / d;
  const s = c * r + d;
  return [(a * r + b) / s, (b * r - a) / s];
}
