/**
 * What an expression looks like very close to a point: c0 + c1 t + c2 t^2 + ... in a small step t,
 * possibly starting with 1/t, and possibly multiplied by something like e^(1/t) that outgrows every
 * power. Taylor polynomials and limits are both read off from this.
 */

import { add, div, mul, negate, pow, prodOf, scale, sub, sumOf } from './algebra';
import { inBasics } from './basics';
import { differentiateTimes } from './diff';
import {
  E,
  INF,
  MINUS,
  MINUS_INF,
  ONE,
  ZERO,
  equal,
  isFn,
  isScalar,
  isWhole,
  isZero,
  q,
  s,
  small,
  type Box,
  type Ex,
  type Fn
} from './ex';
import { spend, withFuel } from './fuel';
import { fn, own, signOf } from './fns';
import { tidy } from './lines';
import { evaluate, holds } from './numeric';
import { provenZero } from './prove';
import { randomFrom } from './sample';
import { constant, depends, freshName, namesIn, replace, some } from './tree';

/** c[0] t^low + c[1] t^(low + 1) + ..., known up to the last coefficient. */
interface Series {
  readonly low: number;
  readonly c: readonly Ex[];
}
/** e^(grow) times a series, where every term of `grow` runs off to infinity. */
interface Local {
  readonly grow: Series;
  readonly s: Series;
}

/** ln t, which goes to minus infinity more slowly than any power. */
const LOG = s('\u00a7log');
const hasLog = (x: Ex): boolean => some(x, (y) => y === LOG || equal(y, LOG));

/** The method does not apply here. */
class NoSeries extends Error {}
const none = (): never => {
  throw new NoSeries();
};

const isNothing = (x: Ex): boolean => isZero(x) || (x.t !== 'q' && provenZero(x));

class Expansion {
  constructor(
    private readonly v: string,
    /** What `v` is in terms of t. */
    private readonly start: Series,
    /** How many coefficients to keep. */
    private readonly n: number,
    /** True when t only goes through positive numbers, so that |t| = t. */
    private readonly oneSided: boolean,
    private readonly near: (cond: Ex) => boolean | null
  ) {}

  private constantSeries(x: Ex): Series {
    return { low: 0, c: Array.from({ length: this.n }, (_, i) => (i === 0 ? x : ZERO)) };
  }
  private readonly nothing: Series = { low: Infinity, c: [] };
  private plain(series: Series): Local {
    return { grow: this.nothing, s: series };
  }

  of(x: Ex): Local {
    spend(this.n);
    if (!depends(x, this.v)) return this.plain(this.constantSeries(x));
    switch (x.t) {
      case 's':
        return this.plain(this.start);
      case '+':
        return x.terms.map((t) => this.of(t)).reduce((a, b) => this.plus(a, b));
      case '*':
        return x.fs
          .map((f) => this.of(f))
          .reduce((a, b) => this.times(a, b), this.plain(this.constantSeries(x.c)));
      case '^':
        return this.power(x.b, x.e);
      case 'f':
        return this.function(x);
      case 'x':
        return this.box(x);
      default:
        return none();
    }
  }

  private plus(a: Local, b: Local): Local {
    const race = compareGrowth(a.grow, b.grow);
    // e^x + x: next to the winner the other one is nothing at all
    if (race > 0) return a;
    if (race < 0) return b;
    return { grow: a.grow, s: trim(addSeries(a.s, b.s)) };
  }
  private times(a: Local, b: Local): Local {
    return { grow: trim(addSeries(a.grow, b.grow, true)), s: timesSeries(a.s, b.s) };
  }

  private power(b: Ex, e: Ex): Local {
    if (!depends(e, this.v)) {
      const base = this.of(b);
      const k = small(e, 40);
      if (k !== null && k >= 0) {
        let out = this.plain(this.constantSeries(ONE));
        for (let i = 0; i < k; i++) out = this.times(out, base);
        return out;
      }
      return { grow: scaleSeries(e, base.grow), s: this.raise(base.s, e) };
    }
    const exponent = this.of(equal(b, E) ? e : mul(e, fn('ln', b)));
    if (exponent.grow.c.length) return none();
    return this.exp(exponent.s);
  }

