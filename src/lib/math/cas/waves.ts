/**
 * Integrals of powers of x times e^(ax) times sines and cosines. Products of sines and cosines are
 * first turned into sums, and then every piece has a formula.
 */

import { add, div, mul, negate, pow, scale, sub, sumOf } from './algebra';
import {
  E,
  HALF,
  ONE,
  TWO,
  ZERO,
  baseOf,
  exponentOf,
  factorsOf,
  isFn,
  isZero,
  q,
  s,
  small,
  type Ex
} from './ex';
import { spend } from './fuel';
import { fn } from './fns';
import { polynomialIn } from './lines';
import { depends } from './tree';

type Shape = 'sin' | 'cos' | 'sinh' | 'cosh';
/** `times` · shape(angle), or just `times` without a shape. */
interface Wave {
  readonly times: Ex;
  readonly shape?: Shape;
  readonly angle: Ex;
}

const SHAPES: ReadonlySet<string> = new Set(['sin', 'cos', 'sinh', 'cosh']);
const isRound = (shape: Shape): boolean => shape === 'sin' || shape === 'cos';

/** `u` as a + b v, or null. */
export function straight(u: Ex, v: string): [a: Ex, b: Ex] | null {
  const line = polynomialIn(u, v);
  return line && line.length === 2 ? [line[0], line[1]] : null;
}

export function integrateWave(x: Ex, v: string): Ex | null {
  let power = 0;
  const upstairs: Ex[] = [];
  let waves: Wave[] = [{ times: ONE, angle: ZERO }];
  const front: Ex[] = [];
  for (const f of factorsOf(x)) {
    if (!depends(f, v)) {
      front.push(f);
      continue;
    }
    const [b, e] = [baseOf(f), exponentOf(f)];
    const k = small(e, 12);
    if (b.t === 's' && k !== null && k > 0) power += k;
    else if (!depends(b, v) && straight(e, v)) upstairs.push(b === E ? e : mul(e, fn('ln', b)));
    else if (b.t === 'f' && !b.own && SHAPES.has(b.name) && k !== null && k > 0 && straight(b.args[0], v)) {
      for (let i = 0; i < k; i++) {
        const other = { times: ONE, shape: b.name as Shape, angle: b.args[0] };
        waves = waves.flatMap((w) => meet(w, other) ?? []);
        if (!waves.length) return null;
        spend(waves.length);
      }
      waves = gather(waves);
    } else return null;
  }
  const rate = upstairs.length ? straight(sumOf(upstairs), v) : null;
  if (rate && waves.some((w) => w.shape && !isRound(w.shape))) return null;
  const whole = upstairs.length ? pow(E, sumOf(upstairs)) : ONE;
  const parts = waves.map((w) => {
    const done = integrateOne(power, rate ? rate[1] : ZERO, w, v);
    return done && mul(w.times, done);
  });
  if (parts.some((p) => !p)) return null;
  return mul(...front, whole, sumOf(parts as Ex[]));
}

/** sin a cos b = (sin(a + b) + sin(a - b))/2 and its relatives. */
function meet(a: Wave, b: Wave): Wave[] | null {
  const times = mul(a.times, b.times);
  if (!a.shape) return [{ ...b, times }];
  if (!b.shape) return [{ ...a, times }];
  if (isRound(a.shape) !== isRound(b.shape)) return null;
  const odd = (w: Wave): boolean => w.shape === 'sin' || w.shape === 'sinh';
  if (odd(b) && !odd(a)) return meet(b, a);
  const [even, uneven]: [Shape, Shape] = isRound(a.shape) ? ['cos', 'sin'] : ['cosh', 'sinh'];
  const half = scale(HALF, times);
  const [up, down] = [add(a.angle, b.angle), sub(a.angle, b.angle)];
  if (odd(a) && !odd(b)) {
    return [
      { times: half, shape: uneven, angle: up },
      { times: half, shape: uneven, angle: down }
    ];
  }
  // sin a sin b = (cos(a - b) - cos(a + b))/2, and sinh the other way round
  const signs = isRound(a.shape) ? [negate(half), half] : [half, negate(half)];
  const [first, second] = odd(a) ? signs : [half, half];
  return [
    { times: first, shape: even, angle: up },
    { times: second, shape: even, angle: down }
  ];
}

/** Adds up waves with the same angle; an angle of zero is a plain number. */
function gather(waves: readonly Wave[]): Wave[] {
  const seen = new Map<string, Wave>();
  for (const w of waves) {
    let one = w;
    if (w.shape && isZero(w.angle)) {
      const value = fn(w.shape, w.angle);
      one = { times: mul(w.times, value), angle: ZERO };
    }
    const key = `${one.shape} ${one.angle.key}`;
    const old = seen.get(key);
    seen.set(key, old ? { ...old, times: add(old.times, one.times) } : one);
  }
  return [...seen.values()].filter((w) => !isZero(w.times));
}

/** The integral of v^k e^(rate v) wave, without the factor e^(rate v). */
function integrateOne(k: number, rate: Ex, w: Wave, v: string): Ex | null {
  const x = s(v);
  const lower = (step: (k: number) => Ex): Ex => {
    let out = step(0);
    for (let i = 1; i <= k; i++) out = step(i);
    return out;
  };
  if (!w.shape) {
    if (isZero(rate)) return scale(q(1, k + 1), pow(x, q(k + 1)));
    let last: Ex = ZERO;
    return lower((i) => (last = div(sub(pow(x, q(i)), scale(q(i), last)), rate)));
  }
  const line = straight(w.angle, v);
  if (!line) return null;
  const turn = line[1];
  const round = isRound(w.shape);
  if (!round && !isZero(rate)) return null;
  const [even, uneven] = round ? ['cos', 'sin'] : ['cosh', 'sinh'];
  const [c, h] = [fn(even, w.angle), fn(uneven, w.angle)];
  // integrals of e^(rate v) sin and e^(rate v) cos
  const size = round ? add(pow(rate, TWO), pow(turn, TWO)) : turn;
  const base = round
    ? {
        sin: (s1: Ex, c1: Ex): Ex => div(sub(mul(rate, s1), mul(turn, c1)), size),
        cos: (s1: Ex, c1: Ex): Ex => div(add(mul(rate, c1), mul(turn, s1)), size)
      }
    : { sin: (_: Ex, c1: Ex): Ex => div(c1, size), cos: (s1: Ex): Ex => div(s1, size) };
  // by parts: [v^i f] = v^i F - i [v^(i-1) F], where F is again made of a sine and a cosine
  let [sines, cosines]: [Ex, Ex] = [ZERO, ZERO];
  for (let i = 0; i <= k; i++) {
    const xi = pow(x, q(i));
    const [s1, c1]: [Ex, Ex] = [
      sub(mul(xi, h), scale(q(i), sines)),
      sub(mul(xi, c), scale(q(i), cosines))
    ];
    [sines, cosines] = [base.sin(s1, c1), base.cos(s1, c1)];
  }
  return w.shape === 'sin' || w.shape === 'sinh' ? sines : cosines;
}

