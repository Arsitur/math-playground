/**
 * Expressions as algebra sees them: sums and products of any length, exact fractions, and no
 * subtraction, division or roots (those are coefficients and powers). This file is only what they
 * look like; `algebra.ts` puts them together.
 */

import type { Node } from '../ast';
import * as R from './rat';

export type Ex = Q | S | Add | Mul | Pow | Fn | Box;

/** A fraction. `dec`: a decimal went into it, so it should come out as one. `v` is its nearest double. */
export interface Q extends R.Rat {
  readonly t: 'q';
  readonly dec: boolean;
  readonly v: number;
  readonly key: string;
}
export interface S {
  readonly t: 's';
  readonly name: string;
  readonly key: string;
}
/** Two terms or more, at most one of them a plain number. */
export interface Add {
  readonly t: '+';
  readonly terms: readonly Ex[];
  readonly key: string;
}
/** `c` times factors with different bases. `rest` is the key without the coefficient. */
export interface Mul {
  readonly t: '*';
  readonly c: Q;
  readonly fs: readonly Ex[];
  readonly rest: string;
  readonly key: string;
}
export interface Pow {
  readonly t: '^';
  readonly b: Ex;
  readonly e: Ex;
  readonly key: string;
}
/** A function of numbers: built-in, or (`own`) a name nobody has defined, with its primes. */
export interface Fn {
  readonly t: 'f';
  readonly name: string;
  readonly own: boolean;
  readonly primes: number;
  readonly args: readonly Ex[];
  readonly key: string;
}
/**
 * Anything else: a tree that keeps its shape while what is inside gets simplified. `kids` stand in
 * for `children(node)`, in the same order. `binds` are names that live only inside.
 */
export interface Box {
  readonly t: 'x';
  readonly node: Node;
  readonly kids: readonly Ex[];
  readonly binds: readonly string[];
  /** False for vectors, matrices and lists, which must not be reordered in a product. */
  readonly scalar: boolean;
  readonly key: string;
}

export const q = (n: bigint | number, d: bigint | number = 1n, dec = false): Q =>
  ofRat(R.rat(BigInt(n), BigInt(d)), dec);
export const ofRat = (r: R.Rat, dec = false): Q => ({
  t: 'q',
  n: r.n,
  d: r.d,
  dec,
  v: R.toNumber(r),
  key: r.d === 1n ? r.n.toString() : `${r.n}/${r.d}`
});

export const ZERO = q(0);
export const ONE = q(1);
export const TWO = q(2);
export const MINUS = q(-1);
export const HALF = q(1, 2);

export const s = (name: string): S => ({ t: 's', name, key: name });
export const PI = s('pi');
export const E = s('e');
export const I = s('i');
export const INF = s('infinity');

export const isQ = (x: Ex): x is Q => x.t === 'q';
export const isZero = (x: Ex): boolean => x.t === 'q' && x.n === 0n;
export const isOne = (x: Ex): boolean => x.t === 'q' && x.n === 1n && x.d === 1n;
export const isMinusOne = (x: Ex): boolean => x.t === 'q' && x.n === -1n && x.d === 1n;
export const isWhole = (x: Ex): x is Q & { readonly d: 1n } => x.t === 'q' && x.d === 1n;
export const isEven = (x: Ex): boolean => isWhole(x) && x.n % 2n === 0n;
export const isSym = (x: Ex, name: string): boolean => x.t === 's' && x.name === name;
export const equal = (a: Ex, b: Ex): boolean => a === b || a.key === b.key;
export const isFn = <N extends string>(x: Ex, name: N): x is Fn & { readonly name: N } =>
  x.t === 'f' && !x.own && x.name === name;

/** Small whole numbers as plain ones; null for everything else. */
export const small = (x: Ex, limit = 1e9): number | null =>
  isWhole(x) && x.n <= BigInt(limit) && x.n >= -BigInt(limit) ? Number(x.n) : null;

