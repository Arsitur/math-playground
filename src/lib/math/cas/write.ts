/** From algebra back to a tree, laid out the way a person would write it. */

import { behind, bin, call, div, mapChildren, mul, neg, num, pow, sym, type Node } from '../ast';
import { negate, pow as raise, prodOf, scale } from './algebra';
import {
  HALF,
  MINUS,
  baseOf,
  box,
  coefficient,
  equal,
  exponentOf,
  factorsOf,
  func,
  isFn,
  isOne,
  isQ,
  isZero,
  ofRat,
  power,
  q,
  times,
  withoutCoefficient,
  type Add,
  type Box,
  type Ex,
  type Fn,
  type Mul,
  type Pow,
  type Q
} from './ex';
import { isMat } from './arrays';
import { cost } from './cost';
import { Order } from './order';
import * as R from './rat';
import { constant, isPrivate, namesIn } from './tree';

export type Looks = ReadonlyMap<string, Node>;

/** A copy without any trace of where it was typed. */
export function bare(n: Node): Node {
  if (n.k === 'sym') return sym(n.name);
  const { at: _at, ...rest } = mapChildren(n, bare);
  return rest as Node;
}

export function write(x: Ex, looks: Looks, typed: readonly Node[] = [], v?: string): Node {
  return new Writer(new Order(x, typed, v), looks).write(x);
}

export class Writer {
  /** What the names bound inside a sum or an integral are called on paper. */
  private readonly letters = new Map<string, string>();

  constructor(
    private order: Order,
    private readonly looks: Looks
  ) {}

  write(x: Ex): Node {
    switch (x.t) {
      case 'q':
        return x.n < 0n ? neg(fraction(ofRat(R.minus(x), x.dec))) : fraction(x);
      case 's':
        return this.name(x.name);
      case '+':
        return this.sum(x);
      case '*':
      case '^':
        return this.product(x);
      case 'f':
        return this.fn(x);
      case 'x':
        return this.box(x);
    }
  }

  private name(name: string): Node {
    const letter = this.letters.get(name);
    if (letter !== undefined) return sym(letter);
    const seen = this.looks.get(name);
    if (seen) return bare(seen);
    const [base, ...labels] = name.split('_');
    if (labels.length === 0 || base === '') return sym(name);
    return labels.reduce<Node>((of, label) => {
      const sub = [/^\d+$/.test(label) ? num(Number(label)) : sym(label)];
      return { k: 'index', of, sub };
    }, sym(base));
  }

  private sum(x: Add): Node {
    const [first, ...rest] = this.order.terms(x);
    let out = this.write(first);
    for (const term of rest) {
      const minus = coefficient(term).n < 0n;
      const node = this.write(minus ? scale(MINUS, term) : term);
      out = node.k === 'neg' ? bin(minus ? '+' : '-', out, node.a) : bin(minus ? '-' : '+', out, node);
    }
    return out;
  }

  /**
   * A product or a power: one fraction, with everything that has a negative power below. Nobody
   * divides by a matrix.
   */
  private product(x: Mul | Pow): Node {
    const c = coefficient(x);
    const above: Ex[] = [];
    const below: Ex[] = [];
    for (const f of factorsOf(withoutCoefficient(x))) {
      const e = exponentOf(f);
      if (e.t === 'q' && e.n < 0n && !isMat(baseOf(f))) below.push(lifted(baseOf(f), ofRat(R.minus(e), e.dec)));
      else above.push(f);
    }
    gatherSizes(above, below);
    const minus = this.turnSums(above, below, c.n < 0n);
    const node = this.quotient(ofRat({ n: R.abs(c.n), d: c.d }, c.dec), above, below);
    return minus ? neg(node) : node;
  }

