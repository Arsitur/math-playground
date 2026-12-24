/** Rounding is off by a few of these, compared with the numbers that went in. */
const CRUMBS = 4 * 2 ** -52;

/**
 * What is left when numbers of this size cancel down to their last digits is only rounding:
 * 0.1 + 0.2 - 0.3 is 0 and not 5.55 · 10⁻¹⁷. Whole numbers are exact, and stay what they are.
 */
export const settle = (sum: number, size: number): number =>
  Math.abs(sum) < CRUMBS * size && sum % 1 !== 0 ? 0 : sum;

export const plus = (a: number, b: number): number => settle(a + b, Math.abs(a));
export const minus = (a: number, b: number): number => settle(a - b, Math.abs(a));

/** Adds without losing the small ones (Neumaier): 3000 steps of 0.001 come out as exactly 3. */
export class Total {
  private sum = 0;
  private lost = 0;
  private size = 0;

  add(x: number): void {
    const next = this.sum + x;
    const size = Math.abs(x);
    this.lost += Math.abs(this.sum) >= size ? this.sum - next + x : x - next + this.sum;
    this.sum = next;
    this.size += size;
  }

  get value(): number {
    // once the sum is infinite, what was lost is NaN
    return settle(this.lost === this.lost ? this.sum + this.lost : this.sum, this.size);
  }
}

export function totalOf(xs: readonly number[]): number {
  const total = new Total();
  for (const x of xs) total.add(x);
  return total.value;
}
