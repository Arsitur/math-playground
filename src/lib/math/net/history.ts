/** No more losses than this are kept, however long a network learns. */
const MOST = 256;

/**
 * Every how many steps the loss is kept: 1 at the beginning, then 2, 4 … It follows from the
 * number of steps, so nothing else has to be stored to know which step a loss belongs to.
 */
export function strideOf(step: number): number {
  let stride = 1;
  while (step / stride >= MOST) stride *= 2;
  return stride;
}

/**
 * The losses so far with the one after `step`. The `k`th of them is the loss after `k` strides.
 * What is missing, because the steps were counted without it, is filled up with the last one.
 */
export function remember(history: readonly number[], step: number, loss: number): readonly number[] {
  const stride = strideOf(step);
  if (step % stride > 0) return history;
  // the stride has just doubled: every other loss goes
  const kept = stride > strideOf(step - 1) ? history.filter((_, k) => k % 2 === 0) : [...history];
  const place = step / stride;
  while (kept.length < place) kept.push(kept.at(-1) ?? loss);
  kept.length = place;
  kept.push(loss);
  return kept;
}
