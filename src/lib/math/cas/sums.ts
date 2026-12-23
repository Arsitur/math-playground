/** Closed forms for sums whose length is a name: 1 + 2 + ... + n = n(n + 1)/2. */

import { add, div, expOf, mul, pow, prodOf, scale, sub, sumOf } from './algebra';
import {
  INF,
  MINUS,
  ONE,
  ZERO,
  baseOf,
  equal,
  exponentOf,
  factorsOf,
  isOne,
  isQ,
  isWhole,
  isZero,
  q,
  s,
  termsOf,
  type Ex
} from './ex';
import { fn, signOf } from './fns';
import { polynomialIn, type Line } from './lines';
import { depends } from './tree';
import { straight } from './waves';

/**
 * The sum of `body` for k = from, ..., to, or null. It holds for every whole `to` from `from - 1`
 * on, which is what a sum up to `to` means.
 */
export function closedSum(body: Ex, k: string, from: Ex, to: Ex): Ex | null {
  if (equal(to, INF)) return endlessSum(body, k, from);
  const parts = termsOf(body).map((term) => {
    const line = polynomialIn(term, k);
    if (line && line.length < 12) return sub(overPowers(line, to), overPowers(line, sub(from, ONE)));
    const powers = geometric(term, k);
    if (!powers) return null;
    const { front, ratio } = powers;
    // c (r^(to + 1) - r^from)/(r - 1)
    const top = sub(pow(ratio, add(to, ONE)), pow(ratio, from));
    return div(mul(front, top), sub(ratio, ONE));
  });
  return parts.some((p) => !p) ? null : sumOf(parts as Ex[]);
}

/** S(n) with S(n) - S(n - 1) = p(n) and S(0) = 0. */
function overPowers(p: Line, n: Ex): Ex {
  const out: Ex[] = Array.from({ length: p.length + 1 }, () => ZERO);
  const left = [...p];
  // the coefficient of n^d in n^(d + 1) - (n - 1)^(d + 1) is d + 1; the rest goes to lower powers
  for (let d = p.length - 1; d >= 0; d--) {
    const c = scale(q(1, d + 1), left[d]);
    out[d + 1] = c;
    let choose = 1;
    for (let j = 1; j <= d + 1; j++) {
      choose = (choose * (d + 2 - j)) / j;
      const power = d + 1 - j;
      if (j === 1 || power < 0) continue;
      left[power] = add(left[power], scale(q(j % 2 ? -choose : choose), c));
    }
  }
  return sumOf(out.map((c, i) => mul(c, pow(n, q(i)))));
}

/** `term` as front · ratio^k */
function geometric(term: Ex, k: string): { front: Ex; ratio: Ex } | null {
  const front: Ex[] = [];
  const ratio: Ex[] = [];
  for (const f of factorsOf(term)) {
    if (!depends(f, k)) {
      front.push(f);
      continue;
    }
    const line = depends(baseOf(f), k) ? null : straight(exponentOf(f), k);
    if (!line) return null;
    front.push(pow(baseOf(f), line[0]));
    ratio.push(pow(baseOf(f), line[1]));
  }
  const r = prodOf(ratio);
  return isOne(r) ? null : { front: prodOf(front), ratio: r };
}

/** Sums without an end that have a well-known value: geometric ones, and x^k/k!. */
function endlessSum(body: Ex, k: string, from: Ex): Ex | null {
  const parts = termsOf(body).map((term) => {
    const powers = geometric(term, k);
    if (powers) {
      const { front, ratio } = powers;
      // only when it surely settles: -1 < r < 1
      if (signOf(sub(ONE, ratio)) <= 0 || signOf(add(ONE, ratio)) <= 0) return null;
      return div(mul(front, pow(ratio, from)), sub(ONE, ratio));
    }
    return exponential(term, k, from);
  });
  return parts.length === 0 || parts.some((p) => !p) ? null : sumOf(parts as Ex[]);
}

/** x^k/k! adds up to e^x. */
function exponential(term: Ex, k: string, from: Ex): Ex | null {
  const under = factorsOf(term).find((f) => equal(f, pow(fn('fact', s(k)), MINUS)));
  if (!under || !isWhole(from) || from.n < 0n || from.n > 20n) return null;
  const rest = prodOf(factorsOf(term).filter((f) => f !== under));
  const powers = depends(rest, k) ? geometric(rest, k) : { front: rest, ratio: ONE };
  if (!powers) return null;
  const missing = Array.from({ length: Number(from.n) }, (_, i) =>
    div(pow(powers.ratio, q(i)), fn('fact', q(i)))
  );
  return mul(powers.front, sub(expOf(powers.ratio), sumOf(missing)));
}

/** 1 · 2 · ... · n = n!, and a constant times itself n times. */
export function closedProduct(body: Ex, k: string, from: Ex, to: Ex): Ex | null {
  if (equal(to, INF)) return null;
  const count = add(sub(to, from), ONE);
  const parts = factorsOf(body).map((f) => {
    if (!depends(f, k)) return pow(f, count);
    const [b, e] = [baseOf(f), exponentOf(f)];
    if (!isQ(e)) {
      const total = depends(b, k) ? null : closedSum(e, k, from, to);
      return total && pow(b, total);
    }
    // (from + a)(from + a + 1)...(to + a)
    const shift = sub(b, s(k));
    if (depends(shift, k) || (!isWhole(add(shift, from)) && !isZero(shift))) return null;
    const first = add(shift, from);
    if (!isWhole(first) || first.n < 1n) return null;
    return pow(div(fn('fact', add(shift, to)), fn('fact', sub(first, ONE))), e);
  });
  return parts.some((p) => !p) ? null : prodOf(parts as Ex[]);
}
