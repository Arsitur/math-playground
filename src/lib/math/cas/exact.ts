/** What can be asked about a tree. Nothing here throws, and nothing takes long. */

import { bin, mapChildren, sub as minus, sym, type CmpOp, type Node } from '../ast';
import { scale, sub } from './algebra';
import { carefully, Desk, notLonger } from './desk';
import { diff } from './diff';
import { isMat, isVec, type Mat, type Vec } from './arrays';
import { MINUS, ZERO, box, coefficient, equal, headOf, isScalar, isZero, type Ex } from './ex';
import { antiderivativeOf, isRight, isSteady, withoutConstant } from './integrate';
import { evaluate } from './numeric';
import { provenZero } from './prove';
import { Reader } from './read';
import { taylorOf } from './series';
import { multiplyOut } from './simplify';
import { solutionsOf } from './solve';
import { depends, mapKids } from './tree';
import { carryOut, comparesWithZero } from './work';
import { bare } from './write';

/** The shortest way to write the same thing. Vectors and matrices are worked out entry by entry. */
export function simplify(n: Node): Node {
  return carefully(
    () => {
      const desk = new Desk([n]);
      const x = desk.simplify(desk.read(n));
      const isWorkedOut = isArray(x) && !['vec', 'mat', 'list'].includes(n.k);
      return settle(isWorkedOut ? desk.write(x) : notLonger(desk.write(x), n));
    },
    () => bare(n)
  );
}

const isArray = (x: Ex): x is Mat | Vec => isMat(x) || isVec(x);

/**
 * What was written may read a little differently from what went in: names turn up in another order,
 * and a minus sign that came out of a bracket can go further. Reads it again until it has come to
 * rest, so that simplifying twice is the same as simplifying once.
 */
function settle(n: Node): Node {
  let out = n;
  for (let round = 0; round < 4; round++) {
    const desk = new Desk([out]);
    const next = notLonger(desk.write(desk.read(out)), out);
    if (JSON.stringify(next) === JSON.stringify(out)) break;
    out = next;
  }
  return out;
}

/** The same line with every product that looks like a call, such as `x(8 - x)`, made a product. */
export const settled = (n: Node, v?: string): Node => new Reader([n], v).settle(n);

/** The derivative with respect to `v`, simplified. What has no formula stays a `Deriv` node. */
export function differentiate(n: Node, v: string): Node {
  return carefully<Node>(
    () => {
      const desk = new Desk([n], v);
      return desk.write(desk.simplify(diff(desk.simplify(desk.read(n)), v)));
    },
    () => ({ k: 'deriv', v, n: 1, body: bare(n) })
  );
}

/** An antiderivative without `+ C`, checked by differentiating it. Null when none was found. */
export function antiderivative(n: Node, v: string): Node | null {
  return carefully<Node | null>(
    () => {
      const desk = new Desk([n], v);
      const typed = desk.read(n);
      const x = desk.simplify(typed);
      const found = integrate(x, v, desk) ?? (equal(x, typed) ? null : integrate(typed, v, desk));
      return found && desk.write(found);
    },
    () => null
  );
}

function integrate(x: Ex, v: string, desk: Desk): Ex | null {
  if (x.t === 'x' && (x.node.k === 'vec' || x.node.k === 'mat')) {
    const parts = x.kids.map((k) => integrate(k, v, desk));
    return parts.some((p) => !p) ? null : box(x.node, parts as Ex[], false);
  }
  const found = antiderivativeOf(x, v);
  if (!found) return null;
  // multiplied out, a leftover constant like the 1/2 in (x + 1)^2/2 can be seen and dropped
  const forms = [found, withoutConstant(multiplyOut(found), v)].map(desk.simplify);
  const best = desk.shortest(forms);
  const chosen = isRight(best, x, v) ? best : found;
  return isSteady(chosen, x, v) ? chosen : null;
}

const MOST_TERMS = 40;

/** The Taylor polynomial of the given order around `at`, lowest power first. */
export function taylor(n: Node, v: string, at: Node, order: number): Node | null {
  if (!Number.isInteger(order) || order < 0 || order > MOST_TERMS) return null;
  return carefully<Node | null>(
    () => {
      const desk = new Desk([n, at], v);
      const point = desk.simplify(desk.read(at));
      if (depends(point, v)) return null;
      const found = taylorOf(desk.simplify(desk.read(n)), v, point, order);
      return found && ascending(found.map(desk.simplify), v, point, desk);
    },
    () => null
  );
}

/** c0 + c1 (v - at) + c2 (v - at)^2 + ... in this order, which no polynomial is usually written in. */
function ascending(cs: readonly Ex[], v: string, at: Ex, desk: Desk): Node {
  const step = isZero(at) ? v : '\u00a7step';
  let out: Node | null = null;
  cs.forEach((c, k) => {
    if (isZero(c)) return;
    const term = desk.writePower(c, step, k);
    if (!out) out = term;
    else out = term.k === 'neg' ? bin('-', out, term.a) : bin('+', out, term);
  });
  if (!out) return { k: 'num', v: 0 };
  if (isZero(at)) return out;
  const negative = coefficient(at).n < 0n;
  const shifted = negative
    ? bin('+', sym(v), desk.write(scale(MINUS, at)))
    : minus(sym(v), desk.write(at));
  const put = (n: Node): Node => (n.k === 'sym' && n.name === step ? shifted : mapChildren(n, put));
  return put(out);
}

