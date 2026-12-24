/**
 * Guessing what a number is: 2.0794415 looks like 3 ln 2.
 *
 * Almost any number is close to some formula, if the formula may be long enough. So every candidate
 * is weighed: writing it down takes a certain amount of information, matching the digits provides
 * some, and only when the digits say a lot more than the formula costs is it worth mentioning.
 */

import type { Hint } from '../world-types';
import {
  applied,
  hintOf,
  minus,
  numeral,
  over,
  plus,
  portion,
  power,
  root,
  symbol,
  type Form
} from './form';

/** What a real computation leaves behind: sums of thousands of terms are off by about this much. */
const NOISE = 2e-12;

/**
 * How many more bits the digits have to give than the formula takes. With this margin fewer than
 * one random number in 100 000 gets a hint.
 */
const MARGIN = 16;
/** Beyond this a formula is no longer something anybody would recognise: 27650 ln 5/159. */
const LONGEST = 22;
/** Fractions stay readable a little longer: 5269/3600. */
const LONGEST_FRACTION = 30;

/** Collects candidates and keeps the simplest one that the digits really support. */
class Contest {
  private best: (() => Form) | null = null;
  private bits = Infinity;

  constructor(
    readonly x: number,
    readonly noise: number
  ) {}

  /** `form` is only built for the winner. */
  offer(value: number, bits: number, form: () => Form, longest = LONGEST): void {
    const off = Math.abs(value - this.x) / this.x;
    if (off > this.noise || bits >= Math.min(this.bits, longest)) return;
    // below 2^-51 two numbers are as good as the same
    const matched = -Math.log2(2 * Math.max(off, 2 ** -51));
    if (matched - bits < MARGIN) return;
    this.best = form;
    this.bits = bits;
  }
  winner(): Form | null {
    return this.best && this.best();
  }
}

export function recognize(x: number): Hint | null {
  return recognizeWithin(x, NOISE);
}

/** The same for a number that is only known up to a relative error. */
export function recognizeWithin(x: number, noise: number): Hint | null {
  if (!Number.isFinite(x) || x === 0) return null;
  const size = Math.abs(x);
  if (size < 1e-9 || size > 1e12 || isShort(size, noise)) return null;
  const contest = new Contest(size, noise);
  portions(contest);
  sums(contest);
  powersOfE(contest);
  roots(contest);
  angles(contest);
  const form = contest.winner();
  return form && hintOf(x < 0 ? minus(form) : form);
}

/** 85.25 is already as simple as it gets. */
function isShort(x: number, noise: number): boolean {
  // with fewer digits known, fewer are enough to be short
  const digits = Math.min(9, Math.max(4, Math.floor(-Math.log10(noise)) - 2));
  const off = Math.abs(Number(x.toPrecision(digits)) - x) / x;
  return off <= Math.max(1e-13, noise / 4) || Math.abs(Math.round(x) - x) <= noise * x;
}

/** Information in a whole number: about one bit more for every doubling. */
const bitsOf = (n: number): number => Math.log2(1 + Math.abs(n));
const bitsOfRatio = (p: number, q: number): number => {
  const both = Math.log2(p) + Math.log2(q);
  return both + Math.log2(1 + both);
};

interface Constant {
  readonly v: number;
  readonly form: Form;
}
const e = symbol('e', 'e');
const pi = symbol('π', '\\pi');
const constant = (v: number, form: Form): Constant => ({ v, form });
const rootOf = (n: number): Constant => constant(Math.sqrt(n), root(numeral(n)));
const logOf = (n: number): Constant => constant(Math.log(n), applied('ln', numeral(n)));

const inverse = (c: Constant): Constant => constant(1 / c.v, over(numeral(1), c.form));