  /**
   * Turns the sums in a product around until they read well and as few minus signs as possible are
   * left: x(-x - 1) is -x(x + 1), -x/(x - 1) is x/(1 - x), (1 - x)(2 - x) is (x - 1)(x - 2).
   * Says whether a minus sign stays in front.
   */
  private turnSums(above: Ex[], below: Ex[], minus: boolean): boolean {
    const sides = [above, below];
    const at = sides.flatMap((side) =>
      side.flatMap((f, i) => {
        const e = exponentOf(f);
        const odd = baseOf(f).t === '+' && isQ(e) && e.d === 1n && e.n % 2n !== 0n;
        return odd ? [{ side, i }] : [];
      })
    );
    const sum = ({ side, i }: (typeof at)[number]): Ex => baseOf(side[i]);
    const startsWell = (x: Ex): boolean => coefficient(this.order.terms(x)[0]).n > 0n;
    const turn = (place: (typeof at)[number]): void => {
      place.side[place.i] = lifted(negate(sum(place)), exponentOf(place.side[place.i]));
      minus = !minus;
    };
    for (const place of at) if (!startsWell(sum(place)) && startsWell(negate(sum(place)))) turn(place);
    // sums that can start with a plus either way
    const free = at.filter((place) => startsWell(sum(place)) && startsWell(negate(sum(place))));
    const odd = free.filter((place) => !this.order.upright(sum(place)));
    if (minus && free.length) turn(odd.shift() ?? free[0]);
    for (let k = 0; k + 1 < odd.length; k += 2) {
      turn(odd[k]);
      turn(odd[k + 1]);
    }
    return minus;
  }

  private quotient(c: Q, above: readonly Ex[], below: readonly Ex[]): Node {
    const decimal = c.dec && c.d !== 1n ? decimalOf(c) : null;
    const roots = gatherRoots(above, below, decimal ? 1n : c.d);
    const up = this.factors(roots.above);
    const down = this.factors(roots.below);
    if (decimal) up.unshift(decimal);
    else if (c.n !== 1n || up.length === 0) up.unshift(whole(c.n));
    if (roots.bottom !== 1n) down.unshift(whole(roots.bottom));
    return down.length ? div(join(up), join(down)) : join(up);
  }

  private factors(fs: readonly Ex[]): Node[] {
    return this.order.factors(fs).map((f) => (f.t === '^' ? this.power(f) : this.write(f)));
  }

  private power({ b, e }: Pow): Node {
    if (equal(e, HALF)) return call('sqrt', this.write(b));
    if (isQ(b) && isQ(e) && e.d !== 1n && !e.dec && b.n > 0n && isShort(b, e)) {
      return call('root', whole(b.n ** e.n), whole(e.d));
    }
    const even = isQ(e) && e.d === 1n && e.n % 2n === 0n;
    return behind(pow(this.write(even ? this.upright(b) : b), this.write(e)));
  }

  /** Where the sign makes no difference, the way round that reads better: (x - 1)^2, |a - b|. */
  private upright(x: Ex): Ex {
    return x.t !== '+' || this.order.upright(x) ? x : negate(x);
  }

  /** What stands inside |…| or cos(…), turned the way that reads best. */
  private facing(x: Ex, name: string): Ex {
    if (name !== 'abs' || (x.t !== '*' && x.t !== '^')) return this.upright(x);
    const turned = factorsOf(withoutCoefficient(x)).map((f) => {
      const b = baseOf(f);
      return b.t === '+' && !this.order.upright(b) ? lifted(negate(b), exponentOf(f)) : f;
    });
    const c = coefficient(x);
    return times(ofRat({ n: R.abs(c.n), d: c.d }, c.dec), turned);
  }

  private fn(x: Fn): Node {
    const args = x.args.map((a) => this.write(!x.own && EVEN.has(x.name) ? this.facing(a, x.name) : a));
    if (x.own) {
      const f = this.name(x.name);
      if (x.primes) return call({ k: 'prime', a: f, n: x.primes }, ...args);
      return { k: 'call', f, args, maybe: true };
    }
    switch (x.name) {
      case 'abs':
        return { k: 'bars', double: false, a: args[0] };
      case 'fact':
        return behind({ k: 'fact', a: args[0] });
      case 'mod':
        return bin('mod', args[0], args[1]);
      case 'log':
        return equal(x.args[1], TEN) ? call('log', args[0]) : call('log', ...args);
      default:
        return call(x.name, ...args);
    }
  }

  private box(x: Box): Node {
    const shared = x.node.k === 'mat' || x.node.k === 'vec' ? belowAll(x.kids) : [];
    if (shared.length) {
      const inside = box(x.node, x.kids.map((k) => prodOf([k, ...shared])), false);
      return mul(this.write(raise(prodOf(shared), MINUS)), this.box(inside));
    }
    const outer = this.order;
    const added = this.bind(x);
    if (added.length) {
      const body = x.kids[x.kids.length - 1];
      this.order = new Order(body, outer.typed, outer.v, new Map(this.letters));
    }
    let i = 0;
    const { at: _at, ...node } = mapChildren(x.node, () => this.write(x.kids[i++]));
    const named = this.withLetters(node as Node, x);
    this.order = outer;
    for (const name of added) this.letters.delete(name);
    return named;
  }

