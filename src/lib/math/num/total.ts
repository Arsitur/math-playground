/** Adds without losing the small ones (Neumaier): 3000 steps of 0.001 come out as exactly 3. */
export class Total {
  private sum = 0;
  private lost = 0;

  add(x: number): void {
    const next = this.sum + x;
    this.lost += Math.abs(this.sum) >= Math.abs(x) ? this.sum - next + x : x - next + this.sum;
    this.sum = next;
  }

  get value(): number {
    // once the sum is infinite, what was lost is NaN
    return this.lost === this.lost ? this.sum + this.lost : this.sum;
  }
}

export function totalOf(xs: readonly number[]): number {
  const total = new Total();
  for (const x of xs) total.add(x);
  return total.value;
}