  /** (c t^k (1 + u))^r = c^r t^(k r) (1 + r u + r(r - 1)/2 u^2 + ...) */
  private raise(base: Series, r: Ex): Series {
    const { low, c } = trim(base);
    if (!c.length) return none();
    const shift = low === 0 ? ZERO : scale(q(low), r);
    const k = small(shift, 1000);
    if (k === null) return none();
    if (!isWhole(r) && signOf(c[0]) < 0) return none();
    if (!this.oneSided && low !== 0 && !isWhole(r)) return none();
    // w = (1 + u)^r satisfies w' (1 + u) = r u' w
    const u = c.map((x) => tidy(div(x, c[0])));
    const w: Ex[] = [ONE];
    for (let i = 1; i < u.length; i++) {
      const parts: Ex[] = [];
      for (let j = 1; j <= i; j++) {
        parts.push(mul(sub(scale(q(j), r), q(i - j)), u[j], w[i - j]));
      }
      w.push(tidy(scale(q(1, i), sumOf(parts))));
    }
    const front = pow(c[0], r);
    return { low: k, c: w.map((x) => tidy(mul(front, x))) };
  }

  private exp(series: Series): Local {
    const grow: Ex[] = [];
    let shift = 0;
    let first: Ex = ZERO;
    const rest: Ex[] = Array.from({ length: this.n }, () => ZERO);
    series.c.forEach((x, i) => {
      const k = series.low + i;
      if (k < 0) grow[i] = x;
      else if (k === 0) first = x;
      else if (k < this.n) rest[k] = x;
    });
    if (hasLog(first)) {
      // e^(a + k ln t) = e^a t^k
      const rate = tidy(sub(replace(first, LOG, ONE), replace(first, LOG, ZERO)));
      const k = small(rate, 1000);
      const rest = replace(first, LOG, ZERO);
      if (k === null || !isZero(tidy(sub(first, add(mul(rate, LOG), rest))))) return none();
      shift = k;
      first = replace(first, LOG, ZERO);
    }
    const known = Math.min(this.n, series.low + series.c.length);
    if (known < 1) return none();
    const w: Ex[] = [ONE];
    for (let i = 1; i < known; i++) {
      const parts = Array.from({ length: i }, (_, j) => mul(q(j + 1), rest[j + 1], w[i - j - 1]));
      w.push(tidy(scale(q(1, i), sumOf(parts))));
    }
    const front = pow(E, first);
    return {
      grow: trim({ low: series.low, c: Array.from(grow, (x) => x ?? ZERO) }),
      s: { low: shift, c: w.map((x) => tidy(mul(front, x))) }
    };
  }

  private log(base: Local): Series {
    const { low, c } = trim(base.s);
    if (!c.length || signOf(c[0]) < 0) return none();
    if (low !== 0 && !this.oneSided) return none();
    const u = c.map((x) => tidy(div(x, c[0])));
    // w = ln(1 + u), so w' (1 + u) = u'
    const w: Ex[] = [ZERO];
    for (let i = 1; i < u.length; i++) {
      const parts = Array.from({ length: i - 1 }, (_, j) => mul(q(j + 1), w[j + 1], u[i - j - 1]));
      w.push(tidy(sub(u[i], scale(q(1, i), sumOf(parts)))));
    }
    w[0] = add(fn('ln', c[0]), scale(q(low), LOG));
    return addSeries({ low: 0, c: w }, base.grow, true);
  }