  /** Gives what is bound in a box its letter back, or another one if that is taken by now. */
  private bind(x: Box): string[] {
    const wanted = lettersOf(x.node);
    const taken = new Set([...namesIn(x)].map((n) => this.letters.get(n) ?? n));
    const added: string[] = [];
    x.binds.forEach((name, i) => {
      if (!isPrivate(name) || wanted[i] === undefined) return;
      const letter = [wanted[i], ...SPARE].find((l) => !taken.has(l)) ?? `${wanted[i]}_0`;
      taken.add(letter);
      this.letters.set(name, letter);
      added.push(name);
    });
    return added;
  }

  private withLetters(n: Node, x: Box): Node {
    const show = (name: string): string => this.letters.get(name) ?? name;
    switch (n.k) {
      case 'big':
        return n.v === undefined ? n : { ...n, v: show(x.binds[0]) };
      case 'int':
        return { ...n, v: show(x.binds[0] ?? n.v) };
      case 'lim':
        return { ...n, v: show(x.binds[0]) };
      case 'deriv':
        return { ...n, v: show(n.v) };
      case 'fun':
        return { ...n, params: x.binds.map(show) };
      default:
        return n;
    }
  }
}

/** What every entry is divided by: the inverse of a matrix is 1/(ad - bc) times another one. */
function belowAll(items: readonly Ex[]): Ex[] {
  const [first, ...others] = items.filter((x) => !isZero(x)).map((x) => factorsOf(withoutCoefficient(x)));
  if (!others.length) return [];
  const isBelow = (f: Ex): boolean => {
    const e = exponentOf(f);
    return isQ(e) && e.n < 0n && !isQ(baseOf(f));
  };
  const all = first.filter((f) => isBelow(f) && others.every((fs) => fs.some((g) => equal(f, g))));
  return all.map((f) => raise(f, MINUS));
}

const TEN = q(10);
const EVEN = new Set(['abs', 'cos', 'cosh', 'sec']);
const SPARE = ['k', 'j', 'm', 'n', 't', 'u', 's', 'p', 'q', 'w'];

function lettersOf(n: Node): readonly (string | undefined)[] {
  return n.k === 'big' || n.k === 'int' || n.k === 'lim' ? [n.v] : n.k === 'fun' ? n.params : [];
}

/** A power as it stands: nothing here may start simplifying again. */
const lifted = (b: Ex, e: Ex): Ex => (isOne(e) ? b : power(b, e));

function fraction(x: Q): Node {
  if (x.d === 1n) return whole(x.n);
  return (x.dec && decimalOf(x)) || div(whole(x.n), whole(x.d));
}

/** A fraction that came from decimals, as a decimal: 0.125 rather than 1/8. */
function decimalOf(x: Q): Node | null {
  const text = R.toDecimal(x);
  if (text === null) return null;
  const v = Number(text);
  if (v >= 1e-6 && v < 1e21) return plain(text);
  const digits = text.replace('.', '').replace(/^0+/, '').replace(/0+$/, '');
  const lead = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
  return timesTen(plain(lead), Math.floor(Math.log10(v)));
}

function timesTen(lead: Node, places: number): Node {
  const ten = pow(num(10), places < 0 ? neg(num(-places)) : num(places));
  return lead.k === 'num' && lead.v === 1 ? ten : bin('dot', lead, ten);
}

/** A number whose digits may be too many for a double. */
function plain(text: string): Node {
  const v = Number(text);
  return String(v) === text ? num(v) : { k: 'num', v, raw: text };
}

/** Whether the power inside a root can be worked out: 2^100001 is best left the way it is. */
const isShort = (b: Q, e: Q): boolean =>
  R.bits(e.n) <= 40 && R.bits(b.n) * Number(R.abs(e.n)) <= 4096;

/** Whole numbers up to this many digits are written out; longer ones read better as powers. */
const DIGITS = 21;

function whole(n: bigint): Node {
  const text = n.toString();
  if (text.length <= DIGITS) return plain(text);
  const primes = R.factorWhole(n);
  const k = primes.reduce((g, [, times]) => Number(R.gcd(BigInt(g), BigInt(times))), 0);
  if (k > 1) return pow(whole(R.exactRoot(n, k)!), num(k));
  const zeros = text.length - text.replace(/0+$/, '').length;
  if (zeros > 5) return timesTen(whole(n / 10n ** BigInt(zeros)), zeros);
  if (primes.length < 2) return plain(text);
  const parts = [...primes]
    .sort((a, b) => a[1] - b[1])
    .map(([p, times]) => (times > 1 ? pow(plain(`${p}`), num(times)) : plain(`${p}`)));
  const split = parts.reduce((a, b) => bin('dot', a, b));
  return cost(split) < text.length ? split : plain(text);
}

