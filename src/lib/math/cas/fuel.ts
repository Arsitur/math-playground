/**
 * Algebra can explode: expanding (a + b + c)^50 is one short line and a thousand terms. Everything
 * that loops over terms spends fuel, and whoever started the work decides how much there is and
 * what to fall back on. Counting steps instead of time keeps answers the same on every machine.
 */

let left = Infinity;

export class OutOfFuel extends Error {
  override name = 'OutOfFuel';
}

/** An expression that has no value: 1/0, infinity - infinity, ln 0. */
export class Undefined extends Error {
  override name = 'Undefined';
}

export function spend(amount = 1): void {
  left -= amount;
  if (left < 0) throw new OutOfFuel();
}

/** A tree too deep to walk, or a whole number too long to store, counts as running out as well. */
const isExpected = (error: unknown): boolean =>
  error instanceof OutOfFuel ||
  error instanceof Undefined ||
  error instanceof RangeError ||
  (error instanceof Error && error.name === 'InternalError');

/**
 * Runs with at most `amount` fuel, taken out of what the caller has left. `otherwise` is the answer
 * when it runs out or when something undefined turns up.
 */
export function withFuel<T>(amount: number, run: () => T, otherwise: () => T): T {
  const before = left;
  const given = Math.min(amount, before);
  left = given;
  try {
    return run();
  } catch (error) {
    if (!isExpected(error)) throw error;
  } finally {
    left = before - (given - Math.max(left, 0));
  }
  return otherwise();
}
