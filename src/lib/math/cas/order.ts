/** Which way round people write things: x before a in a sum, a before x in a product. */

import { flatName, walk, type Node } from '../ast';
import { builtin, CONSTANTS, spelled } from '../names';
import { baseOf, coefficient, exponentOf, factorsOf, isQ, termsOf, type Ex } from './ex';
import { constant, namesIn } from './tree';

/** Letters that usually vary, most likely first. A sum is sorted by powers of these. */
const VARYING = [
  ['x', 'y', 'z'],
  ['t'],
  ['theta', 'phi'],
  ['u', 'v', 'w', 'r', 's'],
  ['n', 'm', 'k', 'l', 'i', 'j'],
  ['p', 'q', 'h']
];

const letterOf = (name: string): string => name.split('_')[0];

/** `dx` when `x` is about, or when what follows the d is a single letter. */
export const isNudge = (name: string): boolean =>
  /^d+([a-zA-Z]|theta|phi|alpha|beta|rho|omega|[a-zA-Z]_\w+)$/.test(name);

/** Functions in the order they are usually listed. */
const FUNCTIONS = ['ln', 'log', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh'];

export class Order {
  private readonly main: ReadonlySet<string>;
  private readonly rank: ReadonlyMap<string, number>;
  /** When each name first turned up in what was typed. */
  private readonly first: ReadonlyMap<string, number>;

  /**
   * `v`: the variable everything is about, when there is one. `typed`: what the person wrote.
   * `letters`: what the names bound inside a sum or an integral look like on paper.
   */
  constructor(
    x: Ex,
    readonly typed: readonly Node[] = [],
    readonly v?: string,
    private readonly letters: ReadonlyMap<string, string> = new Map()
  ) {
    const names = [...new Set([...namesIn(x)].map((n) => this.show(n)))];
    this.main = new Set(v !== undefined && names.includes(v) ? [v] : mainOf(names));
    this.rank = new Map(asTyped(names, typed).map((name, i) => [name, i]));
    this.first = firstSeen(typed);
  }

  show(name: string): string {
    return this.letters.get(name) ?? name;
  }
  private rankOf(name: string): number {
    return this.rank.get(this.show(name)) ?? 1000 + name.charCodeAt(0);
  }

  /** The terms of a sum: highest power first, and a positive one in front if there is any choice. */
  terms(x: Ex): Ex[] {
    const terms = this.byPower(x);
    if (!isNegative(terms[0]) || terms.every(isNegative)) return terms;
    if (constant(x)) return positiveFirst(terms);
    const groups = this.byDegree(terms);
    const [top, bottom] = [groups[0], groups[groups.length - 1]];
    if (!top.every(isNegative)) return [positiveFirst(top), ...groups.slice(1)].flat();
    // 4 - x^2 - y^2: the powers go up instead of down, but x stays in front of y
    if (!bottom.every(isNegative)) {
      return [positiveFirst(bottom), ...groups.slice(0, -1).reverse()].flat();
    }
    // -x^2 + 3x - 2 is how a polynomial is written; with functions in it a minus in front is noise
    return terms.some(hasFunction) ? positiveFirst(terms) : terms;
  }

  /** Sorted terms in groups of the same degree, plain numbers apart. */
  private byDegree(terms: readonly Ex[]): Ex[][] {
    const groups: Ex[][] = [];
    let kind = '';
    for (const term of terms) {
      const own = `${this.degree(term)} ${constant(term)}`;
      if (own === kind) groups[groups.length - 1].push(term);
      else groups.push([term]);
      kind = own;
    }
    return groups;
  }

  /** Whether `x` rather than `-x` is the natural way round: x - 1, a - b, 1 - cos x. */
  upright(x: Ex): boolean {
    const terms = this.byPower(x);
    const lead = terms.find((t) => !constant(t) && !hasFunction(t)) ?? terms.find(isQ) ?? terms[0];
    return !isNegative(lead);
  }

  private byPower(x: Ex): Ex[] {
    const terms = [...termsOf(x)];
    if (constant(x)) {
      return terms.sort((a, b) => Number(isQ(b)) - Number(isQ(a)) || byLength(a, b));
    }
    const places = this.places();
    // 1 + sin x, but x^2 + 1
    const number = terms.every((t) => constant(t) || hasFunction(t)) ? -1 : 2;
    const keyed = terms.map((term) => ({
      term,
      degree: this.degree(term),
      powers: places.map((name) => this.powerOf(term, name)),
      sums: factorsOf(term).filter((f) => baseOf(f).t === '+').length,
      last: constant(term) ? number : hasFunction(term) ? 0 : 1
    }));
    keyed.sort((a, b) => {
      if (a.degree !== b.degree) return b.degree - a.degree;
      // 1/x before 1/(x + 1)
      if (a.degree < 0 && a.sums !== b.sums) return a.sums - b.sums;
      const i = a.powers.findIndex((p, j) => p !== b.powers[j]);
      if (i >= 0) {
        const [p, q] = [a.powers[i], b.powers[i]];
        // 1/a + 1/b: a below the line is still there, and comes before a term without it
        return p && q ? q - p : Math.abs(q) - Math.abs(p);
      }
      return (
        a.last - b.last ||
        functionRank(a.term) - functionRank(b.term) ||
        functionPower(b.term) - functionPower(a.term) ||
        byLength(a.term, b.term)
      );
    });
    return keyed.map((k) => k.term);
  }

  /** Names from the most to the least important one for sorting a sum. */
  private places(): string[] {
    return [...this.rank.keys()].sort(
      (a, b) =>
        Number(this.main.has(b)) - Number(this.main.has(a)) ||
        (this.first.get(a) ?? 1e9) - (this.first.get(b) ?? 1e9) ||
        this.rankOf(a) - this.rankOf(b)
    );
  }

  private degree(term: Ex): number {
    let total = 0;
    for (const f of factorsOf(term)) {
      const b = baseOf(f);
      const e = exponentOf(f);
      const isMain = b.t === 's' && this.main.has(this.show(b.name));
      const own = isMain ? 1 : b.t === '+' ? this.degreeOfSum(b) : 0;
      if (own) total += own * (e.t === 'q' ? e.v : 1000);
    }
    return total;
  }
  private degreeOfSum(x: Ex): number {
    return Math.max(...termsOf(x).map((t) => this.degree(t)));
  }
  private powerOf(term: Ex, name: string): number {
    for (const f of factorsOf(term)) {
      const b = baseOf(f);
      if (b.t !== 's' || this.show(b.name) !== name) continue;
      const e = exponentOf(f);
      return e.t === 'q' ? e.v : 1000;
    }
    return 0;
  }

  /** The factors of a product, numbers aside: constants, names, roots, powers, sums, functions. */
  factors(fs: readonly Ex[]): Ex[] {
    return [...fs].sort((a, b) => {
      const [ka, kb] = [kindOf(a), kindOf(b)];
      if (ka !== kb) return ka - kb;
      const [ba, bb] = [baseOf(a), baseOf(b)];
      if (ba.t === 's' && bb.t === 's') return this.rankOf(ba.name) - this.rankOf(bb.name);
      if (ba.t === '+' && bb.t === '+') {
        // x - 1 before x + 1, and both before x^2 + 1
        const lower = this.degree(ba) - this.degree(bb);
        return lower || numberIn(ba) - numberIn(bb) || byLength(a, b);
      }
      if (ba.t === 'f' && bb.t === 'f' && ba.own && bb.own && ba.name !== bb.name) {
        return ba.name < bb.name ? -1 : 1;
      }
      return functionRank(a) - functionRank(b) || byLength(a, b);
    });
  }
}

const numberIn = (x: Ex): number => termsOf(x).find(isQ)?.v ?? 0;
const isNegative = (x: Ex): boolean => coefficient(x).n < 0n;
const positiveFirst = (xs: readonly Ex[]): Ex[] => [
  ...xs.filter((x) => !isNegative(x)),
  ...xs.filter(isNegative)
];
const byLength = (a: Ex, b: Ex): number =>
  bareKey(a).length - bareKey(b).length || (bareKey(a) < bareKey(b) ? -1 : bareKey(a) > bareKey(b) ? 1 : 0);
const bareKey = (x: Ex): string => (x.t === '*' ? x.rest : x.key);

/** Whether a term is more than powers of names: x ln x comes before x. */
const hasFunction = (term: Ex): boolean =>
  factorsOf(term).some((f) => !constant(f) && baseOf(f).t !== 's' && baseOf(f).t !== 'q');

function functionRank(x: Ex): number {
  let best = 90;
  for (const f of factorsOf(x)) {
    const b = baseOf(f);
    if (b.t !== 'f') continue;
    const at = b.own ? 50 : FUNCTIONS.indexOf(b.name);
    best = Math.min(best, at < 0 ? 40 : at);
  }
  // powers with the variable upstairs come first: e^x before sin x
  return best === 90 && factorsOf(x).some((f) => f.t === '^' && !constant(f.e)) ? -1 : best;
}

/** ln(x)^2 before ln(x) */
const functionPower = (x: Ex): number =>
  factorsOf(x).reduce((t, f) => {
    const e = exponentOf(f);
    return baseOf(f).t === 'f' && isQ(e) ? t + e.v : t;
  }, 0);

/** Where a factor goes in a product. */
function kindOf(f: Ex): number {
  const b = baseOf(f);
  const e = exponentOf(f);
  if (b.t === 's' && b.name === 'i') return 0;
  // sqrt(2) x, but x ln 2 and 2^x ln 2
  if (constant(f)) return b.t === 's' && e.t === 'q' && e.d === 1n ? 1 : b.t === 'f' ? 8.5 : 2;
  if (b.t === 's' && b.name !== 'e') {
    // n x^(n - 1), and the nudge at the very end: x^2 dx
    return isNudge(b.name) ? 11 : e.t !== 'q' ? 5 : e.d === 1n ? 4 : 6;
  }
  if (e.t === 'q' && e.d !== 1n) return 6;
  // (x + 1) e^x, but e^x (sin x + cos x)
  if (b.t === '+' && constant(e)) return b.terms.some(hasFunction) ? 8 : 6.5;
  if (!constant(e)) return 7;
  // f(x) (1 + sin x), but (1 + ln x) sin x, where a bracket after the sine could be misread
  if (b.t === 'f' && (b.own || !builtin(b.name)?.tex)) return 7.5;
  return b.t === 'x' ? 10 : 9;
}

/** The names a sum is sorted by. */
function mainOf(names: readonly string[]): string[] {
  // a, b, c, … up to i: none of them stands out
  if (names.some((name) => spelled(name) !== name)) return [...names];
  for (const group of VARYING) {
    const isIn = (n: string): boolean => group.includes(letterOf(n));
    const found = names.filter((n) => isIn(n) || (isNudge(n) && isIn(n.slice(1))));
    if (found.some((n) => !isNudge(n))) return found;
  }
  return [...names];
}

const alphabetical = (a: string, b: string): number =>
  Number(isNudge(a)) - Number(isNudge(b)) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * All names in the order to write them: alphabetical, except that `m g h` stays `m g h` because
 * that is how it was typed.
 */
function asTyped(names: readonly string[], typed: readonly Node[]): string[] {
  const after = new Map<string, Set<string>>(names.map((n) => [n, new Set()]));
  const link = (a: string, b: string): void => {
    if (a !== b && after.has(a) && after.has(b) && !isNudge(a)) after.get(a)!.add(b);
  };
  for (const tree of typed) {
    walk(tree, (n) => {
      if (n.k !== 'bin' || (n.op !== '*' && n.op !== 'dot')) return;
      const run = namesInProduct(n);
      run.forEach((a, i) => run.slice(i + 1).forEach((b) => link(a, b)));
    });
  }
  const sorted = [...names].sort(alphabetical);
  const out: string[] = [];
  while (sorted.length) {
    // the first one that nobody left must come before; when they disagree, the alphabet decides
    const free = sorted.findIndex((n) =>
      sorted.every((m) => m === n || !after.get(m)!.has(n) || after.get(n)!.has(m))
    );
    out.push(...sorted.splice(Math.max(free, 0), 1));
  }
  return out;
}

function firstSeen(typed: readonly Node[]): Map<string, number> {
  const seen = new Map<string, number>();
  for (const tree of typed) {
    walk(tree, (n) => {
      const name = flatName(n);
      if (name === null) return true;
      if (!seen.has(name)) seen.set(name, seen.size);
      return false;
    });
  }
  return seen;
}

function namesInProduct(n: Node): string[] {
  if (n.k === 'bin' && (n.op === '*' || n.op === 'dot')) {
    return [...namesInProduct(n.a), ...namesInProduct(n.b)];
  }
  const base = n.k === 'bin' && n.op === '^' ? n.a : n;
  const name = flatName(base);
  return name === null || CONSTANTS.has(name) ? [] : [name];
}
