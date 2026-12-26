import type { Node } from '../ast';
import { substitute } from '../cas';
import { formatPower, type Written } from '../format';

/**
 * Numbers that are too large for a computer number, which ends at about 10^308: `200!`, `2^2000`.
 * They are kept as a sign and a logarithm, which is enough to say how they begin and how long they
 * are.
 */
export interface Large {
  sign: -1 | 0 | 1;
  ln: number;
}

const ZERO: Large = { sign: 0, ln: -Infinity };

export const largeOf = (x: number): Large => (x === 0 ? ZERO : { sign: x < 0 ? -1 : 1, ln: Math.log(Math.abs(x)) });

const times = (a: Large, b: Large, power = 1): Large =>
  a.sign && b.sign ? { sign: (a.sign * b.sign) as 1 | -1, ln: a.ln + power * b.ln } : ZERO;

function plus(a: Large, b: Large): Large {
  if (!a.sign || !b.sign) return a.sign ? a : b;
  const [more, less] = a.ln >= b.ln ? [a, b] : [b, a];
  const rest = 1 + more.sign * less.sign * Math.exp(less.ln - more.ln);
  return rest === 0 ? ZERO : { sign: more.sign, ln: more.ln + Math.log(rest) };
}

/** `ln n!` for a large `n`, to as many digits as there are. */
const lnFactorial = (n: number): number =>
  n * Math.log(n) - n + Math.log(2 * Math.PI * n) / 2 + 1 / (12 * n) - 1 / (360 * n ** 3);

/** Functions that only shoot up to infinity where they have no value. */
const POLES = new Set(['ln', 'log', 'tan', 'cot', 'sec', 'csc', 'arctanh', 'arccoth', 'coth', 'csch']);

const MOST_TERMS = 300;

/** Null where there is no value: `1/0`, `ln 0`. Undefined where nobody can tell. */
type Found = Large | null | undefined;

/**
 * What an expression without any names comes to, given a way to work out those parts that are not
 * too large.
 */
export function largeIn(node: Node, valueOf: (node: Node) => number): Found {
  const x = valueOf(node);
  if (Number.isFinite(x)) return largeOf(x);
  const of = (n: Node) => largeIn(n, valueOf);
  switch (node.k) {
    case 'neg': {
      const a = of(node.a);
      return a && times(a, largeOf(-1));
    }
    case 'fact': {
      const n = valueOf(node.a);
      return n > 0 ? { sign: 1, ln: lnFactorial(n) } : null;
    }
    case 'bin': {
      const [a, b] = [of(node.a), of(node.b)];
      if (!a || !b) return a === null || b === null ? null : undefined;
      switch (node.op) {
        case '+':
          return plus(a, b);
        case '-':
          return plus(a, times(b, largeOf(-1)));
        case '*':
        case 'dot':
        case 'cross':
          return times(a, b);
        case '/':
          return b.sign ? times(a, b, -1) : null;
        case '^':
          return raised(a, b);
        default:
          return undefined;
      }
    }
    case 'big': {
      // Σ_{k=1}^{200} k!
      const { v, from, to, body } = node;
      const [a, b] = [from, to].map((end) => (end ? valueOf(end) : NaN));
      if (v === undefined || !(b - a < MOST_TERMS) || !Number.isInteger(a)) return undefined;
      let all: Found = node.op === 'sum' ? ZERO : largeOf(1);
      for (let k = a; all && k <= b; k++) {
        const term = of(substitute(body, v, { k: 'num', v: k }));
        all = term && (node.op === 'sum' ? plus(all, term) : times(all, term));
      }
      return all;
    }
    case 'call': {
      const name = node.f.k === 'sym' ? node.f.name : '';
      if (POLES.has(name)) return node.args.map(valueOf).every(Number.isFinite) ? null : undefined;
      const inside = of(node.args[0]);
      if (!inside) return inside;
      if (name === 'exp') return raised(largeOf(Math.E), inside);
      if (name === 'sqrt') return raised(inside, largeOf(0.5));
      if (name === 'abs') return inside.sign ? { sign: 1, ln: inside.ln } : inside;
      if (name === 'cosh' || name === 'sinh') {
        const half = raised(largeOf(Math.E), { ...inside, sign: 1 });
        return half && times(half, largeOf(name === 'sinh' ? inside.sign * 2 : 2), -1);
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

function raised(base: Large, to: Large): Found {
  const about = to.sign * Math.exp(to.ln);
  if (!Number.isFinite(about)) return undefined;
  // 1001 went through its logarithm and back
  const near = Math.round(about);
  const power = Math.abs(about - near) <= 1e-9 * Math.max(1, Math.abs(about)) ? near : about;
  if (!base.sign) return power > 0 ? ZERO : null;
  if (base.sign < 0 && !Number.isInteger(power)) return null;
  return { sign: base.sign < 0 && power % 2 ? -1 : 1, ln: power * base.ln };
}

/** Digits that are left when the logarithm has this many before its point. */
const TRUSTED = 15;

/** `7.886579 × 10^374`. */
export function writeLarge({ sign, ln }: Large): Written {
  const log = ln / Math.LN10;
  const exponent = Math.floor(log);
  const digits = Math.min(7, TRUSTED - String(exponent).length);
  return formatPower(sign, digits > 0 ? 10 ** (log - exponent) : 1, exponent, Math.max(1, digits));
}
