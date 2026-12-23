/** Counting the real roots of a polynomial without finding them. */

import { spend } from './fuel';
import * as P from './poly';
import type { Poly } from './poly';

/** How many different real numbers make `p`, a polynomial in variable `x` alone, zero. */
export function realRoots(p: Poly, x: number): number {
  const chain: Poly[] = [p, P.slope(p, x)];
  while (P.degree(chain[chain.length - 1], x) > 0) {
    const next = P.scaled(remainder(chain[chain.length - 2], chain[chain.length - 1], x), -1n);
    if (!next.length) break;
    chain.push(P.isConstant(next) ? next : shrink(next));
  }
  // the signs far out are those of the first coefficients
  const changes = (way: 1 | -1): number => {
    const signs = chain.map((q) => {
      const lead = q[0].c > 0n ? 1 : -1;
      return way < 0 && q[0].e[x] % 2 ? -lead : lead;
    });
    return signs.reduce((n, s, i) => (i > 0 && s !== signs[i - 1] ? n + 1 : n), 0);
  };
  return changes(-1) - changes(1);
}

/** Divides by the common number but keeps the sign, which is what Sturm's rule counts. */
function shrink(p: Poly): Poly {
  const c = P.contentOf(p);
  return p.map((t) => ({ e: t.e, c: t.c / c }));
}

/** The rest of a/b, multiplied by something positive so that it stays whole. */
function remainder(a: Poly, b: Poly, x: number): Poly {
  const lead = b[0].c;
  const size = lead < 0n ? -lead : lead;
  let rest = a;
  while (rest.length && P.degree(rest, x) >= P.degree(b, x)) {
    spend(b.length);
    const by: Poly = [
      { e: rest[0].e.map((k, i) => (i === x ? k - b[0].e[x] : 0)), c: lead < 0n ? -rest[0].c : rest[0].c }
    ];
    rest = P.minus(P.scaled(rest, size), P.times(by, b));
  }
  return rest;
}