/**
 * Roots of numbers join the root next to them, sqrt(2) sqrt(x) being sqrt(2x), and go below the
 * line when that is where the other root is: sqrt(2)/(2 sqrt(pi)) is 1/sqrt(2 pi).
 */
function gatherRoots(
  above: readonly Ex[],
  below: readonly Ex[],
  bottom: bigint
): { above: Ex[]; below: Ex[]; bottom: bigint } {
  const up: Ex[] = [];
  const down = [...below];
  const numbers = new Map<string, { e: Q; n: bigint }>();
  for (const f of above) {
    const isRoot = f.t === '^' && isQ(f.b) && isQ(f.e) && f.b.d === 1n && f.b.n > 0n && f.e.d !== 1n;
    if (!isRoot || !isShort(f.b, f.e)) {
      up.push(f);
      continue;
    }
    // the cube roots of 2 and of 9 make the cube root of 18; decimal exponents stay as they are
    const kind = f.e.dec ? f.e.key : `/${f.e.d}`;
    const e = f.e.dec ? f.e : q(1n, f.e.d);
    const n = (numbers.get(kind)?.n ?? 1n) * (f.e.dec ? f.b.n : f.b.n ** f.e.n);
    numbers.set(kind, { e, n });
  }
  for (const { e, n } of numbers.values()) {
    if (equal(e, HALF)) {
      const low = rootIn(down);
      if (low >= 0 && bottom % n === 0n) {
        down[low] = underRoot(n, down[low]);
        bottom /= n;
        continue;
      }
      const high = rootIn(up);
      if (high >= 0) {
        up[high] = underRoot(n, up[high]);
        continue;
      }
      // sqrt(2)/2 is a number people know, but sqrt(2) x/2 is better as x/sqrt(2)
      if (bottom % n === 0n && above.some((f) => !constant(f))) {
        down.unshift(power(q(n), HALF));
        bottom /= n;
        continue;
      }
    }
    up.push(power(q(n), e));
  }
  return { above: up, below: down, bottom };
}

/** |a| |b| is |a b| and |a|/|b| is |a/b|: one pair of bars is enough. */
function gatherSizes(above: Ex[], below: Ex[]): void {
  const sizes = [...above, ...below].filter((f) => isFn(f, 'abs'));
  if (sizes.length < 2) return;
  const inside = prodOf([
    ...above.filter((f) => isFn(f, 'abs')).map((f) => (f as Fn).args[0]),
    ...below.filter((f) => isFn(f, 'abs')).map((f) => power((f as Fn).args[0], MINUS))
  ]);
  for (const side of [above, below]) {
    const rest = side.filter((f) => !isFn(f, 'abs'));
    side.splice(0, side.length, ...rest);
  }
  above.push(func('abs', [inside]));
}

/** The square root that a number can move into, a constant one if possible: sqrt(pi) sqrt(x). */
function rootIn(fs: readonly Ex[]): number {
  const fits = (f: Ex): boolean => f.t === '^' && equal(f.e, HALF) && !isQ(f.b);
  const known = fs.findIndex((f) => fits(f) && constant(f));
  return known >= 0 ? known : fs.findIndex(fits);
}
const underRoot = (n: bigint, root: Ex): Ex => power(scale(q(n), baseOf(root), true), HALF);

const join = (fs: readonly Node[]): Node =>
  fs.reduce((a, b) => (startsWithDigit(b) && endsWithDigit(a) ? bin('dot', a, b) : mul(a, b)));

/** Sums get brackets and fractions a line, so only products and powers can show a bare digit. */
const isTight = (n: Node): n is Extract<Node, { k: 'bin' }> =>
  n.k === 'bin' && (n.op === '*' || n.op === 'dot' || n.op === '^');
function startsWithDigit(n: Node): boolean {
  if (isTight(n)) return startsWithDigit(n.a);
  return n.k === 'num' || (n.k === 'fact' && startsWithDigit(n.a));
}
function endsWithDigit(n: Node): boolean {
  if (isTight(n)) return endsWithDigit(n.op === '^' ? n.a : n.b);
  return n.k === 'num' || (n.k === 'fact' && endsWithDigit(n.a));
}