/** The most familiar first: a place further down the list costs more to mention. */
const CONSTANTS: readonly (Constant & { bits: number; isRoot: boolean })[] = [
  constant(Math.PI, pi),
  rootOf(2),
  constant(Math.E, e),
  logOf(2),
  rootOf(3),
  constant(Math.PI ** 2, power(pi, numeral(2))),
  rootOf(5),
  constant(Math.sqrt(Math.PI), root(pi)),
  logOf(3),
  constant(Math.E ** 2, power(e, numeral(2))),
  rootOf(6),
  rootOf(7),
  rootOf(10),
  logOf(10),
  logOf(5),
  constant(Math.sqrt(2 * Math.PI), root(portion(2, 1, pi))),
  constant(Math.PI * Math.SQRT2, symbol('π√2', '\\pi \\sqrt{2}')),
  constant(Math.PI * Math.sqrt(3), symbol('π√3', '\\pi \\sqrt{3}')),
  constant(Math.sqrt(Math.E), root(e)),
  constant(Math.PI ** 3, power(pi, numeral(3))),
  constant(Math.PI ** 4, power(pi, numeral(4))),
  logOf(7),
  constant(Math.log2(3), symbol('log₂ 3', '\\log_{2} 3')),
  constant(Math.PI * Math.LN2, symbol('π ln 2', '\\pi \\ln 2')),
  constant(Math.LN2 ** 2, symbol('(ln 2)²', '(\\ln 2)^{2}')),
  constant(Math.E ** 3, power(e, numeral(3))),
  constant(1.2020569031595942, symbol('ζ(3)', '\\zeta(3)')),
  constant(0.5772156649015329, symbol('γ', '\\gamma')),
  constant(0.915965594177219, symbol('G', 'G')),
  constant(Math.PI ** 6, power(pi, numeral(6))),
  constant(Math.sin(1), applied('sin', numeral(1))),
  constant(Math.cos(1), applied('cos', numeral(1))),
  constant(Math.log10(2), symbol('log₁₀ 2', '\\log_{10} 2')),
  ...[11, 13, 14, 15, 17, 19, 21, 22, 23, 26, 29, 30].map(rootOf),
  ...[11, 13].map(logOf)
].map((c, i) => ({ ...c, bits: Math.log2(i + 2), isRoot: /^√\d/.test(c.form.text) }));

/** The ones that are often added to a number: 1 − 1/e, π − 3, 1 + ln 2, (1+√5)/2. */
const ADDED: readonly (Constant & { bits: number })[] = [
  ...CONSTANTS.filter((c) => /^(π²?|e²?|√\d|√1\d|ln [235]|√π|log₂ 3)$/.test(c.form.text)),
  ...[constant(Math.E, e), constant(Math.PI, pi)].map((c) => ({ ...inverse(c), bits: 3 }))
];

/** x = p/q, x = (p/q) c or x = p/(q c) */
function portions(contest: Contest): void {
  const { x, noise } = contest;
  const plain = fraction(x, noise);
  if (plain) {
    const [p, q] = plain;
    contest.offer(p / q, bitsOfRatio(p, q), () => over(numeral(p), numeral(q)), LONGEST_FRACTION);
  }
  for (const c of CONSTANTS) {
    const above = fraction(x / c.v, noise);
    if (above) {
      const [p, q] = above;
      contest.offer((p / q) * c.v, c.bits + bitsOfRatio(p, q), () => portion(p, q, c.form));
    }
    // one over a root is a root again
    const below = c.isRoot ? null : fraction(x * c.v, noise);
    if (below) {
      const [p, q] = below;
      contest.offer(p / q / c.v, c.bits + 1 + bitsOfRatio(p, q), () =>
        over(numeral(p), portion(q, 1, c.form))
      );
    }
  }
}

/** The simplest fraction within the noise, from the continued fraction. */
export function fraction(x: number, noise: number, largest = 1e6): [p: number, q: number] | null {
  if (!(x > 0) || x > largest || x * largest < 1) return null;
  let p0 = 0;
  let q0 = 1;
  let p1 = 1;
  let q1 = 0;
  let rest = x;
  for (let i = 0; i < 24; i++) {
    const whole = Math.floor(rest);
    const p2 = whole * p1 + p0;
    const q2 = whole * q1 + q0;
    if (p2 > largest || q2 > largest) return null;
    if (p2 > 0 && Math.abs(p2 / q2 - x) <= noise * x) return [p2, q2];
    if (rest === whole) return null;
    p0 = p1;
    q0 = q1;
    p1 = p2;
    q1 = q2;
    rest = 1 / (rest - whole);
  }
  return null;
}

/** b c for every constant and every small b, sorted by what comes after the decimal point. */
const TAILS = ADDED.flatMap((c) =>
  Array.from({ length: 25 }, (_, i) => i - 12)
    .filter((b) => b !== 0)
    .map((b) => ({ c, b, tail: tailOf(b * c.v) }))
).sort((a, b) => a.tail - b.tail);

function tailOf(x: number): number {
  return x - Math.floor(x);
}