  /** Far out, cosh x is e^x/2 and a bell curve is e^(-x^2/2): only there do they need taking apart. */
  private function(x: Fn): Local {
    if (x.args.slice(1).some((a) => depends(a, this.v))) return this.plain(this.bySlopes(x));
    const inner = this.of(x.args[0]);
    const runsAway = inner.grow.c.length > 0 || trim(inner.s).low < 0;
    const basic = runsAway && FAR.has(x.name) ? inBasics(x) : null;
    return basic ? this.of(basic) : this.plain(this.call(x, inner));
  }

  private call(x: Fn, inner: Local): Series {
    if (isFn(x, 'ln')) return this.log(inner);
    if (inner.grow.c.length) {
      const end = this.atEnd(x, compareGrowth(inner.grow, this.nothing) < 0 ? ZERO : null, inner);
      return end ? this.constantSeries(end) : none();
    }
    const u = trim(inner.s);
    if (!x.own && JUMPS.has(x.name)) return this.jump(x, u);
    if (u.low < 0) {
      const end = this.atEnd(x, null, inner);
      return end ? this.constantSeries(end) : none();
    }
    const at = u.low === 0 && u.c.length ? u.c[0] : ZERO;
    if (hasLog(at)) return none();
    if (!x.own && (x.name === 'sin' || x.name === 'cos')) return this.wave(x.name, at, u);
    return this.compose(x, at, u);
  }

  /** arctan and friends level off when what is inside runs away. */
  private atEnd(x: Fn, value: Ex | null, inner: Local): Ex | null {
    if (value) return x.own ? null : fn(x.name, value, ...x.args.slice(1));
    const way = limitOfLocal(inner);
    if (!way || x.own || !LEVELS.has(x.name)) return null;
    return fn(x.name, way);
  }

  /** f(a + u) = f(a) + f'(a) u + f''(a) u^2/2 + ... */
  private compose(x: Fn, at: Ex, u: Series): Series {
    const name = freshName();
    const f = x.own
      ? own(x.name, [s(name), ...x.args.slice(1)], x.primes)
      : fn(x.name, s(name), ...x.args.slice(1));
    return this.stack(f, name, at, u);
  }

  private stack(f: Ex, name: string, at: Ex, u: Series): Series {
    const step = at === ZERO || u.low > 0 ? u : { low: 0, c: [ZERO, ...u.c.slice(1)] };
    let out: Series = this.constantSeries(ZERO);
    let powerOfU: Series = this.constantSeries(ONE);
    let slope = f;
    let count = ONE as Ex;
    for (let k = 0; k < this.n; k++) {
      if (k > 0) {
        slope = differentiateTimes(slope, name, 1);
        count = scale(q(k), count);
        powerOfU = timesSeries(powerOfU, trim(step));
        if (powerOfU.low >= this.n) break;
      }
      if (isZero(slope)) break;
      const value = replace(slope, s(name), at);
      out = addSeries(out, scaleSeries(div(value, count), powerOfU));
    }
    return out;
  }

  /** Anything smooth, by differentiating it again and again: integrals up to x, f(x, y). */
  private bySlopes(x: Ex): Series {
    const { low, c } = this.start;
    if (low < 0) return none();
    const at = low === 0 ? c[0] : ZERO;
    return this.stack(x, this.v, at, this.start);
  }

  private wave(name: 'sin' | 'cos', at: Ex, u: Series): Series {
    const step = Array.from({ length: this.n }, (_, i) => (i === 0 ? ZERO : (u.c[i - u.low] ?? ZERO)));
    const known = Math.min(this.n, u.low + u.c.length);
    const [h, c]: [Ex[], Ex[]] = [[fn('sin', at)], [fn('cos', at)]];
    for (let i = 1; i < known; i++) {
      const sum = (of: readonly Ex[]): Ex => {
        const parts = Array.from({ length: i }, (_, j) => mul(q(j + 1), step[j + 1], of[i - j - 1]));
        return tidy(scale(q(1, i), sumOf(parts)));
      };
      const [up, down] = [sum(c), sum(h)];
      h.push(up);
      c.push(negate(down));
    }
    return { low: 0, c: name === 'sin' ? h : c };
  }