export const coefficient = (x: Ex): Q => (x.t === 'q' ? x : x.t === '*' ? x.c : ONE);
export const withoutCoefficient = (x: Ex): Ex =>
  x.t === 'q' ? ONE : x.t !== '*' ? x : x.fs.length === 1 ? x.fs[0] : times(ONE, x.fs);
/** The key of a term without its coefficient: 2x and 3x are alike. */
export const restKey = (x: Ex): string => (x.t === '*' ? x.rest : x.key);
export const factorsOf = (x: Ex): readonly Ex[] =>
  x.t === '*' ? (isOne(x.c) ? x.fs : [x.c, ...x.fs]) : isOne(x) ? [] : [x];
export const termsOf = (x: Ex): readonly Ex[] => (x.t === '+' ? x.terms : isZero(x) ? [] : [x]);
export const baseOf = (x: Ex): Ex => (x.t === '^' ? x.b : x);
export const exponentOf = (x: Ex): Ex => (x.t === '^' ? x.e : ONE);

export const isScalar = (x: Ex): boolean =>
  x.t === 'x'
    ? x.scalar
    : x.t === '+'
      ? x.terms.every(isScalar)
      : x.t === '*'
        ? x.fs.every(isScalar)
        : x.t === '^'
          ? isScalar(x.b)
          : x.t === 'f'
            ? x.args.every(isScalar)
            : true;

export const byKey = (a: Ex, b: Ex): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** A product as it stands. `fs` must be sorted and have different bases. */
export function times(c: Q, fs: readonly Ex[]): Mul {
  const rest = fs.length === 1 ? fs[0].key : `[${fs.map((f) => f.key).join('*')}]`;
  return { t: '*', c, fs, rest, key: isOne(c) ? rest : `[${c.key}*${rest}]` };
}

export const MINUS_INF = times(MINUS, [INF]);

export function power(b: Ex, e: Ex): Pow {
  return { t: '^', b, e, key: `<${b.key}^${e.key}>` };
}

/** A function applied to something, as is. `fn` and `own` in `fns.ts` are the ones that think. */
export function func(name: string, args: readonly Ex[], own = false, primes = 0): Fn {
  const key = `${own ? '.' : ''}${name}${"'".repeat(primes)}(${args.map((a) => a.key).join(',')})`;
  return { t: 'f', name, own, primes, args, key };
}

export function box(
  node: Node,
  kids: readonly Ex[],
  scalar: boolean,
  binds: readonly string[] = []
): Box {
  const key = `{${headOf(node)}|${binds.join(',')}|${kids.map((k) => k.key).join(';')}}`;
  return { t: 'x', node, kids, binds, scalar, key };
}

/** What tells two boxes apart besides their contents. */
export function headOf(n: Node): string {
  switch (n.k) {
    case 'cmp':
      return `cmp ${n.ops.join(' ')}`;
    case 'logic':
    case 'bin':
      return `${n.k} ${n.op}`;
    case 'cases':
      return `cases ${n.rows.map((r) => (r.when ? 1 : 0)).join('')}`;
    case 'big':
      return `${n.op} ${n.from ? 1 : 0}${n.to ? 1 : 0}${n.over?.length ?? 0}`;
    case 'int':
      return `int ${n.from ? 1 : 0}${n.to ? 1 : 0}`;
    case 'deriv':
      return `deriv ${n.v} ${n.n}`;
    case 'lim':
      return `lim ${n.side ?? 0}`;
    case 'mat':
      return `mat ${n.rows.map((r) => r.length).join(' ')}`;
    case 'vec':
      return n.col ? 'col' : 'vec';
    case 'dots':
      return `dots ${n.next ? 1 : 0}`;
    case 'prime':
      return `prime ${n.n}`;
    case 'bars':
      return `bars ${n.double ? 1 : 0}`;
    case 'str':
      return `str ${JSON.stringify(n.s)}`;
    case 'sym':
      return `sym ${n.name}`;
    default:
      return n.k;
  }
}
