/** Most functions are combinations of e^x, ln, sin, cos, |x| and factorials. */

import { add, div, mul, negate, pow, scale, sqrt, sub } from './algebra';
import { E, HALF, MINUS, ONE, PI, TWO, ZERO, q, type Ex, type Fn } from './ex';
import { fn } from './fns';

/** The same function written with more basic ones, or null when it is basic itself. */
export const inBasics = (x: Fn): Ex | null => (x.own ? null : (BASIC[x.name]?.(...x.args) ?? null));

const BASIC: Readonly<Record<string, (...args: Ex[]) => Ex | null>> = {
  tan: (x) => div(fn('sin', x), fn('cos', x)),
  cot: (x) => div(fn('cos', x), fn('sin', x)),
  sec: (x) => pow(fn('cos', x), MINUS),
  csc: (x) => pow(fn('sin', x), MINUS),
  sinh: (x) => scale(HALF, sub(pow(E, x), pow(E, negate(x)))),
  cosh: (x) => scale(HALF, add(pow(E, x), pow(E, negate(x)))),
  tanh: (x) => div(sub(pow(E, scale(TWO, x)), ONE), add(pow(E, scale(TWO, x)), ONE)),
  coth: (x) => div(add(pow(E, scale(TWO, x)), ONE), sub(pow(E, scale(TWO, x)), ONE)),
  sech: (x) => pow(fn('cosh', x), MINUS),
  csch: (x) => pow(fn('sinh', x), MINUS),
  arcsinh: (x) => fn('ln', add(x, sqrt(add(pow(x, TWO), ONE)))),
  arccosh: (x) => fn('ln', add(x, sqrt(sub(pow(x, TWO), ONE)))),
  arctanh: (x) => scale(HALF, sub(fn('ln', add(ONE, x)), fn('ln', sub(ONE, x)))),
  arccos: (x) => sub(scale(HALF, PI), fn('arcsin', x)),
  log: (x, b) => div(fn('ln', x), fn('ln', b)),
  sigmoid: (x) => pow(add(ONE, pow(E, negate(x))), MINUS),
  softplus: (x) => fn('ln', add(ONE, pow(E, x))),
  gauss: (x, m = ZERO, d = ONE) => {
    const z = div(sub(x, m), d);
    return div(pow(E, scale(q(-1, 2), pow(z, TWO))), mul(d, sqrt(scale(TWO, PI))));
  },
  gausscdf: (x, m = ZERO, d = ONE) =>
    scale(HALF, add(ONE, fn('erf', div(sub(x, m), mul(d, sqrt(TWO)))))),
  gelu: (x) => mul(x, fn('gausscdf', x)),
  relu: (x) => scale(HALF, add(x, fn('abs', x))),
  max: (...xs) => (xs.length === 2 ? scale(HALF, add(...xs, fn('abs', sub(xs[0], xs[1])))) : null),
  min: (...xs) =>
    xs.length === 2 ? scale(HALF, sub(add(...xs), fn('abs', sub(xs[0], xs[1])))) : null,
  clamp: (x, a, b) => fn('min', fn('max', x, a), b),
  sign: (x) => div(x, fn('abs', x)),
  gamma: (x) => fn('fact', sub(x, ONE)),
  choose: (n, k) => div(fn('fact', n), mul(fn('fact', k), fn('fact', sub(n, k))))
};