  /** |u|, sign u, floor u ...: smooth except where u passes a certain value. */
  private jump(x: Fn, u: Series): Series {
    if (!u.c.length) return none();
    const first = u.c[0];
    const side = this.oneSided || u.low === 0 || (u.low % 2 === 0 && x.name === 'abs') ? signOf(first) : 0;
    if (x.name === 'floor' || x.name === 'ceil' || x.name === 'round') {
      if (u.low < 0) return none();
      const at = u.low === 0 ? first : ZERO;
      const shifted = x.name === 'round' ? add(at, q(1, 2)) : at;
      if (!isWhole(shifted)) return this.constantSeries(fn(x.name, at));
      const next = u.low > 0 ? first : u.c.slice(1).find((y) => !isNothing(y));
      const way = this.oneSided && next ? signOf(next) : 0;
      if (!way) return none();
      if (x.name === 'ceil') return this.constantSeries(way > 0 ? add(shifted, ONE) : shifted);
      return this.constantSeries(way > 0 ? shifted : sub(shifted, ONE));
    }
    if (!side) return none();
    switch (x.name) {
      case 'abs':
        return side > 0 ? u : scaleSeries(MINUS, u);
      case 'sign':
        return this.constantSeries(q(side));
      case 'step':
        return this.constantSeries(side > 0 ? ONE : ZERO);
      default:
        return side > 0 ? u : this.constantSeries(ZERO);
    }
  }

  private box(x: Box): Local {
    const n = x.node;
    if (n.k === 'cases' || n.k === 'when') {
      const rows = n.k === 'when' ? [{ when: true }] : n.rows;
      let i = 0;
      for (const row of rows) {
        const [value, when] = [x.kids[i], row.when ? x.kids[i + 1] : null];
        i += row.when ? 2 : 1;
        const here = when ? this.near(when) : true;
        if (here === null) return none();
        if (here) return this.of(value);
      }
      return none();
    }
    if (!isScalar(x) || n.k === 'lim' || n.k === 'call') return none();
    return this.plain(this.bySlopes(x));
  }
}

const JUMPS = new Set(['abs', 'sign', 'step', 'relu', 'floor', 'ceil', 'round']);
const LEVELS = new Set(['arctan', 'erf', 'gausscdf', 'arcsinh', 'arccosh', 'gelu']);
const FAR = new Set(['sinh', 'cosh', 'tanh', 'sigmoid', 'softplus', 'gauss']);

function trim(a: Series): Series {
  let i = 0;
  while (i < a.c.length && isNothing(a.c[i])) i++;
  return i ? { low: a.low + i, c: a.c.slice(i) } : a;
}

/** `exact`: the series simply stops, instead of being cut off. */
function addSeries(a: Series, b: Series, exact = false): Series {
  if (!a.c.length && a.low === Infinity) return b;
  if (!b.c.length && b.low === Infinity) return a;
  const low = Math.min(a.low, b.low);
  const ends = [a.low + a.c.length, b.low + b.c.length];
  const end = exact ? Math.max(...ends) : Math.min(...ends);
  const at = (x: Series, k: number): Ex => x.c[k - x.low] ?? ZERO;
  return {
    low,
    c: Array.from({ length: Math.max(0, end - low) }, (_, i) => tidy(add(at(a, low + i), at(b, low + i))))
  };
}

function timesSeries(a: Series, b: Series): Series {
  const n = Math.min(a.c.length, b.c.length);
  spend(n * n);
  return {
    low: a.low + b.low,
    c: Array.from({ length: n }, (_, i) =>
      tidy(sumOf(Array.from({ length: i + 1 }, (_, j) => mul(a.c[j], b.c[i - j]))))
    )
  };
}
const scaleSeries = (c: Ex, a: Series): Series => ({ low: a.low, c: a.c.map((x) => tidy(mul(c, x))) });

