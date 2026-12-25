import type { Part, Reading, Verdict } from '../../math/world-types';

/** What is known about a statement, whatever its numbers are. */
interface Known {
  formula?: string;
  proof?: Verdict;
}

/**
 * Keeps in sight what does not depend on numbers while they move. During a drag the board only
 * works out values and tries claims out, and leaves formulas and proofs for when it stops. But a
 * formula written in names is true for all numbers: `ds/dt = 3t² + 3t dt + dt²` is worth looking
 * at just while `dt` shrinks.
 */
export class Steady {
  #known: readonly Known[] = [];
  #basis = '';

  /**
   * The reading, with what was known before if it still holds. `basis` tells what that was made
   * from, which is everything the line is built on except plain numbers.
   */
  keep(reading: Reading, basis: () => string, isMoving: () => boolean): Reading {
    const { parts } = reading;
    // what it says is not about the numbers there are now
    if (reading.late) return reading;
    const known = parts.map(knownIn);
    if (known.some(({ formula, proof }) => formula !== undefined || proof)) {
      this.#known = known;
      this.#basis = basis();
      return reading;
    }
    // nothing better than trying it out was found, though there was time to look for it
    if (parts.some(({ verdict }) => verdict?.by === 'test') && !isMoving()) this.#known = [];
    const before = this.#known;
    if (before.length !== parts.length || !before.length || basis() !== this.#basis) return reading;
    return { ...reading, parts: parts.map((part, i) => withKnown(part, before[i])) };
  }
}

const knownIn = (part: Part): Known => {
  const { verdict } = part;
  // where something is true changes with the numbers
  const isProven = verdict?.by === 'proof' && verdict.is !== 'sometimes';
  return { formula: part[placeIn(part)], proof: isProven ? verdict : undefined };
};

function withKnown(part: Part, { formula, proof }: Known): Part {
  const { verdict } = part;
  // "always true" does not turn into "true for all 247 values tried" and back with every step
  const isKept = proof && verdict?.by === 'test' && verdict.is === proof.is;
  return { ...part, [placeIn(part)]: formula, ...(isKept && { verdict: proof }) };
}

/** Next to a value, `exact` is about that value. Without one, it is a formula in names. */
const placeIn = ({ value }: Part): 'exact' | 'formula' => (value === undefined ? 'exact' : 'formula');
