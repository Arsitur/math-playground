/**
 * A stand-in for a function nobody has defined, so that a claim about `f` can be tried out. Each
 * name gets its own smooth wavy curve, always the same one, and `f'` really is its slope.
 */
export function own(name: string, primes: number, args: readonly number[]): number {
  const r = randomFrom(name);
  const [w1, w2] = [0.6 + r(), 1.3 + r()];
  const [p1, p2] = [6 * r(), 6 * r()];
  const slope = r() - 0.4;
  const x = args.reduce((t, a, i) => t + a * (1 + 0.37 * i), 0);
  const turn = (primes * Math.PI) / 2;
  const straight = primes === 0 ? slope * x : primes === 1 ? slope : 0;
  const first = w1 ** primes * Math.sin(w1 * x + p1 + turn);
  return first + 0.5 * w2 ** primes * Math.cos(w2 * x + p2 + turn) + straight;
}

/** The same numbers between 0 and 1 every time for the same text. */
export function randomFrom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x6d2b79f5;
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
}