/** x = (a + b c)/d with small whole numbers a, b, d: then d x and b c have the same tail. */
function sums(contest: Contest): void {
  const { x, noise } = contest;
  for (let d = 1; d <= 12; d++) {
    const goal = tailOf(x * d);
    const slack = Math.max(noise, 1e-14) * (x * d + 40);
    for (let i = firstTail(goal - slack); i < TAILS.length && TAILS[i].tail <= goal + slack; i++) {
      const { c, b } = TAILS[i];
      const a = Math.round(x * d - b * c.v);
      if (a === 0 || Math.abs(a) > 60 || common(a, b, d) > 1) continue;
      const bits = 2 + c.bits + bitsOf(a) + bitsOf(b) + bitsOf(d);
      contest.offer((a + b * c.v) / d, bits, () => {
        const moving = portion(Math.abs(b), 1, c.form);
        // a plain number goes first unless that would start with a minus
        const terms: [1 | -1, Form][] =
          a > 0
            ? [[1, numeral(a)], [b < 0 ? -1 : 1, moving]]
            : [[1, moving], [-1, numeral(-a)]];
        return over(plus(terms), numeral(d));
      });
    }
  }
}
/** Where the tails of at least `goal` begin. */
function firstTail(goal: number): number {
  let [low, high] = [0, TAILS.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (TAILS[middle].tail < goal) low = middle + 1;
    else high = middle;
  }
  return low;
}
function common(...xs: number[]): number {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  return xs.map(Math.abs).reduce(gcd);
}

/** x = e^(p/q), x = e^(p π/q) or x = ln(p/q) */
function powersOfE(contest: Contest): void {
  const { x, noise } = contest;
  const log = Math.log(x);
  const size = Math.abs(log);
  // what is off by noise in x is off by the same amount, not the same share, in ln x
  const slack = noise / Math.max(size, 1e-3);
  for (const [unit, bits] of [[1, 4], [Math.PI, 5]] as const) {
    const found = fraction(size / unit, slack, 60);
    if (!found) continue;
    const [p, q] = found;
    contest.offer(Math.exp((Math.sign(log) * p * unit) / q), bits + bitsOfRatio(p, q), () => {
      const raised = power(e, unit === 1 ? over(numeral(p), numeral(q)) : portion(p, q, pi));
      return log > 0 ? raised : over(numeral(1), raised);
    });
  }
  const inside = x < 12 ? fraction(Math.exp(x), noise * Math.max(x, 1e-3), 1e5) : null;
  if (inside) {
    const [p, q] = inside;
    contest.offer(Math.log(p / q), 2 + bitsOfRatio(p, q), () =>
      applied('ln', over(numeral(p), numeral(q)))
    );
  }
}

/** x = (p/q)^(1/k) */
function roots(contest: Contest): void {
  for (let k = 2; k <= 5; k++) {
    const found = fraction(contest.x ** k, k * contest.noise, 1e5);
    if (!found) continue;
    const [p, q] = found;
    contest.offer((p / q) ** (1 / k), k + bitsOfRatio(p, q), () => {
      if (k > 2 || (p > 1 && q > 1)) return root(over(numeral(p), numeral(q)), k);
      // 1/√12 is √3/6
      const [out, stay] = squareIn(p * q);
      const shared = common(out, q);
      return portion(out / shared, q / shared, root(numeral(stay)));
    });
  }
}
/** n = out² · stay */
function squareIn(n: number): [out: number, stay: number] {
  let [out, stay] = [1, n];
  for (let f = 2; f * f <= stay; f++) {
    while (stay % (f * f) === 0) {
      out *= f;
      stay /= f * f;
    }
  }
  return [out, stay];
}

/** Sines, cosines and tangents of simple parts of a turn: sin(π/5). */
function angles(contest: Contest): void {
  const { x, noise } = contest;
  const undo: readonly (readonly [name: string, angle: number, back: (a: number) => number])[] = [
    ['sin', Math.asin(x), Math.sin],
    ['cos', Math.acos(x), Math.cos],
    ['tan', Math.atan(x), Math.tan]
  ];
  for (const [name, angle, back] of undo) {
    const found = fraction(angle / Math.PI, 20 * noise, 40);
    if (!found) continue;
    const [p, q] = found;
    contest.offer(back((p * Math.PI) / q), 5 + bitsOfRatio(p, q), () => applied(name, portion(p, q, pi)));
  }
}
