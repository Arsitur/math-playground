/** Square roots of expressions that are squares: a^2 + 2ab + b^2 is (a + b)^2. */

import { prodOf } from './algebra';
import { ofRat, type Ex } from './ex';
import * as P from './poly';
import * as R from './rat';
import { Field } from './ratio';

/** Something whose square is exactly `x`, without any root that was not there before. */
export function squareRootOf(x: Ex): Ex | null {
  const field = new Field([x], { expand: 12 });
  const { num, den } = field.ratio(x);
  if (num.length === 0) return ofRat({ n: 0n, d: 1n });
  // n/d = n d/d^2
  const product = P.times(num, den);
  const c = P.contentOf(product) * (product[0].c < 0n ? -1n : 1n);
  const inside = P.squareRoot(P.primitive(product));
  const outside = c > 0n ? R.exactRoot(c, 2) : null;
  if (!inside || outside === null) return null;
  return prodOf([field.toSum(P.scaled(inside, outside)), ...field.toProduct(den, -1)]);
}