/** The sign of c for t close to zero, where c may contain ln t, which is on its way down. */
function signNear(c: Ex): number {
  if (!hasLog(c)) return signOf(c);
  const { grow, s: series } = atLog(c);
  return grow.c.length || !series.c.length ? 0 : signNear(series.c[0]);
}
/** c far down the axis of ln t, as a series of its own. */
function atLog(c: Ex): Local {
  const name = freshName();
  const start = { low: -1, c: [MINUS, ZERO, ZERO, ZERO] };
  const { grow, s: series } = new Expansion(name, start, 4, true, () => null).of(replace(c, LOG, s(name)));
  return { grow: trim(grow), s: trim(series) };
}

/** Which of e^a and e^b wins: 1, -1, or 0 when they keep pace. */
function compareGrowth(a: Series, b: Series): number {
  const gap = trim(addSeries(a, scaleSeries(MINUS, b), true));
  if (!gap.c.length) return 0;
  return signNear(gap.c[0]) || none();
}

/** Where it is heading as t goes to zero from above. */
function limitOfLocal({ grow, s: series }: Local): Ex | null {
  const { low, c } = trim(series);
  const race = trim(grow);
  if (!c.length) return race.c.length || low <= 0 ? null : ZERO;
  if (race.c.length) {
    const sign = signNear(race.c[0]);
    if (!sign) return null;
    if (sign < 0) return ZERO;
    const way = signNear(c[0]);
    return way ? (way > 0 ? INF : MINUS_INF) : null;
  }
  if (low > 0) return ZERO;
  if (low < 0) {
    const way = signNear(c[0]);
    return way ? (way > 0 ? INF : MINUS_INF) : null;
  }
  return hasLog(c[0]) ? limitOfLocal(atLog(c[0])) : c[0];
}

/** Coefficients of (v - at)^0, (v - at)^1, ... or null when there is no such series. */
export function taylorOf(x: Ex, v: string, at: Ex, order: number): Ex[] | null {
  if (!isScalar(at) || some(at, (y) => equal(y, INF))) return null;
  for (const extra of [1, 4, 9]) {
    const n = order + extra;
    const start = startAt(at, 1, n);
    const local = attempt(() => new Expansion(v, start, n, false, near(v, at, 0)).of(x));
    if (!local || trim(local.grow).c.length) return null;
    const { low, c } = trim(local.s);
    if (!c.length) return Array.from({ length: order + 1 }, () => ZERO);
    if (low < 0 || c.some(hasLog)) return null;
    if (low + c.length <= order) continue;
    return Array.from({ length: order + 1 }, (_, k) => c[k - low] ?? ZERO);
  }
  return null;
}

const startAt = (at: Ex, way: 1 | -1, n: number): Series => {
  const zeros = Array.from({ length: n }, () => ZERO);
  const step = q(way);
  if (isZero(at)) return { low: 1, c: [step, ...zeros.slice(1)] };
  return { low: 0, c: [at, step, ...zeros.slice(2)] };
};

/** `x` as `v` goes to `to`, from one side or from both. Null when unknown or when there is none. */
export function limitOf(x: Ex, v: string, to: Ex, side?: 1 | -1): Ex | null {
  const ends = equal(to, INF) || equal(to, MINUS_INF);
  const ways: (1 | -1)[] = ends ? [1] : side ? [side] : [1, -1];
  const found = ways.map((way) => oneSided(x, v, to, way));
  if (found.some((f) => f === null)) return null;
  const [a, b = a] = found as Ex[];
  return equal(a, b) || (!isEndless(a) && !isEndless(b) && provenZero(sub(a, b))) ? a : null;
}
const isEndless = (x: Ex): boolean => equal(x, INF) || equal(x, MINUS_INF);

