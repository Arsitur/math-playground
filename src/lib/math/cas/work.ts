/** Carrying out what a line asks for: d/dx, integrals, limits, sums, and choices between cases. */

import type { CmpOp, Node } from '../ast';
import { mul, negate, prodOf, sub, sumOf } from './algebra';
import { differentiateTimes } from './diff';
import {
  INF,
  MINUS_INF,
  ONE,
  ZERO,
  box,
  equal,
  isScalar,
  isWhole,
  isZero,
  q,
  s,
  type Box,
  type Ex
} from './ex';
import { withFuel } from './fuel';
import { antiderivativeOf } from './integrate';
import { evaluate } from './numeric';
import { randomFrom } from './sample';
import { limitOf } from './series';
import { assumingPositive, nonNegative, positive } from './sign';
import { closedProduct, closedSum } from './sums';
import { constant, depends, namesIn, replace, some } from './tree';

type Simplify = (x: Ex) => Ex;

/** The value of a box whose insides are simplified, or the box itself when that is all there is. */
export function carryOut(x: Box, simplify: Simplify): Ex {
  const n = x.node;
  switch (n.k) {
    case 'deriv': {
      const done = differentiateTimes(x.kids[0], n.v, n.n);
      return equal(done, x) ? x : simplify(done);
    }
    case 'int': {
      if (n.from && n.to) return definite(x, simplify);
      const found = antiderivativeOf(x.kids[0], n.v);
      return found ? simplify(found) : x;
    }
    case 'lim': {
      const [to, body] = x.kids;
      const found = limitOf(body, x.binds[0], to, n.side);
      return found ? simplify(found) : x;
    }
    case 'big':
      return n.v !== undefined && n.from && n.to ? total(x, n.op, simplify) : x;
    case 'cases':
      return chosen(x, n);
    case 'when':
      return decide(x.kids[1]) === true ? x.kids[0] : x;
    default:
      return x;
  }
}

/** Left end to right end of an antiderivative, and then a check against adding up thin slices. */
function definite(x: Box, simplify: Simplify): Ex {
  const [from, to, body] = x.kids;
  const v = x.binds[0];
  if (!isScalar(body)) return x;
  if (equal(from, to)) return ZERO;
  const f = depends(body, v) ? antiderivativeOf(body, v) : mul(body, s(v));
  if (!f) return x;
  const value = (): Ex | null => {
    const [top, bottom] = [atEnd(f, v, to, -1), atEnd(f, v, from, 1)];
    return top && bottom && withFuel(100_000, () => simplify(sub(top, bottom)), () => null);
  };
  const plain = value();
  if (plain && isEndless(plain)) return growsForever(x, f) ? plain : x;
  if (plain && agrees(x, plain)) return plain;
  // e^(-a t) only settles for a > 0, and then that is what the integral is about
  const letters = namesIn(x);
  const hopeful = letters.size ? assumingPositive(letters, value) : null;
  return hopeful && !isEndless(hopeful) && agrees(x, hopeful) ? hopeful : x;
}

const isEndless = (x: Ex): boolean => equal(x, INF) || equal(x, MINUS_INF);

/** f at one end of an interval, coming from inside. */
function atEnd(f: Ex, v: string, end: Ex, way: 1 | -1): Ex | null {
  if (!isEndless(end)) {
    const direct = withFuel<Ex | null>(50_000, () => replace(f, s(v), end), () => null);
    if (direct && !some(direct, (y) => equal(y, INF))) return direct;
  }
  return limitOf(f, v, end, way);
}

/** Compares in decimals, for several values of the letters if there are any. */
export function agrees(x: Ex, value: Ex): boolean {
  const names = [...new Set([...namesIn(x), ...namesIn(value)])];
  const next = randomFrom('bounds');
  let seen = 0;
  for (let i = 0; i < (names.length ? 10 : 1) && seen < 4; i++) {
    const env = Object.fromEntries(
      names.map((name) => [name, (0.2 + 2.3 * next()) * (i % 2 && next() < 0.6 ? -1 : 1)])
    );
    const [a, b] = [evaluate(x, env), evaluate(value, env)];
    if (!Number.isFinite(a)) continue;
    if (!(Math.abs(a - b) <= 1e-6 * Math.max(1e-3, Math.abs(a)))) return false;
    seen++;
  }
  return seen >= (names.length ? 2 : 1);
}

