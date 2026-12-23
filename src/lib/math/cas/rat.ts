/** Exact fractions of whole numbers of any size. `d` is positive and shares no factor with `n`. */
export interface Rat {
  readonly n: bigint;
  readonly d: bigint;
}

export const abs = (a: bigint): bigint => (a < 0n ? -a : a);

export function gcd(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b) {
    // plain numbers are far quicker, and most whole numbers on a board are small
    if (a <= 0x1fffffffffffffn && b <= 0x1fffffffffffffn) return BigInt(smallGcd(Number(a), Number(b)));
    [a, b] = [b, a % b];
  }
  return a;
}

function smallGcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

export const lcm = (a: bigint, b: bigint): bigint => (a && b ? abs(a / gcd(a, b)) * abs(b) : 0n);

/** How many bits a whole number takes, near enough to keep numbers from growing without end. */
export const bits = (a: bigint): number => abs(a).toString(16).length * 4;

export function rat(n: bigint, d = 1n): Rat {
  if (d === 0n) throw new RangeError('division by zero');
  if (d === 1n) return { n, d };
  const g = gcd(n, d);
  if (g !== 1n) {
    n /= g;
    d /= g;
  }
  return d < 0n ? { n: -n, d: -d } : { n, d };
}

export const plus = (a: Rat, b: Rat): Rat =>
  a.d === 1n && b.d === 1n ? { n: a.n + b.n, d: 1n } : rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const times = (a: Rat, b: Rat): Rat =>
  a.d === 1n && b.d === 1n ? { n: a.n * b.n, d: 1n } : rat(a.n * b.n, a.d * b.d);
export const over = (a: Rat, b: Rat): Rat => rat(a.n * b.d, a.d * b.n);
export const minus = (a: Rat): Rat => ({ n: -a.n, d: a.d });
export const compare = (a: Rat, b: Rat): number => {
  const diff = a.n * b.d - b.n * a.d;
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
};

export function raise(a: Rat, k: number): Rat {
  const e = BigInt(Math.abs(k));
  return k >= 0 ? { n: a.n ** e, d: a.d ** e } : rat(a.d ** e, a.n ** e);
}

/** The whole number at or below. */
export const floor = (a: Rat): bigint => {
  const q = a.n / a.d;
  return a.n < 0n && q * a.d !== a.n ? q - 1n : q;
};

export function toNumber(a: Rat): number {
  if (a.d === 1n) return Number(a.n);
  const top = Number(a.n);
  const bottom = Number(a.d);
  if (Number.isFinite(top) && Number.isFinite(bottom)) return top / bottom;
  // too large for a double on their own, though the quotient may be ordinary
  const extra = BigInt(Math.max(bits(a.n), bits(a.d)) - 1000);
  return Number(a.n >> extra) / Number(a.d >> extra);
}

/** `0.10`, `.5`, `1e-3`, `1 000.5` as the exact fraction it stands for. */
export function parseDecimal(text: string): Rat | null {
  const m = /^([+-]?)(\d*)\.?(\d*)(?:[eE]([+-]?\d+))?$/.exec(text.replace(/[\s_\u2009]/g, ''));
  if (!m || (m[2] === '' && m[3] === '')) return null;
  const shift = Number(m[4] ?? 0) - m[3].length;
  if (Math.abs(shift) > 5000) return null;
  const digits = BigInt(m[1] + (m[2] + m[3]));
  return shift >= 0 ? { n: digits * 10n ** BigInt(shift), d: 1n } : rat(digits, 10n ** BigInt(-shift));
}

/** All the digits of a fraction that ends (`1/8` is `0.125`), or null when it goes on forever. */
export function toDecimal(a: Rat, longest = 17): string | null {
  let twos = 0;
  let fives = 0;
  let d = a.d;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  if (d !== 1n) return null;
  const places = Math.max(twos, fives);
  const digits = ((abs(a.n) * 10n ** BigInt(places)) / a.d).toString();
  if (digits.replace(/0+$/, '').length > longest) return null;
  const sign = a.n < 0n ? '-' : '';
  if (places === 0) return sign + digits;
  const padded = digits.padStart(places + 1, '0');
  return `${sign}${padded.slice(0, -places)}.${padded.slice(-places)}`;
}

/** The largest whole r with r^k at most a. */
export function rootFloor(a: bigint, k: number): bigint {
  if (a < 2n) return a;
  const e = BigInt(k);
  let r = 1n << BigInt(Math.ceil(a.toString(2).length / k));
  for (;;) {
    const next = ((e - 1n) * r + a / r ** (e - 1n)) / e;
    if (next >= r) return r;
    r = next;
  }
}

/** The exact k-th root of a whole number that is not negative, or null when there is none. */
export function exactRoot(a: bigint, k: number): bigint | null {
  const r = rootFloor(a, k);
  return r ** BigInt(k) === a ? r : null;
}

const TRIAL = 2000;
const factored = new Map<bigint, readonly (readonly [bigint, number])[]>();

/**
 * Prime factors with their powers. Factors above two thousand are kept in one piece (split when
 * that piece is itself a perfect power), which is all that simplifying roots needs.
 */
export function factorWhole(a: bigint): readonly (readonly [bigint, number])[] {
  const seen = factored.get(a);
  if (seen) return seen;
  const found: [bigint, number][] = [];
  let rest = a;
  for (let p = 2; p < TRIAL && rest > 1n; p += p === 2 ? 1 : 2) {
    const q = BigInt(p);
    if (q * q > rest) break;
    let k = 0;
    while (rest % q === 0n) {
      rest /= q;
      k++;
    }
    if (k) found.push([q, k]);
  }
  if (rest > 1n) {
    let power = 1;
    for (const k of [2, 3, 5, 7]) {
      for (let r = exactRoot(rest, k); r !== null; r = exactRoot(rest, k)) {
        rest = r;
        power *= k;
      }
    }
    found.push([rest, power]);
  }
  if (factored.size > 2000) factored.clear();
  factored.set(a, found);
  return found;
}