function oneSided(x: Ex, v: string, to: Ex, way: 1 | -1): Ex | null {
  if (!depends(x, v)) return x;
  const ends = isEndless(to);
  // v = to + way t^m, or v = 1/t^m far out; roots of t need m > 1
  for (const m of [1, 2, 3, 6]) {
    for (const n of [4, 9]) {
      const zeros = Array.from({ length: Math.max(n, m + 1) }, () => ZERO);
      const start: Series = ends
        ? { low: -m, c: [equal(to, INF) ? ONE : MINUS, ...zeros.slice(1)] }
        : isZero(to)
          ? { low: m, c: [q(way), ...zeros.slice(1)] }
          : { low: 0, c: zeros.map((z, i) => (i === 0 ? to : i === m ? q(way) : z)) };
      const local = attempt(() => new Expansion(v, start, zeros.length, true, near(v, to, way)).of(x));
      const limit = local && attempt(() => limitOfLocal(local));
      if (limit && !hasLog(limit)) return isPlausible(x, v, to, way, limit) ? limit : null;
      if (!local) break;
    }
  }
  return squeezed(x, v, to, way);
}

/** x sin(1/x) goes to zero although the sine never settles: it is held between -x and x. */
function squeezed(x: Ex, v: string, to: Ex, way: 1 | -1): Ex | null {
  if (x.t !== '*') return null;
  const isHeld = (f: Ex): boolean => isFn(f, 'sin') || isFn(f, 'cos');
  const insideOf = (f: Ex): Ex => (f.t === '^' && isWhole(f.e) && f.e.n > 0n ? f.b : f);
  const held = x.fs.filter((f) => depends(f, v) && isHeld(insideOf(f)));
  if (!held.length) return null;
  const rest = prodOf([x.c, ...x.fs.filter((f) => !held.includes(f))]);
  const limit = depends(rest, v) ? oneSided(rest, v, to, way) : null;
  return limit && isZero(limit) ? ZERO : null;
}

function attempt<T>(run: () => T): T | null {
  try {
    return withFuel(150_000, run, () => null);
  } catch (error) {
    if (error instanceof NoSeries) return null;
    throw error;
  }
}

/** Whether a condition holds right next to the point; null when that depends. */
function near(v: string, at: Ex, way: 1 | -1 | 0): (cond: Ex) => boolean | null {
  return (cond) => {
    if (!constant(at) || [...namesIn(cond)].some((name) => name !== v)) return null;
    const point = evaluate(at, {});
    const steps = (way ? [way] : [1, -1]).flatMap((w) => [1e-5 * w, 1e-8 * w]);
    const seen = steps.map((h) =>
      holds(cond, {
        [v]: Number.isFinite(point)
          ? point + h * Math.max(1, Math.abs(point))
          : Math.sign(point) / Math.abs(h)
      })
    );
    return seen.every((b) => b === seen[0]) ? seen[0] : null;
  };
}

/** Compares a limit with the actual values on the way there. */
function isPlausible(x: Ex, v: string, to: Ex, way: 1 | -1, limit: Ex): boolean {
  const names = [...new Set([...namesIn(x), ...namesIn(to)])].filter((name) => name !== v);
  const next = randomFrom('limit');
  let agreed = names.length === 0 ? 0 : -1;
  for (let i = 0; i < (names.length ? 6 : 1); i++) {
    const env = Object.fromEntries(names.map((name) => [name, 0.3 + 2 * next()]));
    const [goal, end] = [evaluate(limit, env), evaluate(to, env)];
    const off = [1e-1, 1e-2, 1e-3, 1e-4, 1e-5].map((h) => {
      const at = Number.isFinite(end) ? end + way * h : Math.sign(end) / h;
      const y = evaluate(x, { ...env, [v]: at });
      return Number.isFinite(goal) ? Math.abs(y - goal) : goal > 0 ? -y : y;
    });
    const seen = off.filter((d) => !Number.isNaN(d));
    if (seen.length < 2 || Number.isNaN(goal)) continue;
    const best = Math.min(...seen);
    const closer = best < seen[0] || best < 1e-9 * Math.max(1, Math.abs(goal));
    if (!closer) return false;
    agreed = 1;
  }
  return agreed >= 0;
}