/** An infinite area: the formula has to be right on a large part of the way there. */
function growsForever(x: Box, f: Ex): boolean {
  if (!constant(x)) return false;
  const v = x.binds[0];
  const [from, to] = [evaluate(x.kids[0], {}), evaluate(x.kids[1], {})];
  const a = Number.isFinite(from) ? from + 1e-3 : -1e3;
  const b = Number.isFinite(to) ? to - 1e-3 : 1e3;
  if (!(a < b)) return false;
  const part = evaluate(box(x.node, [decimal(a), decimal(b), x.kids[2]], true, x.binds), {});
  const formula = evaluate(f, { [v]: b }) - evaluate(f, { [v]: a });
  return Math.abs(part - formula) <= 1e-6 * Math.abs(formula);
}
const decimal = (v: number): Ex => q(BigInt(Math.round(v * 1e6)), 1_000_000n);

/** Sums with more terms than this are only done when there is a formula. */
const TERMS = 200n;

function total(x: Box, op: 'sum' | 'prod', simplify: Simplify): Ex {
  const [from, to, body] = x.kids;
  const k = x.binds[0];
  if (!isWhole(from) || !isScalar(body)) return x;
  if (isWhole(to)) {
    const count = to.n - from.n + 1n;
    if (count <= 0n) return op === 'sum' ? ZERO : ONE;
    if (count <= TERMS) {
      const terms = Array.from({ length: Number(count) }, (_, i) =>
        replace(body, s(k), q(from.n + BigInt(i)))
      );
      return withFuel(200_000, () => simplify(op === 'sum' ? sumOf(terms) : prodOf(terms)), () => x);
    }
  } else if (!equal(to, INF)) return x;
  const closed = op === 'sum' ? closedSum(body, k, from, to) : closedProduct(body, k, from, to);
  return closed ? simplify(closed) : x;
}

/** Whether a condition always holds (true), never (false), or depends (null). */
export function decide(cond: Ex): boolean | null {
  if (cond.t !== 'x') return null;
  const n = cond.node;
  if (n.k === 'logic') {
    const parts = cond.kids.map(decide);
    if (n.op === 'not') return parts[0] === null ? null : !parts[0];
    const stops = n.op === 'or';
    if (parts.includes(stops)) return stops;
    return parts.includes(null) ? null : !stops;
  }
  if (n.k !== 'cmp') return null;
  const parts = n.ops.map((op, i) => comparesWithZero(op, sub(cond.kids[i], cond.kids[i + 1])));
  if (parts.includes(false)) return false;
  return parts.includes(null) ? null : true;
}

/** Whether `gap op 0` holds wherever the gap is defined (true), nowhere (false), or depends. */
export function comparesWithZero(op: CmpOp, gap: Ex): boolean | null {
  const [down, up] = [gap, negate(gap)];
  switch (op) {
    case '<':
      return positive(up) ? true : nonNegative(down) ? false : null;
    case '<=':
      return nonNegative(up) ? true : positive(down) ? false : null;
    case '>':
      return positive(down) ? true : nonNegative(up) ? false : null;
    case '>=':
      return nonNegative(down) ? true : positive(up) ? false : null;
    case '=':
      return isZero(gap) ? true : positive(up) || positive(down) ? false : null;
    case '!=':
      return isZero(gap) ? false : positive(up) || positive(down) ? true : null;
    default:
      return null;
  }
}

/** Leaves out the cases that cannot happen. */
function chosen(x: Box, n: Extract<Node, { k: 'cases' }>): Ex {
  const rows: { value: Ex; when?: Ex }[] = [];
  let i = 0;
  for (const row of n.rows) {
    const value = x.kids[i];
    const when = row.when ? x.kids[i + 1] : undefined;
    i += row.when ? 2 : 1;
    const holds = when ? decide(when) : true;
    if (holds === false) continue;
    rows.push(holds ? { value } : { value, when });
    if (holds) break;
  }
  const last = rows[rows.length - 1];
  if (last && !last.when && rows.every((r) => equal(r.value, last.value))) return last.value;
  if (rows.length === 0 || rows.length === n.rows.length) return x;
  const hole: Node = { k: 'hole' };
  const node: Node = {
    k: 'cases',
    rows: rows.map((r) => (r.when ? { value: hole, when: hole } : { value: hole }))
  };
  return box(node, rows.flatMap((r) => (r.when ? [r.value, r.when] : [r.value])), x.scalar);
}