/**
 * All real solutions for `v`, exact and from small to large. Null when it is not certain that
 * these are all of them; an empty list when there certainly are none.
 */
export function solve(left: Node, right: Node, v: string): Node[] | null {
  return carefully<Node[] | null>(
    () => {
      const desk = new Desk([left, right], v);
      const [a, b] = [left, right].map((n) => desk.simplify(desk.read(n)));
      const pairs = entriesOf(a, b);
      const found = pairs ? solutionsOfAll(pairs, v, desk) : solutionsOf(a, b, v);
      return found && found.map((x) => desk.write(desk.simplify(x)));
    },
    () => null
  );
}

/** Two vectors are equal where all of their entries are. */
function solutionsOfAll(pairs: readonly (readonly [Ex, Ex])[], v: string, desk: Desk): Ex[] | null {
  let left: Ex[] | undefined;
  for (const [a, b] of pairs) {
    if (matches(a, b, desk)) continue;
    const found = solutionsOf(a, b, v);
    if (!found) return null;
    left = left ? left.filter((x) => found.some((y) => matches(x, y, desk))) : found;
  }
  return left ?? null;
}

/** What has to be equal for two vectors or matrices to be. 0 is the one with only zeros in it. */
function entriesOf(a: Ex, b: Ex): (readonly [Ex, Ex])[] | null {
  if (isArray(a) && isZero(b)) return a.kids.map((x) => [x, ZERO]);
  if (isArray(b) && isZero(a)) return b.kids.map((x) => [ZERO, x]);
  if (!isArray(a) || !isArray(b) || !isAlike(a, b)) return null;
  return a.kids.map((x, i) => [x, b.kids[i]]);
}

/** It makes no difference whether a vector is written upright or lying down. */
const isAlike = (a: Mat | Vec, b: Mat | Vec): boolean =>
  isVec(a) && isVec(b)
    ? a.node.k === b.node.k && a.kids.length === b.kids.length
    : headOf(a.node) === headOf(b.node);

/**
 * Whether `left op right` certainly holds wherever both sides have a value (true), certainly
 * nowhere (false), or neither can be shown (null).
 */
export function certain(op: CmpOp, left: Node, right: Node): boolean | null {
  return carefully<boolean | null>(
    () => {
      const desk = new Desk([left, right]);
      const [a, b] = [left, right].map((n) => desk.read(n));
      const isSame = matches(a, b, desk);
      if (op === '~') return isSame || null;
      const compared = (x: Ex, y: Ex): boolean | null => comparesWithZero(op, desk.simplify(sub(x, y)));
      if (isScalar(a) && isScalar(b)) return isSame ? comparesWithZero(op, ZERO) : compared(a, b);
      if (op !== '=') return null;
      if (isSame) return true;
      return entriesOf(a, b)?.some(([x, y]) => compared(x, y) === false) ? false : null;
    },
    () => null
  );
}

/** What a tree without open names is worth. NaN when it has no value or is not real. */
export function decimal(n: Node): number {
  return carefully(
    () => evaluate(new Desk([n]).read(n), {}),
    () => NaN
  );
}

/** Products and powers of sums multiplied out, and sums with known ends written out. */
export function expand(n: Node): Node {
  return carefully(
    () => {
      const desk = new Desk([n]);
      const open = (x: Ex): Ex => {
        const y = mapKids(x, open);
        return y.t === 'x' && y.node.k === 'big' ? carryOut(y, multiplyOut) : y;
      };
      return desk.write(multiplyOut(open(desk.read(n))));
    },
    () => bare(n)
  );
}

/** True when the two are certainly equal wherever both have a value. False means "not shown". */
export function same(a: Node, b: Node): boolean {
  return carefully(
    () => {
      const desk = new Desk([a, b]);
      return matches(desk.read(a), desk.read(b), desk);
    },
    () => false
  );
}

function matches(x: Ex, y: Ex, desk: Desk): boolean {
  if (equal(x, y)) return true;
  if (isScalar(x) && isScalar(y)) {
    if (provenZero(sub(x, y))) return true;
    const [u, w] = [desk.simplify(x), desk.simplify(y)];
    return equal(u, w) || provenZero(sub(u, w));
  }
  const entries = entriesOf(x, y);
  if (entries) return entries.every(([a, b]) => matches(a, b, desk));
  if (x.t !== 'x' || y.t !== 'x' || x.kids.length !== y.kids.length) return false;
  const alike = box(x.node, y.kids, x.scalar, x.binds).key === y.key;
  return alike && x.kids.every((k, i) => matches(k, y.kids[i], desk));
}
